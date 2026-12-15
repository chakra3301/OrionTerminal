import { MAX_EFFECT_SLOTS } from './slotCount'
import { compileFormula, evaluateFormula } from './formula'
import { decodeTarget, normalized, targetValue } from './automation'
import { effectScale, fromWire, type Conversion } from './flControlScale'
import type { ControllerNode } from './controllerAudio'
import type { InternalLink, Parameter, Project } from './model'

export type ControllerBinding={param:AudioParam;map:(value:number)=>number}
export const controllerId=(t:{insert:number;target:Parameter})=>t.insert+':'+t.target

// Controller mappings are in FL control space. Apply the same units as
// automation clips before converting to gain, cents, Q, Hz, etc.
function scale(target:Parameter){
  const d=decodeTarget(target)
  if(d?.kind==='channel'&&d.key==='volume')return (v:number)=>.8*v
  if(d?.kind==='effect'){
    const c:Conversion=effectScale(d.effect,d.key)
    if(d.effect==='eq'&&d.key==='trim')c.bias=1/6
    if((d.effect==='lowpass'||d.effect==='highpass')&&(d.key==='cutoff'||d.key==='q'))c.filter=d.key
    if(d.effect==='panomatic'&&d.key==='rate')c.rate=true
    return (v:number)=>fromWire(v,c)
  }
  return (v:number)=>v
}

export function transfer(t:Pick<InternalLink,'mapping'|'target'>) {
  const convert=scale(t.target)
  if(!t.mapping)return convert
  const ops=compileFormula(t.mapping,true)
  const stack=new Float64Array(196)
  return (x:number)=>convert(evaluateFormula(ops,stack,x))
}

// Control-only processors do not listen to the audio going through their
// mixer strip. In a packed Patcher rack, a later knob may drive an earlier
// formula without forming feedback. Visit actual taps and audio routes.
export function needsMemory(p:Project,t:InternalLink) {
  if(t.channel)return false
  // The last position in each track represents the post-FX send.
  const stride=MAX_EFFECT_SLOTS+1
  const id=(insert:number,slot:number)=>insert*stride+slot
  const source=id(t.source,t.slot)
  const todo=new Set<number>()
  const audio=(insert:number,start:number)=>{
    const effects=p.inserts[insert]?.effects
    if(!effects)return
    for(let i=start;i<effects.length;i++)if(effects[i]?.type==='peak')todo.add(id(insert,i))
    todo.add(id(insert,MAX_EFFECT_SLOTS))
  }
  function affect(link:InternalLink) {
    const d=decodeTarget(link.target)
    if(d?.kind==='effect'){
      const type=p.inserts[link.insert]?.effects[d.slot]?.type
      if(type==='formula'||type==='surface'||type==='xyctrl'||type==='xyzctrl'){
        todo.add(id(link.insert,d.slot))
        return
      }
      audio(link.insert,d.slot)
    }else if(d?.kind==='channel')audio(link.insert,0)
    else todo.add(id(link.insert,MAX_EFFECT_SLOTS))
  }
  affect(t)
  for(const key of todo){
    if(key===source)return true
    const i=Math.floor(key/stride)
    if(key%stride===MAX_EFFECT_SLOTS){
      if(i&&!p.inserts[i]?.noOutput)audio(p.inserts[i]?.route??0,0)
      for(const send of p.inserts[i]?.sends??[])audio(send.insert,0)
    }else {
      for(const link of p.controllers??[])
        if(!link.channel&&link!==t&&key===id(link.source,link.slot))affect(link)
    }
  }
  return false
}

export class ControllerBus {
  private links:{source:AudioNode;tap:AudioNode;curve:WaveShaperNode;slew?:AudioWorkletNode;param:AudioParam;reset:number}[]=[]
  private readonly mapped=new Map<string,Float32Array>()
  readonly active=new Set<string>()
  private curve(t:InternalLink) {
    const key=JSON.stringify([t.target,t.mapping])
    let values=this.mapped.get(key)
    if(!values){
      const fn=transfer(t)
      values=new Float32Array(1025)
      for(let i=0;i<=1024;i++)values[i]=fn(i/1024)
      if(this.mapped.size>=512)this.mapped.clear()
      this.mapped.set(key,values)
    }
    return values
  }
  connect(p:Project,t:InternalLink,source:ControllerNode|undefined,targets:ControllerBinding[]) {
    if(!source?.usable()||!targets.length)return
    const node=source.bank?source.bank(t.output):source.node
    if(!node)return
    const ctx=node.context
    const values=this.curve(t)
    const memory=needsMemory(p,t)
    const key=decodeTarget(t.target)?.key
    for(const {param,map} of targets){
      const f=new Float32Array(2049)
      const zero=Math.max(param.minValue,Math.min(0,param.maxValue))
      for(let i=0;i<values.length;i++){
        const n=map(values[i]!)
        if(!Number.isFinite(n))throw new Error('Controller produced an invalid value.')
        f[1024+i]=n-zero
      }
      // An out-of-band -1 preserves the destination until the controller
      // acquires a value, e.g. on the first matching keyboard strike.
      const initial=map(normalized(t.target,targetValue(p,t)))-zero
      f.fill(initial,0,1024)
      const curve=ctx.createWaveShaper()
      curve.curve=f
      curve.channelCountMode='explicit'
      curve.channelCount=1
      let tap:AudioNode=curve
      if(memory){
        const delay=ctx.createDelay(.1)
        delay.delayTime.value=128/ctx.sampleRate
        delay.connect(curve)
        tap=delay
      }
      node.connect(tap,source.index(t.output))
      param.cancelScheduledValues(ctx.currentTime)
      param.setValueAtTime(zero,ctx.currentTime)
      let slew:AudioWorkletNode|undefined
      if(key==='volume'||key==='multiplier'){
        slew=new AudioWorkletNode(ctx,'orion-controller-fader',{
          numberOfInputs:1,numberOfOutputs:1,outputChannelCount:[1],channelCount:1,channelCountMode:'explicit',
          processorOptions:{tick:ctx.sampleRate*60/p.bpm/(p.ppq??960)},
        })
        curve.connect(slew).connect(param)
      }else curve.connect(param)
      this.links.push({source:node,tap,curve,slew,param,reset:initial+zero})
    }
    this.active.add(controllerId(t))
  }
  clear(){
    for(const {source,tap,curve,slew,param,reset} of this.links){
      // Some synths write their base value only when it changes. Restore it
      // before dropping the external signal, including when unlinking live.
      param.cancelScheduledValues(source.context.currentTime)
      param.setValueAtTime(reset,source.context.currentTime)
      slew?.port.postMessage(null)
      slew?.disconnect()
      source.disconnect(tap)
      tap.disconnect()
      if(tap!==curve)curve.disconnect()
    }
    this.links.length=0
    this.active.clear()
  }
}
