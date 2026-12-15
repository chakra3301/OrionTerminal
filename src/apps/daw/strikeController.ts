import { MAX_EFFECT_SLOTS } from './slotCount'
import { decodeTarget, fxTarget, level, normalized, projectedPoints, targetValue, type Target } from './automation'
import type { SetValue } from './audioAutomation'
import { controllerId, transfer } from './controllerBus'
import { controlShape, controllerPeriod, controllerVolume, lfoWave } from './controllerMath'
import { isPad, padKeys, padPorts } from './controllerPad'
import { valueAt } from './curve'
import { compileFormula, evaluateFormula } from './formula'
import { clamp, type Automation, type ControllerOutput, type Effect, type InternalLink, type Project } from './model'
import { strikeAt } from './noteControlAudio'
import { noteProcessor } from './noteControlDsp'
import { noteOutputs } from './noteController'
import { padMotion, padTables } from './padMotion'
import { surfaceWaiting } from './surface'

export const controllerTap=(insert:number,slot:number)=>MAX_EFFECT_SLOTS*insert+slot
const streamId=(source:number,slot:number,out:ControllerOutput,channel?:string)=>
  (channel??source+':'+slot)+':'+out

// In large drum presets hundreds of formula processors are used only to
// construct a hit. Omit those taps from the continuous graph. If any other
// destination needs the same source, retain the entire shared path.
export function strikePlan(p:Project) {
  const skipped=new Set<number>()
  const audio=new Set<number>()
  const inputs=new Map<number,number[]>()
  for(const link of p.controllers??[]){
    if(link.channel)continue
    const source=controllerTap(link.source,link.slot)
    const type=p.inserts[link.source]?.effects[link.slot]?.type
    if(!type||!(type==='formula'||type==='surface'||isPad(type)))continue
    const d=decodeTarget(link.target)
    if(d?.kind==='effect'&&(d.effect==='formula'||d.effect==='surface'||isPad(d.effect))){
      const dest=controllerTap(link.insert,d.slot)
      let list=inputs.get(dest)
      if(!list)inputs.set(dest,list=[])
      list.push(source)
    }else if(d?.kind==='channel'&&(d.key.startsWith('perc')||d.key==='enabled'))skipped.add(source)
    else audio.add(source)
  }
  const includeInputs=(set:Set<number>)=>{
    for(const row of set)for(const id of inputs.get(row)??[])set.add(id)
  }
  if(skipped.size) {
    includeInputs(skipped)
    includeInputs(audio)
    for(const id of audio)skipped.delete(id)
  }
  if(!skipped.size)return {project:p,skipped}
  const inserts=p.inserts.slice()
  for(const id of skipped){
    const i=Math.floor(id/MAX_EFFECT_SLOTS)
    const row=inserts[i]!
    if(row===p.inserts[i])inserts[i]={...row,effects:row.effects.slice()}
    inserts[i]!.effects[id%MAX_EFFECT_SLOTS]=null
  }
  return {project:{...p,inserts},skipped}
}

type Read=()=>number
type NoteState={id:number;processor:ReturnType<typeof noteProcessor>;frame:number;values?:Float64Array}
const rate=1000
const inert=()=>-1

// Some generators build a new waveform or choose a sample at note-on.
// The audio thread cannot send control values back in time for that choice.
// Resolve the same links against the score at the strike. Continuous controls
// still use AudioParams and worklets, including during held notes.
export class StrikeControllers {
  private streams=new Map<string,Read>()
  private writes=new Map<string,{read:Read;set:SetValue;time?:number}[]>()
  private keys=new Map<string,NoteState>()
  private params=new Map<string,Read>()
  private links=new Map<string,InternalLink>()
  private lanes=new Map<string,Automation>()
  private latest=new Map<string,number>()
  private frame=0
  private seconds=-1
  private step=0
  private bpm=120
  private serial=0
  private readonly origin=Date.now()
  constructor(private p:Project,playLanes:boolean,private live?:(t:InternalLink)=>number|undefined){
    for(const link of p.controllers??[])this.links.set(controllerId(link),link)
    if(playLanes)for(const lane of p.automation)this.lanes.set(controllerId(lane),lane)
  }

  current(source:number,slot:number,output:ControllerOutput,channel?:string){
    return this.latest.get(streamId(source,slot,output,channel))
  }

  private link(t:InternalLink):Read {
    const get=this.output(t),convert=transfer(t)
    return ()=>{
      const v=get()
      return v<0?-1:convert(v)
    }
  }

  private parameter(t:Target,wait=false):Read {
    const id=controllerId(t)
    const cached=this.params.get(id)
    if(cached)return cached
    const initial=normalized(t.target,targetValue(this.p,t))
    const linked=this.links.get(id)
    const lane=this.lanes.get(id)
    const points=lane?projectedPoints(this.p,lane):undefined
    const from=linked?this.link(linked):points?.length?()=>valueAt(points,this.step):undefined
    const fn=()=>{
      const v=from?.()??-1
      return v<0?(wait?-1:level(t.target,initial)):level(t.target,v)
    }
    this.params.set(id,fn)
    return fn
  }

  private stream(t:InternalLink,f:Effect):Read {
    const get=(key:string,wait=false)=>this.parameter({insert:t.source,target:fxTarget(t.slot,f.type,key)},wait)
    const on=get('enabled')
    let read:Read=inert
    if(f.type==='surface')read=get(t.output,surfaceWaiting(f,t.output))
    if(f.type==='formula'){
      const a=get('a'),b=get('b'),c=get('c')
      const code=compileFormula(f.formula||'0'),stack=new Float64Array(196)
      read=()=>evaluateFormula(code,stack,0,a(),b(),c(),this.step/4,this.bpm,this.origin+this.seconds*1000)
    }
    if(isPad(f.type)){
      const index=padPorts(f.type).findIndex(k=>k===t.output)
      const state=padMotion(f.type,rate,padTables(f.pad))
      const values:Record<string,Float32Array>={tempo:new Float32Array(1)}
      const inputs=padKeys(f.type).map(k=>({to:values[k]=new Float32Array(1),get:get(k)}))
      let previous=-1
      read=()=>{
        values.tempo![0]=this.bpm
        for(const v of inputs)v.to[0]=v.get()
        state.update(values)
        const advance=previous<0?1:Math.min(2048,Math.max(1,this.frame-previous))
        previous=this.frame
        for(let i=1;i<advance;i++)state.frame()
        return state.frame()[index]??-1
      }
    }
    if(f.type==='peak'){
      const speed=get('speed'),phase=get('phase'),shape=get('shape'),base=get('peakBase')
      const amount=get('lfoAmount'),tension=get('lfoTension'),bias=get('lfoBase')
      read=()=>{
        // Detector audio is available on the live meter. Ahead-of-time
        // synthesis can use its base and tempo-synced LFO without guessing
        // future audio or recursively rendering a feedback path.
        const sample=t.output==='lfo'?undefined:this.live?.(t)
        if(sample!==undefined&&sample>=0)return sample
        const x=this.step/4/controllerPeriod(speed(),this.p.ppq)+phase()
        const lfo=bias()+controllerVolume(amount())*controlShape(lfoWave(x,Math.round(shape())),tension())
        return clamp(t.output==='lfo'?lfo:t.output==='peak'?base():base()+lfo,0,1)
      }
    }
    let held=-1
    return ()=>on()<.5?held:held=read()
  }

  private output(t:InternalLink):Read{
    const id=streamId(t.source,t.slot,t.output,t.channel)
    const cached=this.streams.get(id)
    if(cached)return cached
    // A cycle reads its most recently completed sample, as a delayed link.
    let value=-1,serial=-1,fn:Read=inert
    const read=()=>{
      if(serial!==this.serial){
        serial=this.serial
        value=fn()
        this.latest.set(id,value)
      }
      return value
    }
    this.streams.set(id,read)
    if(t.channel){
      const ch=this.p.channels.find(c=>c.id===t.channel)
      const patch=ch?.controller
      if(patch&&!ch?.muted){
        const n=noteOutputs(patch.kind).findIndex(k=>k===t.output)
        const state=this.keys.get(t.channel)??{id:0,processor:noteProcessor(patch,rate,this.p.ppq),frame:-1}
        this.keys.set(t.channel,state)
        fn=()=>{
          if(patch.kind==='keyctrl'&&state.frame>=0){
            for(let j=Math.max(state.frame+1,this.frame-1500);j<this.frame;j++)state.processor.frame(j)
          }
          if(!state.values||this.frame!==state.frame)state.values=state.processor.frame(this.frame)
          state.frame=this.frame
          return state.values[n]??-1
        }
      }
    }else {
      const strip=this.p.inserts[t.source]
      const f=strip?.effects[t.slot]
      if(f&&!strip?.bypass) {
        try{fn=this.stream(t,f)}catch{fn=inert}
      }
    }
    return read
  }

  register(channel:string,t:InternalLink,set:SetValue){
    const list=this.writes.get(channel)??[]
    list.push({read:this.link(t),set})
    this.writes.set(channel,list)
  }

  note(channel:string,pitch:number,velocity:number,time:number,duration:number,elapsed:number,bpm:number,modX?:number,modY?:number,
      signal?:AbortSignal,now?:()=>number) {
    const state=this.keys.get(channel)
    if(!state)return
    const n=strikeAt(++state.id,pitch,velocity,time,duration,elapsed,bpm,rate,modX,modY)
    state.processor.push(n)
    if(now)signal?.addEventListener('abort',()=>state.processor.up(n.id,Math.round(now()*rate)),{once:true})
  }

  strike(channel:string,time:number,step:number,bpm:number){
    const list=this.writes.get(channel)
    if(!list)return
    if(this.seconds!==time||this.step!==step){
      this.serial++
      this.seconds=time
      this.frame=Math.round(time*rate)
      this.step=step
      this.bpm=bpm
    }
    for(const target of list)if(target.time!==time) {
      target.time=time
      const value=target.read()
      if(value>=0)target.set(value,time,true)
    }
  }
}
