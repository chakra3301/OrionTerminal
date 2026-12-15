import { scheduled, type SetValue } from './audioAutomation'
import type { Channel } from './model'
import { modFor, oscDials, oscIndex, oscKey, oscValue, readOscDial, type OscTarget } from './oscControls'
import { defaultOsc3 } from './synth'

export function oscState(c:Channel,bpm:number){
  const s=c.osc3??defaultOsc3,bank=modFor(c)
  const values=Array.from({length:114},(_,n)=>n<21?readOscDial(c,n):n<23?0:bank[n-23]!)
  for(let i=0;i<5;i++)values[24+17*i]=Number(!!values[24+17*i])
  return {values,am:s.am,invert:s.oscillators.map(o=>o.invert),bpm}
}
export type OscState=ReturnType<typeof oscState>

// Only automated dials need a signal source. One source per channel
// feeds overlapping notes and the controller or Playlist drives its offset.
export class OscStrip {
  private nodes=new Set<AudioWorkletNode>()
  private sources=new Map<OscTarget,ConstantSourceNode>()
  private state:OscState
  constructor(private ctx:BaseAudioContext,ch:Channel,bpm:number){
    this.state=oscState(ch,bpm)
  }
  get automated(){return !!this.sources.size}
  needsEnvelope(group:number){
    const n=23+17*group
    for(const k of this.sources.keys())if(oscIndex(k)>=n&&oscIndex(k)<n+17)return true
    return false
  }
  bind(node:AudioWorkletNode){
    this.nodes.add(node)
    for(const [key,source] of this.sources){
      const param=node.parameters.get(key)
      if(!param)continue
      param.value=0
      source.connect(param)
    }
    return ()=>{
      if(!this.nodes.delete(node))return
      for(const [key,source] of this.sources){
        const p=node.parameters.get(key)
        if(p)source.disconnect(p)
      }
    }
  }
  update(ch:Channel,bpm:number){
    const now=this.ctx.currentTime,previous=this.state
    const next=this.state=oscState(ch,bpm)
    let send=previous.bpm!==bpm||previous.am!==next.am||previous.invert.some((v,i)=>v!==next.invert[i])
    next.values.forEach((value,n)=>{
      if(value===previous.values[n])return
      if(!oscDials.has(n)){send=true;return}
      const key=oscKey(n)
      const source=this.sources.get(key)
      if(source){
        source.offset.cancelScheduledValues(now)
        source.offset.setValueAtTime(value,now)
      }else for(const node of this.nodes)node.parameters.get(key)?.setValueAtTime(value,now)
    })
    if(send)for(const node of this.nodes)node.port.postMessage({state:next})
  }
  bindings(key:OscTarget){
    const n=oscIndex(key)
    let source=this.sources.get(key)
    if(!source){
      source=this.ctx.createConstantSource()
      source.offset.value=this.state.values[n]!
      for(const node of this.nodes){
        const param=node.parameters.get(key)
        if(!param)continue
        param.cancelScheduledValues(this.ctx.currentTime)
        param.value=0
        source.connect(param)
      }
      source.start()
      this.sources.set(key,source)
    }
    return [{param:source.offset,map:(v:number)=>oscValue(n,v)}]
  }
  control(key:OscTarget):SetValue{
    const {param,map}=this.bindings(key)[0]!
    return (v,t,jump)=>scheduled(param,map(v),t,jump)
  }
  destroy(){
    for(const source of this.sources.values()){source.stop();source.disconnect()}
    this.sources.clear()
    this.nodes.clear()
  }
}
