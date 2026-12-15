import { workletUrl } from './workletUrl'
import { scheduled, type SetValue } from './audioAutomation'
import { smooth } from './audioNodes'
import { defaultMini, miniDelay, miniIndex, miniRate, miniTime } from './mini'
import { miniTable, miniTone, type MiniNote } from './miniKernel'
import { miniEffects } from './miniEffects'
import type { Channel, MiniParameter } from './model'
import { bend, type Motion } from './expression'

const voiceName='orion-mini-voice'
const fxName='orion-mini-rack'
const loaded=new WeakSet<BaseAudioContext>()
const requests=new WeakMap<BaseAudioContext,Promise<void>>()

function worklet() {
  return `
const buildVoice=${miniTone.toString()}
const buildEffects=${miniEffects.toString()}
const frequency=${miniRate.toString()}
const duration=${miniTime.toString()}
const delay=${miniDelay.toString()}
const table=(${miniTable.toString()})()
const keys=Array.from({length:44},(_,i)=>"p"+i)
const defaults=${JSON.stringify([...defaultMini,0])}
const controls=keys.map((name,i)=>({name,defaultValue:defaults[i],automationRate:"k-rate"}))
const forVoice=controls.slice(0,25).concat(controls[43],{name:"gate",defaultValue:1})
const forFx=controls.slice(25,43).concat({name:"bpm",defaultValue:120,automationRate:"k-rate"})
class Tone extends AudioWorkletProcessor{
  static get parameterDescriptors(){return forVoice}
  constructor(opts){
    super()
    const {note,start,stop}=opts.processorOptions
    this.first=Math.round(sampleRate*start)
    this.end=Math.round(sampleRate*stop)
    this.run=buildVoice(sampleRate,note,table,duration,frequency)
    this.values=defaults.slice()
    this.port.onmessage=e=>{this.end=Math.min(this.end,Math.round(sampleRate*e.data))}
  }
  process([input],[output],params){
    if(currentFrame>=this.end||!output.length)return false
    const n=output[0].length
    const from=Math.max(0,this.first-currentFrame)
    const to=Math.min(n,this.end-currentFrame)
    if(from>=to)return true
    const values=this.values
    for(let i=0;i<25;i++)values[i]=params[keys[i]][0]
    values[43]=params.p43[0]
    this.run(values,output[0],output[1],from,to,input[0],params.gate)
    return true
  }
}
class Rack extends AudioWorkletProcessor{
  static get parameterDescriptors(){return forFx}
  constructor(){
    super()
    this.done=false
    this.values=defaults.slice()
    this.run=buildEffects(sampleRate,delay)
    this.port.onmessage=()=>{this.done=true}
  }
  process([input],[output],params){
    if(this.done||!output.length)return false
    for(let i=25;i<43;i++)this.values[i]=params[keys[i]][0]
    this.run(this.values,params.bpm[0],input[0],input[1],output[0],output[1])
    return true
  }
}
registerProcessor("${voiceName}",Tone)
registerProcessor("${fxName}",Rack)
`
}

export function prepareMini(ctx:BaseAudioContext) {
  if(!ctx.audioWorklet||typeof AudioWorkletNode!=='function')return
  let pending=requests.get(ctx)
  if(!pending) {
    const url=workletUrl(worklet())
    pending=ctx.audioWorklet.addModule(url).then(()=>{loaded.add(ctx)})
      .catch(()=>{}).finally(()=>URL.revokeObjectURL(url))
    requests.set(ctx,pending)
  }
  return pending
}

export function miniLoaded(ctx:BaseAudioContext) {return loaded.has(ctx)}
const params=(c:Channel)=>[...c.mini??defaultMini,c.wheel??0]
const glideModes=(c:Channel)=>Math.round((c.mini??defaultMini)[0]!*2)
export const miniLimit=(c:Channel)=>glideModes(c)?1:8
export const miniTail=(c:Channel)=>8*miniTime(24,(c.mini??defaultMini)[24]!)

type LastKey={key:number;start:number;until:number;origin:number;initial:number;time:number}
export class MiniStrip {
  readonly input:AudioNode
  private effects?:AudioWorkletNode
  private nodes=new Set<AudioWorkletNode>()
  private sources=new Map<number,ConstantSourceNode>()
  private values:number[]
  private last?:LastKey

  constructor(private ctx:BaseAudioContext,c:Channel,target:AudioNode,bpm:number) {
    this.values=params(c)
    if(!loaded.has(ctx)){this.input=target;return}
    this.effects=new AudioWorkletNode(ctx,fxName,{
      outputChannelCount:[2],channelCount:2,channelCountMode:'explicit',parameterData:{bpm},
    })
    this.input=this.effects
    this.input.connect(target)
    this.add(this.effects)
  }

  transition(ch:Channel,key:number,start:number,until:number) {
    const prev=this.last
    const mode=glideModes(ch)
    const legato=mode===2&&prev&&prev.until>=start-1e-5
    const port=mode===1||legato
    const age=legato?start-prev.origin:0
    const time=miniTime(2,this.values[2]!)
    const difference=prev&&port&&time?100*(prev.key-key)+
      (prev.time?prev.initial*Math.exp(-Math.max(0,start-prev.start)/prev.time):0):0
    const next={key,start,until,origin:start-age,initial:difference,time}
    this.last=next
    return {age,initial:difference,off:(at:number)=>{next.until=Math.min(next.until,at)}}
  }

  add(node:AudioWorkletNode) {
    this.nodes.add(node)
    for(let i=0;i<this.values.length;i++){
      const p=node.parameters.get('p'+i)
      if(!p)continue
      const source=this.sources.get(i)
      p.value=source?0:this.values[i]!
      source?.connect(p)
    }
    return ()=>{
      if(!this.nodes.delete(node))return
      for(const [i,source] of this.sources){
        const p=node.parameters.get('p'+i)
        if(p)source.disconnect(p)
      }
      node.disconnect()
      node.port.close()
    }
  }

  update(ch:Channel,bpm:number) {
    const values=params(ch)
    const now=this.ctx.currentTime
    for(let i=0;i<values.length;i++) {
      const source=this.sources.get(i)
      if(source)smooth(source.offset,values[i]!,false,now)
      else if(this.values[i]!==values[i])for(const node of this.nodes) {
        const p=node.parameters.get('p'+i)
        if(p)smooth(p,values[i]!,false,now)
      }
    }
    if(this.effects)this.effects.parameters.get('bpm')!.value=bpm
    this.values=values
  }

  private source(key:MiniParameter) {
    const i=miniIndex(key)
    let source=this.sources.get(i)
    if(!source) {
      source=this.ctx.createConstantSource()
      source.offset.value=this.values[i]!
      for(const node of this.nodes) {
        const p=node.parameters.get('p'+i)
        if(!p)continue
        p.cancelScheduledValues(this.ctx.currentTime)
        p.value=0
        source.connect(p)
      }
      source.start()
      this.sources.set(i,source)
    }
    return source.offset
  }
  bindings(key:MiniParameter){
    return [{param:this.source(key),map:(v:number)=>v}]
  }
  control(key:MiniParameter):SetValue {
    const param=this.source(key)
    return (v,t,jump)=>scheduled(param,v,t,jump)
  }

  destroy(){
    for(const source of this.sources.values()) {source.stop();source.disconnect()}
    this.sources.clear()
    for(const node of this.nodes) {
      node.port.postMessage(0)
      node.disconnect()
      node.port.close()
    }
    this.nodes.clear()
  }
}

const table=miniTable()
export function playMini(ctx:BaseAudioContext,amp:AudioNode,c:Channel,key:number,pitch:number,velocity:number,
  start:number,duration:number,stop:number,elapsed:number,played:number,seed:string,bpm:number,
  motion?:Motion[],strip?:MiniStrip) {
  let hash=0x943
  for(let i=0;i<seed.length;i++)hash=Math.imul(hash^seed.charCodeAt(i),16777619)
  const transition=strip?.transition(c,key,start,start+duration)
  const note:MiniNote={key,pitch,velocity,seed:hash,initial:transition?.initial??0,age:transition?.age??0,
    elapsed,phaseTime:played,bpm}
  if(loaded.has(ctx)){
    const node=new AudioWorkletNode(ctx,voiceName,{outputChannelCount:[2],channelCount:1,
      channelCountMode:'explicit',processorOptions:{note,start,stop}})
    const detach=strip?.add(node)
    if(!strip)params(c).forEach((v,i)=>{const p=node.parameters.get('p'+i);if(p)p.value=v})
    const gate=node.parameters.get('gate')!
    gate.setValueAtTime(0,start+duration)
    const source=ctx.createConstantSource()
    source.offset.value=0
    if(motion)for(const p of motion){
      if(p===motion[0])source.offset.setValueAtTime(p.cents,start)
      else source.offset.linearRampToValueAtTime(p.cents,start+p.time-motion[0]!.time)
    }
    source.connect(node).connect(amp)
    source.addEventListener('ended',()=>{
      source.disconnect()
      if(detach)detach()
      else {node.disconnect();node.port.close()}
    },{once:true})
    source.start(start)
    source.stop(stop)
    return {source,release:(at:number,until:number)=>{
      transition?.off(at)
      gate.cancelScheduledValues(at)
      gate.setValueAtTime(0,at)
      node.port.postMessage(until)
    }}
  }
  // Older embedded WebKit builds lack AudioWorklet in offline contexts.
  // Use the same synthesis and effect equations, with a bounded sustain loop.
  const span=Math.min(12,stop-start)
  const frames=Math.max(1,Math.ceil(span*ctx.sampleRate))
  const buffer=ctx.createBuffer(2,frames,ctx.sampleRate)
  const left=buffer.getChannelData(0),right=buffer.getChannelData(1)
  const gate=new Float32Array(frames)
  gate.fill(1,0,Math.ceil(duration*ctx.sampleRate))
  const values=params(c)
  miniTone(ctx.sampleRate,note,table,miniTime,miniRate)(values,left,right,0,frames,undefined,gate)
  miniEffects(ctx.sampleRate,miniDelay)(values,bpm,left,right,left,right)
  const source=ctx.createBufferSource()
  source.buffer=buffer
  if(span<stop-start){source.loop=true;source.loopStart=span*.5;source.loopEnd=span}
  if(motion)bend(source,motion,start)
  source.connect(amp)
  source.start(start)
  source.stop(stop)
  return {source,release:(at:number)=>transition?.off(at)}
}
