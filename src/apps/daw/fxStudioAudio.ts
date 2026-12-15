import type { Processor } from './fxAudio'
import { keyLanes } from './midiOutFx'
import type { Effect } from './model'
import { shapeProgress, waveAt } from './fxShapeMath'
import { curve } from './formatsCurve'
import { maxBands, studioAutomatable, studioSpecs, voiceMaps, type StudioType } from './fxStudio'
import { makeEffector, padBeats } from './fxStudioPad'
import { graphicTables,makeEquo } from './fxStudioGraphic'
import { luxeGain,luxeTime,luxeDecay,makeLuxe } from './fxStudioLuxe'
import { flangeTime,flangeRate,vintageDelay,vintageRate,makeFlanger,makeVintage,makeHyper } from './fxStudioMod'
import { splitGain,splitHz,splitDelay,makeSplitter } from './fxStudioSplit'
import { analyze } from './fxAnalyzer'
import { makePitchShift } from './fxStudioPitch'
import { makeChain } from './fxStudioChain'
import { makeHalfBand } from './fxOversample'
import { phaseHz,phaseRate } from './fxStudioPedals'
import { makePedals,makeVintagePhase } from './fxStudioPedalAudio'
import { makeTransporter,makeShortLimiter,makeScratch } from './fxStudioLoopAudio'
import { impulseData } from './fxImpulse'
import { watchSlot } from './fxStudioScope'
import { makeLifter,makeEmphasis,makeSqueeze,bassCut,bassGain,emphasisDelay,squeezeStep,punchTime } from './fxStudioMaster'
import { makeBassBoost,makeSend,makeMute,makeClassicDelay,classicTempo,makeShift,shiftHz,makePhase,phaserRate } from './fxStudioClassic'
import { makeVocoder } from './fxStudioVoice'
import { makeVoiceCarrier,makeVoiceFilter } from './fxVoiceCarrier'
import { makeVoiceBands,voiceHz } from './fxVoiceBands'
import { enhancerProfiles } from './fxEnhance'
import { makeStereoShaper, makeFlangus, makeCenter, chorusGeometry } from './fxStudioDsp'
import { makeMaximus } from './fxStudioMax'
import { makeDynamicsSpans } from './fxLimiter'
import { delay3Scale, echoSeconds, makeDelay3 } from './fxStudioDelay'
import { bankGain, bankHz, makeFilter, makeDelayBank, makeLovePhilter, makeStudioFilter } from './fxStudioBanks'
import { makeGrossBeat, makePitcher } from './fxStudioTime'
import { makeMultiComp, compressorCutoff } from './fxStudioComp'
import { makeSpreader, makeTransient, makeBlood, bypassHz } from './fxStudioColor'

export const studioReady=new WeakSet<BaseAudioContext>()
const prefix='orion-studio-'
const types=Object.keys(studioSpecs) as StudioType[]
const descriptors=Object.fromEntries(types.map(type=>[type,Object.entries(studioSpecs[type])
  .filter(([name])=>studioAutomatable(type,name))
  .map(([name,{min,max,initial}])=>({name,defaultValue:initial,minValue:min,maxValue:max,
    automationRate:type==='maximus'||type==='grossbeat'||type==='pitcher'||type==='multicomp'?'a-rate':'k-rate'}))]))

// Each processor only exposes its own dials. Maps and discrete switches
// travel as immutable snapshots. AudioParams carry the sample-clock events.
export function studioCode(){
  return `
const dynamicsKernel=${makeMaximus.toString()}
{
const filter=${makeFilter.toString()}
const vocal=${makeVocoder.toString()}
const voiceCarrier=${makeVoiceCarrier.toString()},voiceFilter=${makeVoiceFilter.toString()}
const voiceBands=${makeVoiceBands.toString()},voiceFrequency=${voiceHz.toString()}
const oversample=${makeHalfBand.toString()}
const factories={
  center:${makeCenter.toString()},
  transporter:${makeTransporter.toString()},emphasizer:${makeShortLimiter.toString()},scratcher:${makeScratch.toString()},
  hardcore:${makePedals.toString()},
  vintagephaser:(rate)=> (${makeVintagePhase.toString()})(rate,${phaseHz.toString()},${phaseRate.toString()}),
  distructor:rate=>(${makeChain.toString()})(rate,oversample),
  squeeze:(rate)=> (${makeSqueeze.toString()})(rate,${squeezeStep.toString()},${punchTime.toString()}),
  lowlifter:(rate)=> (${makeLifter.toString()})(rate,${bassCut.toString()},${bassGain.toString()}),
  emphasis:(rate)=> (${makeEmphasis.toString()})(rate,${emphasisDelay.toString()}),
  pitchshift:${makePitchShift.toString()},
  flsend:${makeSend.toString()},bassboost:${makeBassBoost.toString()},mute2:${makeMute.toString()},
  delay1:(rate)=> (${makeClassicDelay.toString()})(rate,${classicTempo.toString()}),
  frequencys:(rate)=> (${makeShift.toString()})(rate,${shiftHz.toString()}),
  flphaser:(rate)=> (${makePhase.toString()})(rate,${phaserRate.toString()}),
  flanger:(rate)=> (${makeFlanger.toString()})(rate,${flangeTime.toString()},${flangeRate.toString()}),
  vintagechorus:(rate)=> (${makeVintage.toString()})(rate,${vintageRate.toString()},${vintageDelay.toString()}),
  hyperchorus:${makeHyper.toString()},
  splitter:(rate)=> (${makeSplitter.toString()})(rate,${splitGain.toString()},${splitHz.toString()},${splitDelay.toString()}),
  equo:${makeEquo.toString()},
  luxeverb:(rate)=> (${makeLuxe.toString()})(rate,${luxeGain.toString()},${luxeTime.toString()},${luxeDecay.toString()}),
  effector:(rate)=> (${makeEffector.toString()})(rate,${padBeats.toString()}),
  vocoder:(rate,spec)=>vocal(rate,spec,false,voiceCarrier,voiceFilter,dynamicsKernel,spec.boost,voiceBands,voiceFrequency),
  vocodex:(rate,spec)=>vocal(rate,spec,true,voiceCarrier,voiceFilter,dynamicsKernel,spec.boost,voiceBands,voiceFrequency),
  transient:${makeTransient.toString()},blood:${makeBlood.toString()},
  spreader:(rate)=> (${makeSpreader.toString()})(rate,${bypassHz.toString()}),
  multicomp:(rate,spec)=> (${makeMultiComp.toString()})(rate,${compressorCutoff.toString()},spec),
  filter:(rate)=> (${makeStudioFilter.toString()})(rate,false),
  fastlp:(rate)=> (${makeStudioFilter.toString()})(rate,true),
  delay3:(rate)=> (${makeDelay3.toString()})(rate,${echoSeconds.toString()},${delay3Scale.toString()}),
  delaybank:(rate)=> (${makeDelayBank.toString()})(rate,filter,${bankHz.toString()},oversample,${bankGain.toString()}),
  lovephilter:(rate,spec)=> (${makeLovePhilter.toString()})(rate,spec,filter,oversample),
  maximus:dynamicsKernel,stereoshaper:${makeStereoShaper.toString()},
  flangus:(rate)=> (${makeFlangus.toString()})(rate,${chorusGeometry.toString()}),
  pitcher:${makePitcher.toString()},
  grossbeat:(rate,spec)=>(${makeGrossBeat.toString()})(rate,spec,${shapeProgress.toString()},${curve.toString()})
}
const descriptors=${JSON.stringify(descriptors)}
const keyLanes=${JSON.stringify(keyLanes)}
for(const [type,create] of Object.entries(factories)){
  const keyboard=keyLanes[type]
  const defs=keyboard?descriptors[type].concat(keyboard.map(name=>({
    name,defaultValue:0,minValue:0,maxValue:32767,automationRate:'a-rate'
  }))):descriptors[type]
  const names=defs.map(d=>d.name)
  const align=type==='maximus'||type==='grossbeat'||type==='multicomp'||type==='splitter'||type==='pitchshift'||type==='vocodex'
    ||type==='distructor'||type==='lowlifter'||type==='emphasis'||type==='vintagephaser'
    ||type==='emphasizer'||type==='transporter'||type==='lovephilter'||type==='delaybank'
  registerProcessor('${prefix}'+type,class extends AudioWorkletProcessor {
    static get parameterDescriptors(){
      return defs.concat([{name:'tempo',defaultValue:120,minValue:5,maxValue:600,automationRate:'k-rate'},
        {name:'beatOffset',defaultValue:0,automationRate:'k-rate'}])
    }
    constructor({processorOptions}){
      super()
      this.spec=processorOptions
      if(keyboard)this.spec.keys=new Float32Array(keyboard.length)
      if(type==='maximus'||type==='multicomp'||keyboard)this.spans=(${makeDynamicsSpans.toString()})(names)
      if((type==='grossbeat'||type==='pitcher')&&this.spec.live)this.spec.meter=new Float32Array(8)
      if(type==='maximus'&&this.spec.live)this.spec.meter=new Float32Array(3076)
      if(type==='multicomp'&&this.spec.live)this.spec.meter=new Float32Array(3073)
      if(type==='vocodex'&&this.spec.live)this.spec.meter=new Float32Array(106)
      if(type==='transporter'||type==='scratcher'||type==='emphasizer')this.spec.meter=new Float32Array(type==='transporter'?260:8)
      this.run=create(sampleRate,this.spec)
      this.p=this.spans?name=>{
        const v=this.values[name]
        return v?(v[this.spec.begin]??v[0]):(this.spec.values[name]??0)
      }:name=>this.spec.values[name]??0
      this.port.onmessage=({data})=>{
        if(!data)this.done=true
        else Object.assign(this.spec,data)
      }
    }
    process([input,modulator,carrier],[output,dry,send,middle,high],params){
      if(this.done)return false
      if(!align)for(let i=0;i<dry.length;i++){
        const samples=input[i]||input[0]
        if(samples)dry[i].set(samples)
      }
      const tempo=params.tempo[0]
      const beat=currentTime*tempo/60+params.beatOffset[0]
      if(this.spans){
        this.values=params
        const count=output[0].length,marks=this.spans(params,count)
        let start=0
        do{
          let end=marks?start+1:count
          while(end<count&&!marks[end])end++
          this.spec.begin=start
          this.spec.end=end
          if(keyboard)for(let i=0;i<keyboard.length;i++)this.spec.keys[i]=this.p(keyboard[i])
          this.run(input,output,this.p,tempo,beat,dry)
          start=end
        }while(start<count)
      }else{
        for(const name of names)this.spec.values[name]=params[name][0]
        this.run(input,output,this.p,tempo,beat,dry,modulator,carrier,send,middle,high)
      }
      if(this.spec.inspect){
        this.spec.inspect=false
        this.port.postMessage(this.spec.meter)
      }
      return true
    }
  })
}
}
`
}

export function studioTables(fx:Effect):Record<string,Float32Array>{
  if(fx.type==='scratcher'&&fx.impulse){
    const [left,right]=impulseData(fx.impulse)
    return {left,right}
  }
  if(fx.type==='equo')return graphicTables(fx.maps)
  const tables:Record<string,Float32Array>={}
  if(fx.type==='grossbeat'){
    const slots=tables.slots=new Float32Array(72*5)
    const held=tables.keyHeld=new Float32Array(72)
    for(let i=0;i<72;i++){
      const key=(i<36?'time':'volume')+(i%36)
      const m=fx.grossSlots?.[key]
      held[i]=Number(!!m?.keyHeld)
      slots.set([m?.trigger??5,m?.position??5,Number(!!m?.oneShot),Number(!!m?.linked),m?.hold??0],i*5)
      const points=fx.maps?.[key]
      if(!points)continue
      const data=tables[key]=new Float32Array(points.length*4)
      points.forEach(({x,y,tension,shape},j)=>data.set([x,y,tension,shape],j*4))
    }
    return tables
  }
  const fill=(points:NonNullable<Effect['curve']>,n:number,amplitude=false)=>{
    const table=new Float32Array(n+1)
    for(let i=0;i<=n;i++){
      const y=waveAt(points,i/n)
      table[i]=amplitude?.5*(3**(2*y)-1):y
    }
    return table
  }
  if(fx.type==='maximus'){
    for(const name of maxBands)tables[name]=fill(fx.maps?.[name]??defaultMap(fx.type,name),4096,true)
  }else for(const [key,points] of Object.entries(fx.maps??{})){
    if((fx.type==='vocodex'||fx.type==='vocoder')&&voiceMaps.includes(key))tables[key]=fill(points,1024)
    if(fx.type==='lovephilter'&&/^b[0-7]Shape$/.test(key))tables[key]=fill(points,4096)
    if(fx.type==='lovephilter'&&/^b[0-7](Pan|Volume|Cutoff|Res|P[4-7])([0-9XY]|Input|LFO)$/.test(key)){
      tables[key]=fill(points,1024)
      if(/[0-9]$/.test(key)&&points[0]!.y!==points[points.length-1]!.y){
        // The next cycle starts at the previous endpoint.
        const next=points.slice()
        next[0]={...points[0]!,y:points[points.length-1]!.y}
        tables[key+'Loop']=fill(next,1024)
      }
    }
  }
  return tables
}

export function defaultMap(type:StudioType,name:string){
  const point=(x:number,y:number)=>({x,y,tension:0,shape:0})
  if(type==='maximus')return [point(0,0),point(.5,.5),point(1,.5)]
  if(type==='lovephilter'&&name.endsWith('Shape'))return [point(0,0),point(1,1)]
  if(type==='vocodex'||type==='vocoder'){
    if(name==='distribution')return [point(0,.14293710887432098),point(1,.9917563796043396)]
    if(name==='saturation')return [point(0,0),point(1,1)]
    const level=['threshold','bandPass','saturationMix'].includes(name)?0:.5
    return [point(0,level),point(1,level)]
  }
  const y=type==='lovephilter'&&(!/(Volume|P[4-7])/.test(name)||name.endsWith('LFO'))?.5:1
  return [point(0,y),point(1,y)]
}

export function studioProcessor(ctx:BaseAudioContext,type:StudioType,input:AudioNode,output:AudioNode,dry:AudioNode):Processor{
  if(type==='wavecandy'||type==='spectroman'||type==='dbmeter')return analyze(ctx,input,output,dry)
  if(!studioReady.has(ctx)){
    // Keep old WebViews audible if AudioWorklet is unavailable.
    input.connect(dry)
    input.connect(output)
    return {update(){}}
  }
  let node:AudioWorkletNode|undefined
  const watch=!('startRendering' in ctx)&&['transporter','scratcher','emphasizer','maximus','grossbeat','pitcher','multicomp','vocodex'].includes(type)?
    watchSlot(()=>node?.port):undefined
  let previous='',curves='',tempo=120,record:string|undefined
  const staticKeys=Object.keys(studioSpecs[type]).filter(k=>!studioAutomatable(type,k))
  const voice=type==='vocoder'||type==='vocodex'
  const sidechain=voice||type==='luxeverb'||type==='frequencys'||type==='transporter'?ctx.createGain():undefined,carrier=voice?ctx.createGain():undefined
  const aux=type==='equo'||type==='flsend'||type==='transporter'||type==='stereoshaper'?1:type==='splitter'?3:0
  const returns=aux?new Map(Array.from({length:aux},(_,i)=>{
    const mix=ctx.createGain(),trim=ctx.createGain()
    mix.connect(trim)
    return [i+1,{mix,trim}] as const
  })):undefined
  return {
    sidechain,carrier,returns,watch,
    keys:type==='pitcher'||type==='grossbeat'?()=>node&&keyLanes[type].map(name=>node!.parameters.get(name)!):undefined,
    update(fx,p,set,bpm){
      const values=Object.fromEntries(staticKeys.map(k=>[k,p(k)]))
      const knobs=JSON.stringify(values),maps=JSON.stringify(fx.grossSlots?[fx.maps,fx.grossSlots]:fx.maps??{})
      if(!node){
        node=new AudioWorkletNode(ctx,prefix+type,{numberOfInputs:voice?3:sidechain?2:1,numberOfOutputs:2+aux,
          outputChannelCount:Array(2+aux).fill(2),
          channelCount:2,channelCountMode:'explicit',processorOptions:{values,tables:studioTables(fx),live:!!watch,
            boost:type==='vocodex'?enhancerProfiles[0]:type==='vocoder'?{ahead:0}:undefined}})
        input.connect(node)
        sidechain?.connect(node,0,1)
        carrier?.connect(node,0,2)
        node.connect(output,0)
        node.connect(dry,1)
        if(returns)for(const [index,tap] of returns)node.connect(tap.mix,1+index)
      }else if(previous!==knobs||curves!==maps||record!==fx.impulse?.pcm){
        node.port.postMessage(curves!==maps||record!==fx.impulse?.pcm?{values,tables:studioTables(fx)}:{values})
      }
      record=fx.impulse?.pcm
      if(!previous||bpm!==tempo){
        tempo=bpm
        set(node.parameters.get('tempo')!,tempo)
      }
      for(const {name} of descriptors[type]!)set(node.parameters.get(name)!,p(name),name)
      previous=knobs
      curves=maps
    },
    timeline(step,at,clock,to){
      if(!node||!['delay1','pitchshift','frequencys','delay3','delaybank','grossbeat','lovephilter','effector','luxeverb','vintagechorus','vintagephaser','transporter'].includes(type))return
      const speed=node.parameters.get('tempo')!,origin=node.parameters.get('beatOffset')!
      const start=clock?.time(step)??0
      speed.cancelScheduledValues(at)
      origin.cancelScheduledValues(at)
      const write=(position:number)=>{
        const value=clock?.bpm(position)??tempo
        const t=at+((clock?.time(position)??start)-start)
        speed.setValueAtTime(value,t)
        origin.setValueAtTime(position/4-t*value/60,t)
      }
      write(step)
      if(clock?.dynamic&&to&&to>step){
        const stride=Math.max(.125,(to-step)/65536)
        for(let i=step+stride;i<to;i+=stride)write(i)
      }
    },
    dispose(){
      watch?.()
      sidechain?.disconnect()
      carrier?.disconnect()
      if(returns)for(const tap of returns.values())tap.mix.disconnect()
      node?.port.postMessage(null)
      node?.disconnect()
    },
  }
}
