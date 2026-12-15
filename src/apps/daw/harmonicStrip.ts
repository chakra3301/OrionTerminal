import { scheduled, type SetValue } from './audioAutomation'
import { smooth } from './audioNodes'
import { harmonicField, harmonicLayout, harmonicWord } from './formatsHarmonicEdit'
import type { Channel } from './model'
import type { HarmonicKey, HarmonicSpec } from './harmonicParams'

import { harmonicFxName,harmonicLoaded } from './harmonicWorklet'
type Slot=0|1
export function harmonicFxSetup(layout:NonNullable<ReturnType<typeof harmonicLayout>>){
  const light=layout.kind==='Harmless'
  const setup={light,order:[0,1,2,3,4,5],distortion:0,compression:0}
  const {bytes,trace}=layout
  if(light||trace.global===undefined||trace.global+292>bytes.length)return setup
  const view=new DataView(bytes.buffer,bytes.byteOffset+trace.global,292)
  const order=setup.order.map((_,i)=>view.getInt32(212+i*4,true))
  if(order.every(n=>n>=0&&n<=5)&&new Set(order).size===6)setup.order=order
  const d=view.getInt32(284,true),c=view.getInt32(288,true)
  if(d>=0&&d<=10)setup.distortion=d
  if(c>=0&&c<=4)setup.compression=c
  return setup
}
export type HarmonicBinding=(node:AudioWorkletNode,part:Slot)=>()=>void
// A and B share global controls. Local tags are addressed in each part's
// own worklet. Allocate a modulation source only when a link needs it.
export const localKnob=(spec:HarmonicSpec)=>'n'+(spec.tag-(spec.slot===1?386:0))
export class HarmonicStrip {
  private nodes=new Map<AudioWorkletNode,Slot>()
  private sources=new Map<HarmonicKey,{source:ConstantSourceNode;spec:HarmonicSpec}>()
  input?:AudioWorkletNode
  private detach?:()=>void
  constructor(private ctx:BaseAudioContext,private channel:Channel,private target:AudioNode,bpm:number){
    this.syncEffects(channel,bpm)
  }
  private syncEffects(ch:Channel,bpm:number){
    const patch=ch.additive,layout=harmonicLayout(patch)
    if(!layout||!patch||!harmonicLoaded(this.ctx,patch)){
      if(this.input)this.destroy()
      return
    }
    if(this.input){
      const tempo=this.input.parameters.get('bpm')!
      if(bpm!==tempo.value)tempo.value=bpm
      if(patch.origin?.state!==this.channel.additive?.origin?.state)this.input.port.postMessage(harmonicFxSetup(layout))
      return
    }
    const params:Record<string,number>={bpm,n784:1000}
    for(const {spec} of layout.fields.values())if(spec.group==='Effects'||spec.tag===784)
      params[localKnob(spec)]=harmonicWord(patch,spec.tag)
    const node=this.input=new AudioWorkletNode(this.ctx,harmonicFxName,{
      outputChannelCount:[2],channelCount:2,channelCountMode:'explicit',parameterData:params,
      processorOptions:harmonicFxSetup(layout),
    })
    node.connect(this.target)
    this.detach=this.bind(node,0)
  }
  private param(node:AudioWorkletNode,slot:Slot,spec:HarmonicSpec) {
    return spec.slot===-1||spec.slot===slot?node.parameters.get(localKnob(spec)):undefined
  }
  bind:HarmonicBinding=(node,slot)=>{
    this.nodes.set(node,slot)
    for(const {source,spec} of this.sources.values()){
      const p=this.param(node,slot,spec)
      if(p){p.value=0;source.connect(p)}
    }
    return ()=>{
      if(!this.nodes.delete(node))return
      for(const {source,spec} of this.sources.values()){
        const p=this.param(node,slot,spec)
        if(p)source.disconnect(p)
      }
    }
  }
  update(ch:Channel,bpm:number){
    const old=this.channel,bank=ch.additive
    if(old.additive?.origin?.kind!==bank?.origin?.kind)this.destroy()
    this.syncEffects(ch,bpm)
    this.channel=ch
    if(!bank?.origin||old.additive===bank)return
    const current=harmonicLayout(bank)
    if(!current)return
    for(const {spec} of current.fields.values()){
      const value=harmonicWord(bank,spec.tag)
      if(old.additive&&value===harmonicWord(old.additive,spec.tag))continue
      const input=this.sources.get(spec.key)
      if(input)smooth(input.source.offset,value,false,this.ctx.currentTime)
      else for(const [node,part] of this.nodes){
        const p=this.param(node,part,spec)
        if(p)smooth(p,value,false,this.ctx.currentTime)
      }
    }
  }
  bindings(key:HarmonicKey) {
    const field=harmonicField(this.channel,key)
    if(!field||!this.channel.additive)return
    const {spec}=field
    let entry=this.sources.get(key)
    if(!entry){
      const source=this.ctx.createConstantSource()
      source.offset.value=harmonicWord(this.channel.additive,spec.tag)
      for(const [node,part] of this.nodes){
        const p=this.param(node,part,spec)
        if(p){
          p.cancelScheduledValues(this.ctx.currentTime)
          p.value=0
          source.connect(p)
        }
      }
      source.start()
      entry={source,spec}
      this.sources.set(key,entry)
    }
    return [{param:entry.source.offset,map:(v:number)=>spec.min+v*(spec.max-spec.min)}]
  }
  control(key:HarmonicKey):SetValue|undefined {
    const binding=this.bindings(key)?.[0]
    if(binding)return (value,time,jump)=>scheduled(binding.param,binding.map(value),time,jump)
  }
  destroy(){
    this.detach?.()
    this.detach=undefined
    if(this.input){
      this.input.port.postMessage(null)
      this.input.port.close()
      this.input.disconnect()
      this.input=undefined
    }
    for(const {source} of this.sources.values()){source.stop();source.disconnect()}
    this.sources.clear()
    this.nodes.clear()
  }
}
