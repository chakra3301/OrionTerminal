import { controllerReady, type ControllerNode } from './controllerAudio'
import type { ControllerOutput, Project } from './model'
import { noteOutputs, type NoteController } from './noteController'
import { strikeRandom, type ControlStrike } from './noteControlDsp'
import { visitWindow, type Score } from './audioPlan'

export const strikeAt=(id:number,pitch:number,velocity:number,start:number,duration:number,elapsed:number,bpm:number,rate:number,modX?:number,modY?:number):ControlStrike=>{
  const frame=Math.round(start*rate)
  const end=Math.max(frame+1,Math.round((start+duration)*rate))
  const random=strikeRandom(id,pitch)
  return {id,pitch:Math.max(0,Math.min(127,Math.round(pitch))),velocity,frame,end,elapsed:Math.round(elapsed*rate),bpm,random,modX,modY}
}
export type ControlScore=ReadonlyMap<string,ControlStrike[]>

// Offline contexts can finish a complete bounce before the first message
// is delivered to a processor. Supply the score at construction instead.
export function controllerScore(p:Project,score:Score,rate:number):ControlScore|undefined{
  const byId=new Map<string,ControlStrike[]>()
  for(const link of p.controllers??[])if(link.channel)byId.set(link.channel,[])
  if(!byId.size)return
  let left=500000
  const origin=score.clock.time(score.span.start)
  visitWindow(score,score.span.start,score.span.end,true,(ch,note,step,elapsed,duration,id)=>{
    if(!ch.controller)return
    const row=byId.get(ch.id)
    if(!row||score.byId.get(id)?.gain===0)return
    if(--left<0)throw new Error('More than 500,000 controller notes. Select a shorter range.')
    row.push(strikeAt(row.length+1,note.pitch,note.velocity,score.clock.time(step)-origin,duration,elapsed,score.clock.bpm(step),rate,note.modX,note.modY))
  })
  for(const row of byId.values())row.sort((a,b)=>a.frame-b.frame||a.pitch-b.pitch)
  return byId
}

class Generator implements ControllerNode {
  readonly node:AudioWorkletNode
  private meters=new Map<number,AnalyserNode>()
  private samples=new Float32Array(128)
  private sequence=0
  constructor(private ctx:BaseAudioContext,private patch:NoteController,private score?:ControlStrike[],ppq=960){
    const count=noteOutputs(patch.kind).length
    this.node=new AudioWorkletNode(ctx,'orion-note-controller',{
      numberOfInputs:0,numberOfOutputs:count,outputChannelCount:Array(count).fill(1),
      channelCountMode:'explicit',channelCount:1,processorOptions:{patch,score,ppq},
    })
  }
  update(patch:NoteController){
    if(this.patch!==patch){
      this.node.port.postMessage({patch})
      this.patch=patch
    }
  }
  kind(){return this.patch.kind}
  usable(){return true}
  index(key:ControllerOutput){return noteOutputs(this.patch.kind).findIndex(k=>key===k)}
  read(key:ControllerOutput){
    const i=this.index(key)
    if(i<0)return -1
    let meter=this.meters.get(i)
    if(!meter){
      meter=this.ctx.createAnalyser()
      meter.fftSize=this.samples.length
      this.node.connect(meter,i)
      this.meters.set(i,meter)
    }
    meter.getFloatTimeDomainData(this.samples)
    return this.samples[this.samples.length-1]!
  }
  play(pitch:number,velocity:number,start:number,duration:number,elapsed:number,bpm:number,signal?:AbortSignal,modX?:number,modY?:number){
    if(this.score||signal?.aborted)return
    const rate=this.ctx.sampleRate
    const id=++this.sequence
    const strike=strikeAt(id,pitch,velocity,start,duration,elapsed,bpm,rate,modX,modY)
    this.node.port.postMessage({strike})
    signal?.addEventListener('abort',()=>this.node.port.postMessage({id,up:Math.round(this.ctx.currentTime*rate)}),{once:true})
  }
  destroy(){
    this.node.port.postMessage(null)
    this.node.disconnect()
    for(const m of this.meters.values())m.disconnect()
    this.meters.clear()
  }
}

export class NoteGenerators extends Map<string,Generator>{
  update(ctx:BaseAudioContext,p:Project,solo:ReadonlySet<string>,score?:ControlScore){
    const used=new Set((p.controllers??[]).map(l=>l.channel).filter(Boolean))
    if(!used.size&&!this.size)return
    const current=new Set<string>()
    for(const c of p.channels)if(c.controller&&used.has(c.id)&&!c.muted&&(!solo.size||solo.has(c.id))){
      if(!controllerReady.has(ctx))throw new Error('Internal controllers require an audio worklet. Reopen this project in Orion Studio.')
      current.add(c.id)
      const existing=this.get(c.id)
      if(existing?.kind()===c.controller.kind)existing.update(c.controller)
      else{
        existing?.destroy()
        this.set(c.id,new Generator(ctx,c.controller,score?.get(c.id),p.ppq))
      }
    }
    for(const [id,source] of this)if(!current.has(id)){source.destroy();this.delete(id)}
  }
  destroy(){
    for(const source of this.values())source.destroy()
    this.clear()
  }
}
