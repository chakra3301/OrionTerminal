import { clamp, type Channel } from './model'
import { granularLoaded } from './granularAudio'
import { fmRingName } from './fmFxDsp'
import { cloneFx, validFx, type FmFx } from './fmFx'
import { fmStart } from './fmControl'
import { cloneMotion, fmMapped, validMotion, type FmMotion } from './fmMotion'
import { FmMod, type AxisSource } from './fmMod'
import { faderGain } from './levels'
import { bend, type Motion } from './expression'
import { fmArtLevel, validKnobs, cloneEnvelope, validEnvelope, scheduleFm, type FmEnvelope } from './fmArt'
import { cloneRouting, validRouting, type FmRouting } from './fmRouting'
import { clonePartials, partialCoefficients, validPartials, type FmPartials } from './fmPartials'
import { nativeWave, nativeUnison } from './fmNative'
import { connectFmBuses } from './fmBuses'

export const fmWaves=['Sine','Triangle','Saw','Square','Pulse','Half','Fold','Draw'] as const
export const fmFilters=['off','lowpass','highpass','bandpass','notch'] as const
export const cycleLength=64
export type FmWave=typeof fmWaves[number]
export const xyCount=65
export interface FmOperator extends FmMotion {
  inverted?:boolean
  offsetHz?:number
  shape?:number
  partials?:FmPartials
  volumeEnv?:FmEnvelope
  pitchEnv?:FmEnvelope
  pitchRange?:number
  modEnv?:FmEnvelope
  levelX?:number[]
  levelY?:number[]
  modX?:number[]
  modY?:number[]
  enabled:boolean
  wave:FmWave
  points?:number[]
  ratio:number
  fixed:boolean
  frequency:number
  fine:number
  phase:number
  level:number
  pan:number
  output:number
  attack:number
  decay:number
  sustain:number
  release:number
}
export interface FmSettings {
  // A passive compressed Sytrus state. Never evaluated by the audio engine.
  origin?:{state:string;bpm:number}
  stages?:number[]
  routing?:FmRouting
  fx?:FmFx
  ring?:number[][]
  unisonLevel?:number
  unisonPhase?:number
  cutoffX?:number[]
  cutoffY?:number[]
  resonanceX?:number[]
  resonanceY?:number[]
  native?:boolean // Sytrus modulation-index taper
  operators:FmOperator[]
  matrix:number[][] // [source][destination], signed depth
  depth:number
  volume:number
  unison:number
  detune:number
  width:number
  phaseRandom:number
  filter:typeof fmFilters[number]
  cutoff:number
  resonance:number
  sweep:number
  fall:number
  drive:number
}
const tau=Math.PI*2
const six=Array.from({length:6},(_,i)=>i)
const sineTable=Float64Array.from({length:cycleLength},(_,i)=>Math.sin(tau*i/cycleLength))

export function fmOperator(ratio=1,output=0,extra:Partial<FmOperator>={}):FmOperator {
  return {enabled:true,wave:'Sine',ratio,fixed:false,frequency:440,fine:0,phase:0,
    level:1,pan:0,output,attack:.001,decay:.45,sustain:1,release:.28,...extra}
}
export type FmRoute=[number,number,number]
export function fmMatrix(routes:FmRoute[]=[]) {
  const matrix=six.map(()=>six.map(()=>0))
  for(const [from,to,amount] of routes)matrix[from-1]![to-1]=amount
  return matrix
}

export function fmPatch(operators:FmOperator[],routes:FmRoute[]=[],global:Partial<FmSettings>={}):FmSettings {
  return {
    operators:six.map(i=>operators[i]??fmOperator(i+1)),matrix:fmMatrix(routes),
    depth:1,volume:.82,unison:1,detune:9,width:.68,phaseRandom:0,
    filter:'off',cutoff:7500,resonance:.8,sweep:0,fall:.38,drive:0,...global,
  }
}

export const defaultFm=fmPatch([
  fmOperator(1,1,{decay:2.8,sustain:.27}),
  fmOperator(2,0,{decay:.74,sustain:.13}),
  fmOperator(1,.48,{fine:4,pan:.28,decay:1.6,sustain:.32}),
  fmOperator(3,0,{decay:.36,sustain:.06}),
  fmOperator(5,.18,{fine:2,pan:-.35,decay:.33,sustain:.01}),
  fmOperator(7,0,{decay:.11,sustain:0}),
],[[2,1,.32],[4,3,.44],[6,5,.45],[6,2,.12]])

export function cloneFm(s:FmSettings):FmSettings {
  return {...s,origin:s.origin&&{...s.origin},stages:s.stages?.slice(),routing:cloneRouting(s.routing),fx:cloneFx(s.fx),ring:s.ring?.map(row=>row.slice()),cutoffX:s.cutoffX?.slice(),cutoffY:s.cutoffY?.slice(),resonanceX:s.resonanceX?.slice(),resonanceY:s.resonanceY?.slice(),
    operators:s.operators.map(o=>({...o,...cloneMotion(o),partials:clonePartials(o.partials),points:o.points?.slice(),levelX:o.levelX?.slice(),levelY:o.levelY?.slice(),
      volumeEnv:cloneEnvelope(o.volumeEnv),pitchEnv:cloneEnvelope(o.pitchEnv),modEnv:cloneEnvelope(o.modEnv),
      modX:o.modX?.slice(),modY:o.modY?.slice()})),matrix:s.matrix.map(row=>row.slice())}
}

export function isFmSettings(value:unknown):value is FmSettings {
  const s=value as FmSettings
  const range=(n:number,min=0,max=1)=>Number.isFinite(n)&&n>=min&&n<=max
  const array=<T>(a:T[],length:number,valid:(x:T)=>boolean)=>Array.isArray(a)&&a.length===length&&
    Array.from(a).every(valid)
  const xy=(curve?:number[])=>curve===undefined||array(curve,xyCount,n=>range(n))
  return !!s&&(s.origin===undefined||!!s.native&&!!s.origin&&range(s.origin.bpm,10,522)&&
    typeof s.origin.state==='string'&&s.origin.state.length>=16&&s.origin.state.length<=349528&&
    s.origin.state.length%4===0&&/^[a-zA-Z0-9+/]+={0,2}$/.test(s.origin.state))&&validKnobs(s.stages,8)&&[s.cutoffX,s.cutoffY,s.resonanceX,s.resonanceY].every(xy)&&(s.native===undefined||typeof s.native==='boolean')&&range(s.depth,0,2)&&range(s.volume,0,s.native?1.905:1)&&Number.isInteger(s.unison)&&range(s.unison,1,s.native?9:3)&&
    (s.unisonLevel===undefined||range(s.unisonLevel))&&(s.unisonPhase===undefined||range(s.unisonPhase))&&
    validRouting(s.routing,f=>[f.cutoffX,f.cutoffY,f.resonanceX,f.resonanceY].every(xy)&&
      fmFilters.includes(f.filter)&&range(f.cutoff,20,20000)&&range(f.resonance,.35,15))&&
    range(s.detune,0,50)&&range(s.width)&&range(s.phaseRandom)&&fmFilters.includes(s.filter)&&
    range(s.cutoff,20,20000)&&range(s.resonance,.35,15)&&range(s.sweep,-6,6)&&range(s.fall,.005,8)&&range(s.drive)&&
    validFx(s.fx)&&(s.ring===undefined||array(s.ring,6,row=>array(row,6,v=>range(v,-1,1))))&&
    array(s.matrix,6,row=>array(row,6,v=>range(v,-1,1)))&&
    array(s.operators,6,o=>!!o&&[o.levelX,o.levelY,o.modX,o.modY].every(xy)&&typeof o.enabled==='boolean'&&typeof o.fixed==='boolean'&&fmWaves.includes(o.wave)&&
      range(o.ratio,s.native?.0001:.125,s.native?64:32)&&range(o.frequency,.1,16000)&&range(o.fine,-100,100)&&range(o.phase,-180,180)&&
      (o.offsetHz===undefined||range(o.offsetHz,-9999.99,9999.99))&&
      (o.pitchRange===undefined||range(o.pitchRange,0,4800))&&
      (o.shape===undefined||range(o.shape,0,512))&&
      (o.inverted===undefined||typeof o.inverted==='boolean')&&validMotion(o,xy)&&validPartials(o.partials)&&validEnvelope(o.volumeEnv)&&validEnvelope(o.pitchEnv)&&validEnvelope(o.modEnv)&&
      range(o.level)&&range(o.pan,-1,1)&&range(o.output)&&range(o.attack,0,8)&&range(o.decay,.001,12)&&
      range(o.sustain)&&range(o.release,.001,8)&&
      (o.points===undefined||array(o.points,cycleLength,x=>range(x,-1,1))))
}

export function fmWaveform(wave:FmWave,points?:number[]) {
  if(wave==='Draw'&&points)return points.slice()
  return Array.from({length:cycleLength},(_,i)=>{
    const phase=i/cycleLength
    const sine=Math.sin(tau*phase)
    switch(wave) {
      case 'Saw':return phase<.5?2*phase:2*phase-2
      case 'Square':return phase<.5?1:-1
      case 'Triangle':return Math.asin(sine)*2/Math.PI
      case 'Pulse':return phase<.25?1:-1/3
      case 'Half':return Math.max(0,sine)*1.45-.46
      case 'Fold':return Math.sin(sine*3.8)
      default:return sine
    }
  })
}

// Remove DC and rotate each harmonic by its own frequency multiple. Web Audio
// constructs band-limited oscillator tables from the Fourier coefficients.
export function fmCoefficients(o:FmOperator,phase:number) {
  if(o.partials)return partialCoefficients(o.partials,phase,o.shape)
  const samples=fmWaveform(o.wave,o.points)
  const n=samples.length
  const real=new Float32Array(n/2),imag=new Float32Array(n/2)
  let energy=0
  for(let k=1;k<n/2;k++) {
    let sine=0,cosine=0
    for(let j=0;j<n;j++) {
      sine+=samples[j]!*sineTable[k*j%n]!
      cosine+=samples[j]!*sineTable[(k*j+n/4)%n]!
    }
    const a=tau*k*phase
    real[k]=(cosine*Math.cos(a)+sine*Math.sin(a))*2/n
    imag[k]=(sine*Math.cos(a)-cosine*Math.sin(a))*2/n
    energy+=sine*sine+cosine*cosine
  }
  return {real,imag,energy}
}

const cache=new WeakMap<BaseAudioContext,Map<string,PeriodicWave>>()
function setWave(ctx:BaseAudioContext,osc:OscillatorNode,o:FmOperator,phase:number) {
  if(o.shape!==undefined&&o.wave!=='Draw'){
    if(o.shape===0&&phase===0){osc.type='sine';return true}
    osc.setPeriodicWave(nativeWave(ctx,o.shape,phase))
    return true
  }
  if(phase===0) {
    if(o.wave==='Sine'){osc.type='sine';return true}
    if(o.wave==='Triangle'){osc.type='triangle';return true}
    if(o.wave==='Saw'){osc.type='sawtooth';return true}
    if(o.wave==='Square'){osc.type='square';return true}
  }
  const waves=cache.get(ctx)??new Map<string,PeriodicWave>()
  const key=[o.wave,o.shape,phase,o.partials?[o.partials.levels,o.partials.phases].join('/'):o.wave==='Draw'?o.points?.join(','):''].join('/')
  let wave=waves.get(key)
  if(!wave) {
    const {real,imag,energy}=fmCoefficients(o,phase)
    if(energy<1e-12)return false
    wave=ctx.createPeriodicWave(real,imag)
    if(waves.size>=96)waves.delete(waves.keys().next().value!)
    waves.set(key,wave)
    cache.set(ctx,waves)
  }
  osc.setPeriodicWave(wave)
  return true
}

export function fmFrequency(o:FmOperator,hz:number,cents=0) {
  return Math.abs(o.fixed?o.frequency:hz*o.ratio+(o.offsetHz??0))*2**((o.fine+cents)/1200)
}

export function fmLevel(o:FmOperator,t:number) {
  if(o.volumeEnv)return fmArtLevel(o.volumeEnv,t)
  if(t<o.attack)return t/o.attack
  return o.sustain+(1-o.sustain)*Math.exp(-5*(t-o.attack)/o.decay)
}

function shape(param:AudioParam,o:FmOperator,start:number,elapsed:number,gate:number,stop:number) {
  if(o.volumeEnv)return scheduleFm(param,o.volumeEnv,start,elapsed,gate,stop,v=>v*o.level)
  const held=Math.max(0,Math.min(gate,stop-start))
  param.setValueAtTime(o.level*fmLevel(o,elapsed),start)
  if(o.attack>elapsed) {
    const rise=Math.min(o.attack-elapsed,held)
    param.linearRampToValueAtTime(o.level*fmLevel(o,elapsed+rise),start+rise)
  }
  const decay=Math.max(0,o.attack-elapsed)
  if(decay<held&&o.sustain<1)param.setTargetAtTime(o.level*o.sustain,start+decay,o.decay/5)
  if(start+held<stop){
    param.setValueAtTime(o.level*fmLevel(o,elapsed+held),start+held)
    param.linearRampToValueAtTime(0,start+held+o.release)
  }
}

// Trace backwards from audible carriers. Every back edge receives a one-quantum
// delay so feedback loops are legal AudioNode graphs, including the diagonal.
export function fmGraph(s:FmSettings,automated?:(index:number)=>boolean) {
  const active=new Set<number>(),stack=new Set<number>()
  const feedback=new Set<number>()
  const carriers=new Set<number>()
  s.ring?.forEach((row,i)=>{if(row.some(Boolean))carriers.add(i)})
  function visit(target:number){
    const o=s.operators[target]!
    if(!o.enabled||!o.level&&!carriers.has(target)&&!automated?.(target)||active.has(target))return
    active.add(target);stack.add(target)
    for(const from of six) {
      if(!(s.depth&&s.matrix[from]![target])&&!s.ring?.[from]?.[target])continue
      if(stack.has(from))feedback.add(from*6+target)
      else visit(from)
    }
    stack.delete(target)
  }
  for(const i of six)if(s.operators[i]!.output)visit(i)
  return {active,feedback}
}

function tone(ctx:BaseAudioContext,amp:AudioNode,s:FmSettings,start:number,elapsed:number,control:FmMod) {
  let target=amp
  if(!s.routing&&s.filter!=='off'){
    const filter=ctx.createBiquadFilter()
    filter.type=s.filter
    filter.Q.value=s.filter==='lowpass'||s.filter==='highpass'?20*Math.log10(s.resonance):s.resonance
    const cutoff=Math.min(s.cutoff,ctx.sampleRate*.48)
    const from=clamp(cutoff*2**s.sweep,20,ctx.sampleRate*.48)
    if(s.cutoffX||s.cutoffY||control.active(328)){
      if(s.sweep) {
        filter.detune.setValueAtTime(s.sweep*1200*Math.exp(-elapsed*5/s.fall),start)
        filter.detune.setTargetAtTime(0,start,s.fall/5)
      }
    } else {
      filter.frequency.setValueAtTime(cutoff+(from-cutoff)*Math.exp(-elapsed*5/s.fall),start)
      if(from!==cutoff)filter.frequency.setTargetAtTime(cutoff,start,s.fall/5)
    }
    control.filter(filter,s)
    filter.connect(target)
    target=filter
  }
  if(s.drive>0) {
    const node=ctx.createWaveShaper()
    const amount=1+s.drive*12
    node.curve=Float32Array.from({length:2049},(_,i)=>Math.tanh((i/1024-1)*amount)/Math.sqrt(amount))
    node.oversample='2x'
    node.connect(target)
    target=node
  }
  return target
}

function randomPhase(seed:string,index:number) {
  let hash=0x811c9dc5
  for(const c of seed+'|'+index)hash=Math.imul(hash^c.charCodeAt(0),16777619)
  return (hash>>>0)/0x100000000
}

export function playFm(ctx:BaseAudioContext,amp:AudioNode,s:FmSettings,hz:number,
  start:number,stop:number,elapsed:number,seed:string,gate=stop-start,motion?:Motion[],played=elapsed,
  fixed?:Set<AudioScheduledSourceNode>,ch:Pick<Channel,'modX'|'modY'>={},bus?:AxisSource,
  key=60,velocity=1,bpm=120,wet?:AudioNode):AudioScheduledSourceNode[] {
  const sources:OscillatorNode[]=[]
  const control=new FmMod(ctx,ch,bus,{start,stop,elapsed,gate,velocity,key,bpm,s})
  const {active,feedback}=fmGraph(s,i=>control.active(fmStart(i)+1))
  if(!active.size||s.volume===0&&!control.active(0))return sources
  const target=tone(ctx,amp,s,start,elapsed,control)
  const mix=ctx.createGain()
  mix.connect(target)
  const fx=wet&&ctx.createGain()
  fx?.connect(wet!)
  const split=s.unison>1&&s.routing?.filters.some(f=>f.maps?.some(m=>m.unison))
  const shared=split?undefined:connectFmBuses(ctx,mix,s,control,start,stop,elapsed,gate,0,fx)
  const level=Array.from(active).reduce((a,i)=>a+s.operators[i]!.output*s.operators[i]!.level,0)
  const master=s.native?1:.68/Math.max(1,level)/Math.sqrt(s.unison)
  mix.gain.value=control.live(0,mix.gain,master)?0:master*s.volume
  if(fx)fx.gain.value=control.live(0,fx.gain,master)?0:master*s.volume
  for(let u=0;u<s.unison;u++) {
    const side=s.unison===1?0:2*u/(s.unison-1)-1
    const layer=s.native?nativeUnison(s.unison,u,s.detune,s.width,s.unisonLevel??100/128,s.unisonPhase??0):
      {pan:side*s.width,cents:side*s.detune,level:1,phase:0}
    const volumeTilt=s.native&&control.active(13)&&s.unison>1
    const liveWidth=control.active(12)
    if(layer.level===0&&!volumeTilt)continue
    const route=shared??connectFmBuses(ctx,mix,s,control,start,stop,elapsed,gate,side,fx)
    const voices=s.operators.map((o,i)=>{
      if(!active.has(i))return
      const frequency=fmFrequency(o,hz,layer.cents)
      if(frequency>=ctx.sampleRate*.48)return
      const osc=ctx.createOscillator()
      const phase=o.phase/360+layer.phase+(o.fixed?elapsed:played)*frequency+s.phaseRandom*randomPhase(seed,u*6+i)
      if(!setWave(ctx,osc,o,phase%1))return
      osc.frequency.value=frequency
      if(o.fixed)fixed?.add(osc)
      if(motion&&!o.fixed)bend(osc,motion,start)
      if(o.pitchEnv||fmMapped(o.maps?.[3])) {
        const input=ctx.createConstantSource(),range=o.pitchRange??1200
        const base=control.signed(input.offset,0,o.maps?.[3],i,3,range,side)
        if(o.pitchEnv)scheduleFm(input.offset,control.env(o.pitchEnv),start,elapsed,gate,stop,v=>base+(2*v-1)*range)
        else input.offset.value=base
        input.connect(osc.detune)
        input.start(start);input.stop(stop)
      }
      const envelope=ctx.createGain()
      const id=fmStart(i)+1
      const asRing=!!s.ring?.[i]?.some(Boolean)
      const unit=control.active(id)||asRing?1:o.level*(o.inverted?-1:1)
      shape(envelope.gain,{...o,level:unit,volumeEnv:o.volumeEnv&&control.env(o.volumeEnv)},start,elapsed,gate,stop)
      // Each incoming ring connection crossfades between unity and the
      // modulating waveform. Two connections multiply in sequence.
      let carrier:AudioNode=osc
      const ring=new Map<number,GainNode>()
      s.ring?.forEach((row,from)=>{
        const v=row[i]!
        if(!v||!active.has(from))return
        if(from===i&&granularLoaded(ctx)){
          const depth=Math.sign(v)*faderGain(Math.abs(v))
          carrier=carrier.connect(new AudioWorkletNode(ctx,fmRingName,{outputChannelCount:[1],processorOptions:{depth,stop}}))
          return
        }
        const stage=ctx.createGain()
        stage.gain.value=1-faderGain(Math.abs(v))
        carrier=carrier.connect(stage)
        ring.set(from,stage)
      })
      carrier.connect(envelope)
      let amp=control.level(envelope,o.maps?.[1],i,1,o.levelX,o.levelY,side)
      // The ring branch sees the waveform before the signed level knob.
      const modulator=amp
      if(control.active(id)||asRing){
        const live=ctx.createGain()
        amp.connect(live)
        amp=live
        amp.gain.value=control.live(id,amp.gain)?0:o.level*(o.inverted?-1:1)
      }
      let fm:AudioParam|GainNode=osc.frequency
      if(o.modX||o.modY||o.modEnv||fmMapped(o.maps?.[2])) {
        fm=ctx.createGain()
        if(o.modEnv)scheduleFm(fm.gain,control.env(o.modEnv),start,elapsed,gate,stop)
        control.level(fm,o.maps?.[2],i,2,o.modX,o.modY,side).connect(osc.frequency)
      }
      if(o.output>0){
        const pan=ctx.createStereoPanner(),gain=ctx.createGain()
        if(liveWidth)control.live(12,pan.pan,side)
        const base=control.signed(pan.pan,o.pan+(liveWidth?0:layer.pan),o.maps?.[0],i,0,1,side)
        if(o.panEnv)scheduleFm(pan.pan,control.env(o.panEnv),start,elapsed,gate,stop,v=>base+(2*v-1))
        else pan.pan.value=clamp(base,-1,1)
        gain.gain.value=o.output*(volumeTilt?nativeUnison(s.unison,u,0,0,1,0).level:layer.level)
        if(volumeTilt)control.live(13,gain.gain,gain.gain.value*(1-2*Math.abs(side)))
        amp.connect(gain).connect(pan)
        route(pan,i)
      }
      return {osc,amp,frequency,fm,ring,modulator}
    })
    for(const to of active) {
      const dest=voices[to]
      if(!dest)continue
      for(const from of active) {
        const source=voices[from],depth=s.matrix[from]![to]!
        if(!source)continue
        const stage=dest.ring.get(from)
        if(stage){
          const amount=ctx.createGain()
          const value=s.ring![from]![to]!
          amount.gain.value=Math.sign(value)*faderGain(Math.abs(value))
          const back=feedback.has(from*6+to)
          if(back||from>to){
            const delay=ctx.createDelay(.05)
            delay.delayTime.value=(back?128:1)/ctx.sampleRate
            source.modulator.connect(delay).connect(amount)
          }else source.modulator.connect(amount)
          amount.connect(stage.gain)
        }
        if(!depth||!s.depth)continue
        const amount=ctx.createGain()
        // Linear FM. For a sine modulator, frequency deviation is the
        // modulation index times the modulation frequency in hertz.
        const room=Math.max(0,ctx.sampleRate*.48-dest.frequency-source.frequency)
        const index=s.native?8*Math.PI*faderGain(Math.abs(depth)):8*depth**2
        amount.gain.value=Math.sign(depth)*Math.min(room,source.frequency*index*s.depth)
        if(feedback.has(from*6+to)) {
          const delay=ctx.createDelay(.05)
          delay.delayTime.value=128/ctx.sampleRate
          source.amp.connect(delay).connect(amount)
        } else source.amp.connect(amount)
        if('gain' in dest.fm)amount.connect(dest.fm)
        else amount.connect(dest.fm)
      }
    }
    for(const v of voices)if(v) {
      v.osc.start(start)
      v.osc.stop(stop)
      // Break feedback cycles once their source has stopped. Leave acyclic
      // graphs for automatic collection, since explicit disconnection can
      // truncate the final render block on WebKit.
      if(feedback.size)
        v.osc.onended=()=>{v.amp.disconnect();v.modulator.disconnect();v.osc.disconnect()}
      sources.push(v.osc)
    }
  }
  control.until(sources[0])
  return sources
}
