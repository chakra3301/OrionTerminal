import type { Channel } from './model'
import type { Motion } from './expression'
import { buildTable, defaultOsc3, oscillatorSide, waveNames } from './synth'
import { hasModPanel, modFor, oscDials, oscKey, oscTime } from './oscControls'
import { oscState, type OscStrip } from './oscStrip'
import { oscKernel, type ModVoice } from './oscKernel'
import { harmonicCycle } from './oscBands'
import { makeTone, oscillatorPrimitive, type Tone } from './oscTone'
import { fastCoefficients, filterPair, modFilter } from './oscFilter'
import { modulationEngine, tension } from './oscEnvelope'
import { workletUrl } from './workletUrl'

const prepared=new WeakSet<BaseAudioContext>()
const preparing=new WeakMap<BaseAudioContext,Promise<void>>()
const name='orion-three-osc'
const tags=[...oscDials.keys()]
const variants=[
  tags.filter(i=>i<=20||i>=110),
  tags,
  tags.filter(i=>i>20),
  tags.filter(i=>i>=91&&i<108),
]

function moduleSource(){
  return `
const filter=${filterPair.toString()}
const fast=${fastCoefficients.toString()}
const coefficients=${modFilter.toString()}
const begin=${oscKernel.toString()}
const shape=${oscillatorPrimitive.toString()}
const tone=${makeTone.toString()}
const tension=${tension.toString()}
const span=${oscTime.toString()}
const env=${modulationEngine.toString()}
const ranges=${JSON.stringify(Object.fromEntries([...oscDials].map(([tag,d])=>[tag,[d.min,tag===1||tag===8||tag===15?7:d.max]])))}
function limited(id,value){
  const range=ranges[id]
  return Math.max(range[0],Math.min(range[1],Math.round(value)||0))
}
const variants=${JSON.stringify(variants)}
variants.forEach((tags,index)=>{
  const names=tags.map(t=>'osc'+t)
  class Osc extends AudioWorkletProcessor {
    static get parameterDescriptors(){return names.map(name=>({name,automationRate:"a-rate"}))}
    constructor(opts){
      super()
      const voice=opts.processorOptions
      this.values=voice.state.values
      this.varying=new Uint8Array(tags.length)
      const mod=env(this.values,voice.state.bpm,voice.gate,voice.when,voice.elapsed,span,tension)
      const generator=voice.tone?tone(sampleRate,voice.tone,voice.state,shape):undefined
      this.voice=begin(sampleRate,voice,filter(sampleRate,fast,coefficients),mod,generator)
      this.port.onmessage=e=>this.voice.message(e.data)
    }
    process([input],[output],parameters){
      let count=0
      for(let j=0;j<names.length;j++){
        const param=parameters[names[j]]
        this.values[tags[j]]=limited(tags[j],param[0])
        if(param.length>1)this.varying[count++]=j
      }
      if(!count)return this.voice.run(currentFrame,input,output)
      let first=0
      for(let at=1;at<output[0].length;at++){
        for(let k=0;k<count;k++){
          const j=this.varying[k],id=tags[j],n=limited(id,parameters[names[j]][at])
          if(n===this.values[id])continue
          if(first<at&&!this.voice.run(currentFrame,input,output,first,at))return false
          this.values[id]=n
          first=at
        }
      }
      return this.voice.run(currentFrame,input,output,first)
    }
  }
  registerProcessor('${name}'+index,Osc)
})
`
}
export function prepareOsc(ctx:BaseAudioContext){
  if(!ctx.audioWorklet||typeof AudioWorkletNode!=='function')return
  let request=preparing.get(ctx)
  if(!request){
    const url=workletUrl(moduleSource())
    request=ctx.audioWorklet.addModule(url).then(()=>{prepared.add(ctx)})
      .catch(()=>{}).finally(()=>URL.revokeObjectURL(url))
    preparing.set(ctx,request)
  }
  return request
}

const pitchMod=(c:Channel)=>!!(c.modulation?.[69]||c.modulation?.[79])
export function oscPlan(ctx:BaseAudioContext,c:Channel,bpm:number,strip?:OscStrip){
  if(c.voice!=='sample'&&c.voice!=='osc3'||!hasModPanel(c)||!prepared.has(ctx))return
  const osc=c.voice==='osc3'
  const advanced=!!c.modulation
  const live=!('startRendering' in ctx)
  // Plain samples, especially drum hits and large multisampled projects,
  // need no per-note DSP until an envelope, LFO or filter is in use.
  const full=live&&osc||advanced||[0,1,2,3,4].some(i=>strip?.needsEnvelope(i))
  if(!full&&!strip?.automated&&!c.osc3?.highQuality&&!(osc&&c.osc3?.oscillators.some(o=>o.wave==='Rounded saw')))return
  const bank=modFor(c)
  const envelope=!!bank[18]||!!strip?.needsEnvelope(1)
  const tempo=bank[17]!&1?120/bpm:1
  return {
    osc,strip,envelope,full,pitch:!osc&&(pitchMod(c)||!!strip?.needsEnvelope(4)),
    tail:bank[18]?Math.max(.006,Math.min(64,oscTime(bank[24]!)*tempo)):undefined,
  }
}

function voiceData(ch:Channel,hz:number,played:number,seed:string,rate:number):Tone{
  const s=ch.osc3??defaultOsc3
  let noise=0x811c9dc5
  for(const c of seed)noise=Math.imul(noise^c.charCodeAt(0),16777619)
  const random=s.oscillators.map((_,i)=>oscillatorSide({...s,phaseRandom:1},i,false,hz,seed).phase)
  const waves=s.oscillators.map(o=>waveNames.indexOf(o.wave))
  const steps=s.oscillators.map((_,i)=>oscillatorSide(s,i,false,hz,seed).frequency/rate)
  const tables=s.oscillators.map((osc,i)=>{
    if(osc.wave==='Saw'||osc.wave==='Square'||osc.wave==='Draw'&&!osc.points)
      return s.highQuality===false?undefined:harmonicCycle(osc.wave==='Square',steps[i]!)
    if(osc.wave!=='Pulse'&&!osc.points)return
    const f=steps[i]!*rate
    return buildTable(osc.wave==='Pulse'?osc:{...osc,wave:'Draw'},Math.min(64,Math.floor(.49*rate/f)))
  })
  return {hz,played,random,noise,tables,waves,steps,scale:Math.min(1,s.oscillators.reduce((sum,o,i)=>sum+(s.am&&i===2?0:o.level),0))}
}

export function modulatedVoice(ctx:BaseAudioContext,ch:Channel,amp:AudioNode,
  plan:NonNullable<ReturnType<typeof oscPlan>>,bpm:number,hz:number,start:number,end:number,
  duration:number,elapsed:number,played:number,seed:string,motion?:Motion[],sample?:AudioBufferSourceNode){
  const {strip,osc,full,envelope,pitch}=plan
  const state=oscState(ch,bpm)
  const voice:ModVoice={state,when:start,end,gate:elapsed+duration,elapsed,envelope,motion,
    tone:osc?voiceData(ch,hz,played,seed,ctx.sampleRate):undefined}
  const nodes:AudioWorkletNode[]=[],free:(()=>void)[]=[]
  const make=(mode:number)=>{
    const ids=variants[mode]!
    const node=new AudioWorkletNode(ctx,name+mode,{
      outputChannelCount:[mode===3?1:2],channelCountMode:'explicit',channelCount:osc?1:2,
      parameterData:Object.fromEntries(ids.map(n=>[oscKey(n),state.values[n]!])),
      processorOptions:mode===3?{...voice,pitchOnly:true}:voice,
    })
    if(strip)free.push(strip.bind(node))
    nodes.push(node)
    return node
  }
  const node=make(osc?full?1:0:2)
  node.connect(amp)
  const source=sample??ctx.createConstantSource()
  if('offset' in source){
    source.offset.value=0
    if(motion)for(const point of motion){
      if(point===motion[0])source.offset.setValueAtTime(point.cents,start)
      else source.offset.linearRampToValueAtTime(point.cents,start+point.time-motion[0]!.time)
    }
    source.start(start)
    source.stop(end)
  }else if(pitch)make(3).connect(source.detune)
  source.connect(node)
  source.addEventListener('ended',()=>{
    free.forEach(fn=>fn())
    for(const part of nodes){
      part.port.postMessage({done:true})
      part.disconnect()
      part.port.close()
    }
    source.disconnect()
  },{once:true})
  return {source,release:(gate:number)=>nodes.forEach(part=>part.port.postMessage({gate}))}
}
