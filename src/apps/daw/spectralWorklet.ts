import { bend, type Motion } from './expression'
import { imagePosition, unpackPlanes, type SpectralImage } from './spectralImage'
import { spectralVoice, type SpectralVoice } from './spectralKernel'
import { imageParams } from './spectralControls'
import { workletUrl } from './workletUrl'

const voiceName='orion-spectral'
const loaded=new WeakSet<BaseAudioContext>()
const requests=new WeakMap<BaseAudioContext,Promise<void>>()
const pools=new WeakMap<BaseAudioContext,Map<string,{id:number;count:number}>>()

export type ImageBinding=(node:AudioWorkletNode,index:number)=>void|(()=>void)
let serial=0

// Each context has a single AudioWorkletGlobalScope. Reuse the read-only
// pixel planes until the last voice ends, including unison and overlapping
// voices scheduled in advance in an offline context.
function code(){
  return `
const make=${spectralVoice.toString()}
const position=${imagePosition.toString()}
const bank=new Map()
class Player extends AudioWorkletProcessor {
  static get parameterDescriptors(){return ${JSON.stringify(imageParams)}.map(name=>({name,automationRate:"k-rate"}))}
  constructor(opts){
    super()
    const {voice,first,end,id,pixels}=opts.processorOptions
    if(pixels)bank.set(id,pixels)
    this.first=first
    this.end=end
    this.run=make(sampleRate,voice,bank.get(id),position)
    this.port.onmessage=e=>{
      if(e.data)bank.delete(id)
      this.done=true
      this.port.close()
    }
  }
  process([input],[output],params){
    if(this.done||!output.length||currentFrame>=this.end)return false
    const first=Math.max(0,this.first-currentFrame)
    const last=Math.min(output[0].length,this.end-currentFrame)
    if(first<last)this.run(output[0],first,last,input[0],params)
    return true
  }
}
registerProcessor('${voiceName}',Player)
`
}
export function prepareSpectral(ctx:BaseAudioContext){
  if(!ctx.audioWorklet||typeof AudioWorkletNode!=='function')return
  let request=requests.get(ctx)
  if(!request){
    const src=workletUrl(code())
    request=ctx.audioWorklet.addModule(src).then(()=>{loaded.add(ctx)})
      .catch(()=>{}).finally(()=>URL.revokeObjectURL(src))
    requests.set(ctx,request)
  }
  return request
}
export const spectralLoaded=(ctx:BaseAudioContext)=>loaded.has(ctx)

export function playImage(ctx:BaseAudioContext,output:AudioNode,image:SpectralImage,settings:Omit<SpectralVoice,'image'>,
  start:number,end:number,motion?:Motion[],part=0,bind?:ImageBinding){
  const {pixels,name:_name,source:_source,...meta}=image
  if(!pixels||end<=start)return
  const voice:SpectralVoice={image:meta,...settings}
  if(loaded.has(ctx)){
    let pool=pools.get(ctx)
    if(!pool)pools.set(ctx,pool=new Map())
    const resource=pool.get(pixels)??{id:++serial,count:0}
    const data=resource.count?undefined:unpackPlanes(image)
    if(!data&&!resource.count)return
    const node=new AudioWorkletNode(ctx,voiceName,{
      outputChannelCount:[1],channelCountMode:'explicit',channelCount:1,
      parameterData:Object.fromEntries(imageParams.map(key=>[key,image[key]])),
      processorOptions:{voice,id:resource.id,pixels:data,first:Math.round(ctx.sampleRate*start),end:Math.round(ctx.sampleRate*end)},
    })
    resource.count++
    pool.set(pixels,resource)
    const unbind=bind?.(node,part)
    const source=ctx.createConstantSource()
    source.offset.value=0
    if(motion)for(const m of motion){
      if(m===motion[0])source.offset.setValueAtTime(m.cents,start)
      else source.offset.linearRampToValueAtTime(m.cents,start+m.time-motion[0]!.time)
    }
    source.connect(node).connect(output)
    source.addEventListener('ended',()=>{
      unbind?.()
      source.disconnect()
      if(!--resource.count)pool.delete(pixels)
      node.port.postMessage(!resource.count)
      node.disconnect()
      node.port.close()
    },{once:true})
    source.start(start)
    source.stop(end)
    return source
  }
  const data=unpackPlanes(image)
  if(!data)return
  const span=Math.min(30,end-start)
  const buffer=ctx.createBuffer(1,Math.max(1,Math.ceil(span*ctx.sampleRate)),ctx.sampleRate)
  spectralVoice(ctx.sampleRate,voice,data,imagePosition)(buffer.getChannelData(0),0,buffer.length)
  const source=ctx.createBufferSource()
  source.buffer=buffer
  if(span<end-start&&image.loop){source.loop=true;source.loopStart=span*.5;source.loopEnd=span}
  if(motion)bend(source,motion,start)
  source.connect(output)
  source.start(start)
  source.stop(end)
  return source
}
