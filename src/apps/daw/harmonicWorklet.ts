import { workletUrl } from './workletUrl'
import { imagePosition,unpackPlanes } from './spectralImage'
import type { Motion } from './expression'
import type { AdditiveSettings } from './model'
import { curve,shapeProgress } from './formatsCurve'
import { harmonicShape,harmonicColor } from './harmonicShape'
import { harmonicResponse } from './harmonicFilter'
import { harmonicMotion } from './harmonicArt'
import { harmonicBank,lightTimbres } from './harmonicBank'
import { harmonicSpecs } from './harmonicParams'
import { makeChamber } from './fxSpaceDsp'
import { chorusGeometry,makeFlangus } from './fxStudioDsp'
import { harmonicEffects } from './harmonicEffects'
import { lightMotion,lightUnison,lightEnvelope,lightHarmonizer } from './harmlessMotion'
import { harmonicVoice, type HarmonicNote } from './harmonicKernel'
import { spectralVoice } from './spectralKernel'
import { imageParams } from './spectralControls'
import type { ImageBinding } from './spectralWorklet'
import type { HarmonicBinding } from './harmonicStrip'

const name='orion-harmonic-parts'
export const harmonicFxName='orion-harmonic-effects'
const requests=new WeakMap<BaseAudioContext,Promise<void>>()
const loaded=new WeakSet<BaseAudioContext>()
const pools=new WeakMap<BaseAudioContext,Map<string,{id:number;count:number}>>()
let serial=0
function source(){
  const tags=new Set<string>()
  const effects=new Set(['bpm','n784'])
  for(const kind of ['Harmor','Harmless'] as const)
    for(const spec of harmonicSpecs(kind).values())if(spec.slot!==1){
      if(spec.group==='Effects')effects.add('n'+spec.tag)
      else tags.add('n'+spec.tag)
    }
  return `
const effects=${harmonicEffects.toString()}
class SharedFx extends AudioWorkletProcessor {
  static get parameterDescriptors(){
    return ${JSON.stringify([...effects])}.map(name=>({name,automationRate:'k-rate'}))
  }
  constructor(opts){
    super()
    const fx=opts.processorOptions
    this.config=fx
    this.play=effects(sampleRate,fx.light,(${makeFlangus.toString()}),(${chorusGeometry.toString()}),(${makeChamber.toString()}))
    this.port.onmessage=e=>{this.config=e.data}
  }
  process([[left,right]],[[l,r]],params){
    if(!this.config||!l||!r)return false
    const {order,distortion,compression}=this.config
    this.play(left,right,l,r,params,order,distortion,compression)
    return true
  }
}
registerProcessor('${harmonicFxName}',SharedFx)
const timbres=${JSON.stringify(lightTimbres.map(t=>Array.from(t)))}.map(t=>Float32Array.from(t))
const build=${harmonicVoice.toString()}
const lib={timbres,light:${lightMotion.toString()},unison:${lightUnison.toString()},envelope:${lightEnvelope.toString()},harmonize:${lightHarmonizer.toString()},
  shape:${harmonicShape.toString()},color:${harmonicColor.toString()},
  filter:${harmonicResponse.toString()},motion:${harmonicMotion.toString()},
  curve:${curve.toString()},progress:${shapeProgress.toString()},
  image:${spectralVoice.toString()},position:${imagePosition.toString()}
}
const banks=new Map()
class Parts extends AudioWorkletProcessor {
  static get parameterDescriptors(){
    return ${JSON.stringify([...tags,...imageParams])}.map(name=>({name,automationRate:'k-rate'}))
  }
  constructor(opts){
    super()
    const {note,first,end,id,pixels}=opts.processorOptions
    if(pixels)banks.set(id,pixels)
    this.first=first
    this.end=end
    this.play=build(sampleRate,note,lib,banks.get(id))
    this.port.onmessage=e=>{
      if(e.data)banks.delete(id)
      this.done=true
      this.port.close()
    }
  }
  process([input],[[l,r]],params){
    if(this.done||!l||!r||currentFrame>=this.end)return false
    const first=Math.max(0,this.first-currentFrame)
    const end=Math.min(l.length,this.end-currentFrame)
    if(first<end)this.play(l,r,first,end,input[0],params)
    return true
  }
}
registerProcessor('${name}',Parts)`
}

export function prepareHarmonic(ctx:BaseAudioContext){
  if(!ctx.audioWorklet||typeof AudioWorkletNode!=='function')return
  let request=requests.get(ctx)
  if(!request){
    const url=workletUrl(source())
    request=ctx.audioWorklet.addModule(url).then(()=>{loaded.add(ctx)}).catch(()=>{}).finally(()=>URL.revokeObjectURL(url))
    requests.set(ctx,request)
  }
  return request
}
export function harmonicLoaded(ctx:BaseAudioContext,s?:AdditiveSettings){
  return !!s?.origin&&loaded.has(ctx)&&!!harmonicBank(s)
}
export function playHarmonic(ctx:BaseAudioContext,output:AudioNode,patch:AdditiveSettings,
  note:Omit<HarmonicNote,'layer'|'seed'>,stop:number,id:string,motion?:Motion[],bind?:HarmonicBinding,images?:ImageBinding){
  const bank=harmonicBank(patch)
  if(!bank||!loaded.has(ctx))return
  const nodes:AudioScheduledSourceNode[]=[]
  const {start}=note
  let seed=2166136261
  for(const ch of id)seed=Math.imul(seed^ch.charCodeAt(0),16777619)
  let pool=pools.get(ctx)
  if(!pool)pools.set(ctx,pool=new Map())
  for(const [index,layer] of bank.layers.entries()){
    const picture=patch.parts[index]!.image
    const pixels=picture?.pixels
    const resource=pixels?pool.get(pixels)??{id:++serial,count:0}:undefined
    const data=picture&&resource&&!resource.count?unpackPlanes(picture):undefined
    const params:Record<string,number>={}
    for(const n of layer.tags)params['n'+n]=layer.v[n]!
    if(picture)for(const k of imageParams)params[k]=picture[k]
    const node=new AudioWorkletNode(ctx,name,{
      outputChannelCount:[2],channelCountMode:'explicit',channelCount:1,parameterData:params,
      processorOptions:{note:{...note,layer,seed:seed+index},first:Math.round(start*ctx.sampleRate),
        end:Math.round(stop*ctx.sampleRate),id:resource?.id,pixels:data},
    })
    if(resource&&pixels){resource.count++;pool.set(pixels,resource)}
    const unbind=bind?.(node,layer.slot),unimage=picture?images?.(node,index):undefined
    const input=ctx.createConstantSource()
    input.offset.value=0
    if(motion?.length)for(const m of motion){
      if(m===motion[0])input.offset.setValueAtTime(m.cents,start)
      else input.offset.linearRampToValueAtTime(m.cents,start+m.time-motion[0]!.time)
    }
    input.connect(node).connect(output)
    input.addEventListener('ended',()=>{
      unbind?.()
      unimage?.()
      input.disconnect()
      if(resource&&pixels&&!--resource.count)pool.delete(pixels)
      node.port.postMessage(resource?.count===0)
      node.disconnect()
      node.port.close()
    },{once:true})
    input.start(start);input.stop(stop)
    nodes.push(input)
  }
  return nodes
}
