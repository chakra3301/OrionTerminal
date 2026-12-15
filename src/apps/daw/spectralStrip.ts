import { scheduled, type SetValue } from './audioAutomation'
import { smooth } from './audioNodes'
import { imageKey, imageModule, imageParameter, imageParams, imageScale, type ImageTarget } from './spectralControls'
import type { Channel } from './model'

export class SpectralStrip {
  private nodes=new Map<AudioWorkletNode,number>()
  private sources=new Map<ImageTarget,ConstantSourceNode>()
  constructor(private ctx:BaseAudioContext,private channel:Channel){}
  bind=(node:AudioWorkletNode,index:number)=>{
    this.nodes.set(node,index)
    for(const key of imageParams) {
      const source=this.sources.get(imageKey(index,key))
      if(!source)continue
      const p=node.parameters.get(key)!
      p.value=0
      source.connect(p)
    }
    return ()=>{
      if(!this.nodes.delete(node))return
      for(const key of imageParams)this.sources.get(imageKey(index,key))?.disconnect(node.parameters.get(key)!)
    }
  }
  update(ch:Channel) {
    const now=this.ctx.currentTime
    for(const [part,record] of (ch.additive?.parts??[]).entries())if(record.image){
      const before=this.channel.additive?.parts[part]?.image
      for(const k of imageParams){
        const value=record.image[k],source=this.sources.get(imageKey(part,k))
        if(source)smooth(source.offset,value,false,now)
        else if(value!==before?.[k])for(const [node,index] of this.nodes){
          if(index===part)smooth(node.parameters.get(k)!,value,false,now)
        }
      }
    }
    this.channel=ch
  }
  private source(target:ImageTarget){
    let source=this.sources.get(target)
    if(!source){
      const {key,part}=imageParameter(target)
      source=this.ctx.createConstantSource()
      source.offset.value=imageModule(this.channel,target)?.[key]??0
      for(const [node,index] of this.nodes){
        if(part!==index)continue
        const p=node.parameters.get(key)!
        p.cancelScheduledValues(this.ctx.currentTime)
        p.value=0
        source.connect(p)
      }
      source.start()
      this.sources.set(target,source)
    }
    return source.offset
  }
  bindings(target:ImageTarget) {
    const {key}=imageParameter(target)
    return [{param:this.source(target),map:(x:number)=>imageScale(key,x)}]
  }
  control(target:ImageTarget):SetValue {
    const {param,map}=this.bindings(target)[0]!
    return (v,t,jump)=>scheduled(param,map(v),t,jump)
  }
  destroy(){
    for(const source of this.sources.values()){source.stop();source.disconnect()}
    this.sources.clear()
    this.nodes.clear()
  }
}
