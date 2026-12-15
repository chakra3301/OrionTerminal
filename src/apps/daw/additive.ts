import { clamp, type AdditivePart, type AdditiveSettings } from './model'
import { playImage, type ImageBinding } from './spectralWorklet'
import { validHarmonicOrigin } from './harmonicParams'
import { validImage } from './spectralImage'
import { bend, type Motion } from './expression'

export type { AdditivePart, AdditiveSettings } from './model'
export const partialCount=64
export const additiveFilters=['off','lowpass','bandpass','highpass','notch'] as const
const tau=Math.PI*2
const partials=(fn:(h:number)=>number)=>Array.from({length:partialCount},(_,i)=>fn(i+1))

export function additivePart(level:(h:number)=>number=()=>0,settings:Partial<AdditivePart>={}):AdditivePart {
  return {ratio:1,spacing:1,amplitudes:partials(level),phases:partials(()=>0),pan:0,volume:1,
    attack:.004,decay:.35,sustain:.78,release:.31,unison:1,width:.68,detune:8,phaseRandom:0,
    filter:'off',cutoff:4300,resonance:.71,sweep:0,fall:.38,subs:[0,0,0],below:false,...settings}
}

export const defaultAdditive:AdditiveSettings={
  volume:.81,parts:[
    additivePart(h=>h%2?1/h**1.5:0,{unison:3,phaseRandom:.1,decay:.68,sustain:.39,release:.4}),
    additivePart(h=>h<9?.6/h:0,{ratio:2.001,spacing:1.003,volume:.39,attack:.008,decay:.25,sustain:.04,release:.18}),
  ],
}
export function cloneAdditive(s:AdditiveSettings):AdditiveSettings {
  return {...s,parts:s.parts.map(p=>({...p,image:p.image&&{...p.image},amplitudes:p.amplitudes.slice(),phases:p.phases.slice(),subs:p.subs.slice()}))}
}
export function isAdditiveSettings(v:unknown):v is AdditiveSettings {
  const s=v as AdditiveSettings
  const range=(value:number,min=0,max=1)=>Number.isFinite(value)&&value>=min&&value<=max
  const levels=(values:number[],n=partialCount,max=1)=>Array.isArray(values)&&values.length===n&&
    Array.from(values).every(x=>range(x,0,max))
  return !!s&&(s.origin===undefined||validHarmonicOrigin(s.origin))&&range(s.volume,0,2)&&Array.isArray(s.parts)&&s.parts.length>=1&&s.parts.length<=2&&
    Array.from(s.parts).every(p=>!!p&&(p.image===undefined||validImage(p.image))&&levels(p.amplitudes)&&levels(p.phases)&&levels(p.subs,3,2)&&
      typeof p.below==='boolean'&&range(p.ratio,.1,8)&&range(p.spacing,.1,8)&&range(p.volume,0,2)&&
      range(p.pan,-1,1)&&range(p.attack,0,8)&&range(p.decay,.001,12)&&range(p.sustain)&&range(p.release,.001,8)&&
      Number.isInteger(p.unison)&&range(p.unison,1,9)&&range(p.detune,0,50)&&range(p.width)&&range(p.phaseRandom)&&
      additiveFilters.includes(p.filter)&&range(p.cutoff,20,20000)&&range(p.resonance,.35,15)&&range(p.sweep,-6,6)&&
      range(p.fall,.005,8))
}

// Harmonic spacing is measured from the fundamental, not from zero. A second
// bank handles inharmonic spectra as upper sidebands of a complex oscillator.
// This needs five sources for up to 64 partials, even during glissando.
export function partialRatio(p:AdditivePart,i:number) {
  return i<0? (p.below?2**i:-i-.5) : 1+i*p.spacing
}
export function partialLevel(p:AdditivePart,t:number) {
  if(t<p.attack)return t/p.attack
  return p.sustain+(1-p.sustain)*Math.exp(-5*(t-p.attack)/p.decay)
}
function phaseStream(seed:string) {
  let h=0x811c9dc5
  for(let i=0;i<seed.length;i++)h=Math.imul(h^seed.charCodeAt(i),0x1000193)
  return ()=> {
    h=(Math.imul(h,1664525)+1013904223)>>>0
    return h/4294967296-.5
  }
}
export interface Overtone {ratio:number;level:number;phase:number}
export function spectrum(p:AdditivePart,hz:number,maxHz:number,played:number,random:()=>number) {
  const tones:Overtone[]=[]
  let power=0
  for(let i=-3;i<partialCount;i++) {
    const level=i<0?p.subs[-i-1]!/(p.below?1:Math.max(1,-i-.5)):p.amplitudes[i]!
    if(level===0)continue
    const ratio=partialRatio(p,i)
    const offset=(i<0?0:p.phases[i]!)+random()*p.phaseRandom
    if(hz*ratio>=maxHz)continue
    const phase=tau*((offset+ratio*hz*played)%1)
    tones.push({ratio,level,phase})
    power+=level*level
  }
  // Preserve the level of existing partials until the user draws a dense
  // spectrum of strong harmonics. A full saw + all three subs is below 4.
  const normal=2/Math.sqrt(Math.max(4,power))
  for(const t of tones)t.level*=normal
  return tones
}
function envelope(ctx:BaseAudioContext,output:AudioNode,p:AdditivePart,scale:number,
  start:number,end:number,elapsed:number,hold:number) {
  const amp=ctx.createGain()
  const release=start+Math.min(end-start,Math.max(0,hold))
  amp.gain.setValueAtTime(scale*partialLevel(p,elapsed),start)
  const attack=start+Math.max(0,p.attack-elapsed)
  if(attack>start)amp.gain.linearRampToValueAtTime(scale*partialLevel(p,Math.min(hold,p.attack-elapsed)+elapsed),Math.min(release,attack))
  if(attack<release)amp.gain.setTargetAtTime(scale*p.sustain,attack,p.decay/5)
  if(release<end) {
    amp.gain.setValueAtTime(scale*partialLevel(p,elapsed+hold),release)
    amp.gain.setTargetAtTime(0,release,p.release/5)
  }
  amp.connect(output)
  if(p.filter==='off')return amp
  const filter=ctx.createBiquadFilter()
  filter.type=p.filter
  filter.Q.value=(p.filter==='lowpass'||p.filter==='highpass')?20*Math.log10(p.resonance):p.resonance
  const cutoff=clamp(p.cutoff,20,ctx.sampleRate*.48)
  const from=clamp(p.cutoff*2**p.sweep,20,ctx.sampleRate*.48)
  filter.frequency.setValueAtTime(cutoff+(from-cutoff)*Math.exp(-5*elapsed/p.fall),start)
  if(from!==cutoff)filter.frequency.setTargetAtTime(cutoff,start,p.fall/5)
  filter.connect(amp)
  return filter
}
export function playAdditive(ctx:BaseAudioContext,amp:AudioNode,s:AdditiveSettings,hz:number,start:number,
  stop:number,elapsed:number,seed:string,hold:number,motion?:Motion[],played=elapsed,bind?:ImageBinding) {
  const nodes:AudioScheduledSourceNode[]=[]
  if(!s.volume)return nodes
  const random=phaseStream(seed)
  // A bank's highest partial must stay below Nyquist during upward bends.
  let peakRatio=1
  for(const m of motion??[])peakRatio=Math.max(peakRatio,2**(m.cents/1200))
  const limit=ctx.sampleRate*.49/peakRatio
  for(const [index,p] of s.parts.entries()) {
    if(!p.volume||(!p.image?.pixels&&!p.amplitudes.some(Boolean)&&!p.subs.some(Boolean)))continue
    const end=Math.min(start+hold+p.release,stop)
    const output=envelope(ctx,amp,p,.76352*s.volume*p.volume/Math.sqrt(p.unison),start,end,elapsed,hold)
    for(let k=0;k<p.unison;k++) {
      const side=p.unison===1?0:k*2/(p.unison-1)-1
      const base=hz*p.ratio*2**(p.detune*side/1200)
      const tones=p.image?.pixels?undefined:spectrum(p,base,limit,played,random)
      if(!tones?.length&&!p.image?.pixels)continue
      const pan=ctx.createStereoPanner()
      pan.pan.value=clamp(p.pan+p.width*side,-1,1)
      pan.connect(output)
      if(!tones){
        const source=playImage(ctx,pan,p.image!,{hz:base,spacing:p.spacing,elapsed,played,random:random()*p.phaseRandom,
          levels:p.amplitudes,phases:p.phases},start,end,motion,index,bind)
        if(source)nodes.push(source)
        continue
      }
      const wave=(freq:number,real:Float32Array<ArrayBuffer>,imag:Float32Array<ArrayBuffer>,dest:AudioNode|AudioParam)=>{
        const source=ctx.createOscillator()
        source.setPeriodicWave(ctx.createPeriodicWave(real,imag,{disableNormalization:true}))
        source.frequency.value=freq
        if(motion)bend(source,motion,start)
        if('setValueAtTime' in dest)source.connect(dest)
        else source.connect(dest)
        source.start(start)
        source.stop(end)
        nodes.push(source)
      }
      // Treat subs and integer multiples as a regular bank. A subharmonic
      // extends its period by at most eight cycles of the fundamental.
      const divisor=p.subs.some(Boolean)?(p.below?8:2):1
      const integral:Overtone[]=[],fractional:Overtone[]=[]
      for(const t of tones) {
        if(Number.isInteger(t.ratio*divisor)&&t.ratio*divisor<4096)integral.push(t)
        else fractional.push(t)
      }
      if(integral.length) {
        const length=Math.max(...integral.map(t=>t.ratio))*divisor+1
        const re=new Float32Array(length),im=new Float32Array(length)
        for(const t of integral) {
          const n=t.ratio*divisor
          re[n]=re[n]!+Math.sin(t.phase)*t.level
          im[n]=im[n]!+Math.cos(t.phase)*t.level
        }
        wave(base/divisor,re,im,pan)
      }
      if(fractional.length) {
        // sin(carrier + partial + phase) from the two quadrature products.
        // The phase in 'tones' already includes the elapsed carrier cycles.
        const re=new Float32Array(partialCount),im=new Float32Array(partialCount)
        for(const t of fractional) {
          const i=Math.round((t.ratio-1)/p.spacing)
          re[i]=Math.sin(t.phase)*t.level
          im[i]=Math.cos(t.phase)*t.level
        }
        for(const sine of [false,true]) {
          const product=ctx.createGain()
          product.gain.value=0
          product.connect(pan)
          wave(base,Float32Array.of(0,+!sine),Float32Array.of(0,+sine),product.gain)
          wave(base*p.spacing,sine?im:re,sine?re.map(n=>-n):im,product)
        }
      }
    }
  }
  return nodes
}
