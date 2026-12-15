import { scheduled, type SetValue } from './audioAutomation'
import { smooth } from './audioNodes'
import { bend, type Motion } from './expression'
import { clamp, type Channel } from './model'
import { defaultGranular, grainIndex, grainMax, grainMin, grainValue, type GranularParameter } from './granular'
import { grainEngine, grainMs, grainSpacing, type GrainSource, type GrainTrigger } from './granularDsp'
import { workletUrl } from './workletUrl'
import { beepPixels, type BeepImage } from './classicImage'
import { imageProcessor } from './classicImageDsp'
import { fmProcessor } from './fmFilterDsp'

const name='orion-grains'
export const imageName='orion-spectral-map'
const requests=new WeakMap<BaseAudioContext,Promise<void>>()
const loaded=new WeakSet<BaseAudioContext>()
const worklet=()=>`
const engine=(${grainEngine.toString()})
const ms=(${grainMs.toString()})
const spacing=(${grainSpacing.toString()})
const low=${JSON.stringify(grainMin)},high=${JSON.stringify(grainMax)}
const keys=low.map((_,i)=>"grain"+i)
const controls=keys.map(name=>({name,automationRate:"k-rate",defaultValue:0}))
controls.push({name:'bpm',automationRate:'k-rate',defaultValue:120})
// One buffer per playing source in a context, not per scheduled note.
const banks=new Map()
class Bank extends AudioWorkletProcessor {
  constructor(options){
    super()
    const {id,source}=options.processorOptions
    banks.set(id,source)
    this.active=true
    this.port.onmessage=()=>{banks.delete(id);this.active=false;this.port.close()}
  }
  // Keep the holder's port alive until its last voice releases the buffer.
  process(){return this.active}
}
class Grains extends AudioWorkletProcessor {
  static get parameterDescriptors(){return controls}
  constructor(options){
    super()
    const {id,trigger,start,stop}=options.processorOptions
    this.id=id
    this.trigger=trigger
    this.start=Math.round(start*sampleRate)
    this.stop=Math.round(stop*sampleRate)
    this.values=low.slice()
  }
  process([input],[output],params){
    if(currentFrame>=this.stop||!output.length)return false
    const from=Math.max(0,this.start-currentFrame)
    const to=Math.min(output[0].length,this.stop-currentFrame)
    if(from>=to)return true
    if(!this.run){
      const source=banks.get(this.id)
      if(!source)return false
      this.run=engine(sampleRate,source,this.trigger,ms,spacing)
    }
    const v=this.values
    for(let i=0;i<low.length;i++)v[i]=Math.round(low[i]+Math.max(0,Math.min(1,params[keys[i]][0]))*(high[i]-low[i]))
    v[14]=params.bpm[0]
    return this.run(v,output[0],output[1],from,to,input[0])
  }
}
registerProcessor('${name}-bank',Bank)
registerProcessor('${name}',Grains)
${imageProcessor(imageName)}
${fmProcessor()}
`
export function prepareGranular(ctx:BaseAudioContext){
  if(!ctx.audioWorklet||typeof AudioWorkletNode!=='function')return
  let pending=requests.get(ctx)
  if(!pending){
    const url=workletUrl(worklet())
    pending=ctx.audioWorklet.addModule(url).then(()=>{loaded.add(ctx)}).catch(()=>{}).finally(()=>URL.revokeObjectURL(url))
    requests.set(ctx,pending)
  }
  return pending
}
export function granularLoaded(ctx:BaseAudioContext){return loaded.has(ctx)}

const onsets=new WeakMap<AudioBuffer,number[]>()
function sourceData(buffer:AudioBuffer):GrainSource{
  const left=buffer.getChannelData(0)
  const right=buffer.numberOfChannels>1?buffer.getChannelData(1):undefined
  const rate=buffer.sampleRate
  let cues=onsets.get(buffer)
  if(!cues){
    cues=[0]
    const width=Math.ceil(rate*.004)
    let floor=0
    for(let i=0;i<left.length&&cues.length<1024;i+=width){
      let peak=0,frame=i
      for(let j=i;j<Math.min(i+width,left.length);j++){
        const x=Math.max(Math.abs(left[j]!),right?Math.abs(right[j]!):0)
        if(x>peak){peak=x;frame=j}
      }
      if(peak>Math.max(.035,2.5*floor)&&frame-cues[cues.length-1]!>rate*.024)cues.push(i)
      floor=Math.max(peak,floor*.86)
    }
    onsets.set(buffer,cues)
  }
  return {left,right,rate,onsets:cues}
}
type Registration={id:number;holder:AudioWorkletNode;refs:number}
type SharedSource=AudioBuffer|BeepImage
const banks=new WeakMap<BaseAudioContext,{buffers:WeakMap<SharedSource,Registration>;frames:number}>()
let serial=0
export function register(ctx:BaseAudioContext,buffer:SharedSource){
  let bank=banks.get(ctx)
  if(!bank){bank={buffers:new WeakMap(),frames:0};banks.set(ctx,bank)}
  const image='rgb' in buffer
  const frames=image?buffer.width*buffer.height:Math.min(buffer.numberOfChannels,2)*buffer.length
  let entry=bank.buffers.get(buffer)
  if(!entry){
    if(bank.frames+frames>16*1024*1024)throw new Error('Granular and spectral playback is limited to 64 MiB of active data. Shorten the source.')
    const id=++serial
    const source=image?{width:buffer.width,height:buffer.height,pixels:beepPixels(buffer)}:sourceData(buffer)
    const holder=new AudioWorkletNode(ctx,name+'-bank',{numberOfInputs:0,numberOfOutputs:1,processorOptions:{id,source}})
    holder.connect(ctx.destination)
    bank.frames+=frames
    entry={id,holder,refs:0}
    bank.buffers.set(buffer,entry)
  }
  entry.refs++
  return {id:entry.id,release(){
    if(--entry.refs)return
    bank.buffers.delete(buffer)
    bank.frames-=frames
    entry.holder.disconnect()
    entry.holder.port.postMessage(null)
    entry.holder.port.close()
  }}
}
const knobs=(ch:Channel)=>{
  const p=ch.granular??defaultGranular()
  return p.values.map((_,i)=>grainValue(p,i))
}
export class GranularStrip {
  readonly input:AudioNode
  private values:number[]
  private nodes=new Map<AudioWorkletNode,()=>void>()
  private sources=new Map<number,ConstantSourceNode>()
  constructor(private ctx:BaseAudioContext,ch:Channel,target:AudioNode,private bpm:number){
    this.values=knobs(ch)
    this.input=target
  }
  update(ch:Channel,bpm:number){
    const values=knobs(ch)
    for(let i=0;i<values.length;i++){
      const source=this.sources.get(i)
      if(source)smooth(source.offset,values[i]!,false,this.ctx.currentTime)
      else if(values[i]!==this.values[i])for(const node of this.nodes.keys())
        smooth(node.parameters.get('grain'+i)!,values[i]!,false,this.ctx.currentTime)
    }
    if(this.bpm!==bpm)for(const node of this.nodes.keys())node.parameters.get('bpm')!.value=bpm
    this.bpm=bpm
    this.values=values
  }
  add(node:AudioWorkletNode,release:()=>void){
    this.nodes.set(node,release)
    this.values.forEach((v,i)=>{
      const source=this.sources.get(i),param=node.parameters.get('grain'+i)!
      param.value=source?0:v
      source?.connect(param)
    })
  }
  remove(node:AudioWorkletNode){
    const release=this.nodes.get(node)
    if(!release)return
    for(const [i,source] of this.sources)source.disconnect(node.parameters.get('grain'+i)!)
    this.nodes.delete(node)
    release()
  }
  private source(key:GranularParameter){
    const i=grainIndex(key)
    let source=this.sources.get(i)
    if(!source){
      source=this.ctx.createConstantSource()
      source.offset.value=this.values[i]!
      this.sources.set(i,source)
      for(const node of this.nodes.keys()){
        const p=node.parameters.get(key)!
        p.cancelScheduledValues(this.ctx.currentTime)
        p.value=0
        source.connect(p)
      }
      source.start()
    }
    return source.offset
  }
  bindings(key:GranularParameter){
    return [{param:this.source(key),map:(v:number)=>v}]
  }
  control(key:GranularParameter):SetValue{
    const param=this.source(key)
    return (value,time,jump)=>scheduled(param,value,time,jump)
  }
  destroy(){
    for(const node of this.nodes.keys())this.remove(node)
    for(const source of this.sources.values()){source.stop();source.disconnect()}
    this.sources.clear()
  }
}
export function playGranular(ctx:BaseAudioContext,amp:AudioNode,ch:Channel,buffer:AudioBuffer,pitch:number,
  start:number,stop:number,elapsed:number,seed:string,bpm:number,motion?:Motion[],strip?:GranularStrip):AudioScheduledSourceNode[]{
  if(stop<=start||!buffer.length)return []
  let hash=0xb411
  for(let i=0;i<seed.length;i++)hash=Math.imul(hash^seed.charCodeAt(i),16777619)
  const s=ch.sampler,steps=pitch-(s?.root??60)
  const a=clamp(Math.round((ch.sampleStart??0)*buffer.length),0,buffer.length-1)
  const b=clamp(Math.round((ch.sampleEnd??1)*buffer.length),a+1,buffer.length)
  const first=ch.reverse?buffer.length-b:a,last=ch.reverse?buffer.length-a:b
  const time=(s?.time??1)*(s?.mode==='stretch'?(s.sourceBpm??bpm)/bpm:1)
  const regions=ch.granular?.regions?.map(t=>Math.round(t*buffer.sampleRate))
  if(ch.reverse&&regions)regions.reverse().forEach((n,i)=>regions[i]=buffer.length-n)
  const trigger:GrainTrigger={first,last,elapsed,seed:hash,time,regions,steps,pitch:steps+ch.tune+(s?.fine??0)/100}
  if(loaded.has(ctx)){
    const sample=register(ctx,buffer)
    let node:AudioWorkletNode
    try{
      node=new AudioWorkletNode(ctx,name,{outputChannelCount:[2],channelCount:1,channelCountMode:'explicit',
        parameterData:{bpm},processorOptions:{id:sample.id,start,stop,trigger}})
    }catch(e){sample.release();throw e}
    const source=ctx.createConstantSource()
    source.offset.value=0
    if(motion)for(const p of motion){
      if(p===motion[0])source.offset.setValueAtTime(p.cents,start)
      else source.offset.linearRampToValueAtTime(p.cents,start+p.time-motion[0]!.time)
    }
    const release=()=>{sample.release();source.disconnect();node.disconnect();node.port.close()}
    if(strip)strip.add(node,release)
    else knobs(ch).forEach((v,i)=>node.parameters.get('grain'+i)!.value=v)
    source.connect(node).connect(amp)
    source.addEventListener('ended',()=>strip?strip.remove(node):release(),{once:true})
    source.start(start)
    source.stop(stop)
    return [source]
  }
  // Legacy contexts without AudioWorklet use a fixed snapshot of the controls.
  const frames=Math.max(1,Math.min(512*1024,Math.ceil(Math.min(8,stop-start)*ctx.sampleRate)))
  const audio=ctx.createBuffer(2,frames,ctx.sampleRate)
  const run=grainEngine(ctx.sampleRate,sourceData(buffer),trigger,grainMs,grainSpacing)
  const finished=!run([...(ch.granular??defaultGranular()).values,bpm],audio.getChannelData(0),audio.getChannelData(1),0,frames)
  const source=ctx.createBufferSource()
  source.buffer=audio
  if(!finished&&audio.duration<stop-start){source.loop=true;source.loopStart=audio.duration*.5}
  if(motion)bend(source,motion,start)
  source.connect(amp)
  source.start(start)
  source.stop(stop)
  return [source]
}
