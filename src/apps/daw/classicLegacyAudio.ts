import type { ClassicNote } from './classicAudio'
import type { ClassicPatch } from './classicSynth'
import type { LegacyVoice } from './classicLegacy'
import { gain } from './audioNodes'
import { envelope, harmonic } from './classicVoices'
import { gmsNoise } from './gmsTones'
import { bend } from './expression'
import { playImage } from './classicImageAudio'
import { clamp } from './model'

type Source=OscillatorNode|AudioBufferSourceNode
export const legacyLevel=(k:LegacyVoice)=>k==='keplerexo'?72:k==='simsynth'?39:-1
// Relative A4 amplitudes at quarter turns, normalized at the midpoint.
const exoLevels=[0,.331,1,2.488,5.294]
export function legacyVolume(k:LegacyVoice,x:number) {
  if(k!=='keplerexo')return k==='simsynth'?x:1
  const index=Math.min(3,Math.floor(4*x)),t=4*x-index
  const a=exoLevels[index]!,b=exoLevels[index+1]!
  const lhs=(b-(exoLevels[index-1]??-.15))*.5
  const rhs=((exoLevels[index+2]??9.9)-a)*.5
  return a+t*(lhs+t*(3*(b-a)-2*lhs-rhs+t*(2*(a-b)+lhs+rhs)))
}
export const exoOctave=(x:number)=>x<1/3?-12:x>2/3?12:0
export const exoPitch=(x:number)=>Math.round(96*(x-.5))
export const simPitch=(x:number)=>Math.round(24*(x-.5))
export const pluckPeriod=(hz:number)=>clamp(Math.round(44100/hz),2,8192)
export const pluckTime=(n:number)=>.036+1.99*n
export const legacyAttack=(kind:string,x:number)=>kind==='keplerexo'?.002+1.96*x**4:.002+5*x**4
export const legacyRelease=(kind:string,x:number)=>kind==='keplerexo'?.004+2.58*x**3.1:.003+.83*x*x
export function legacyTail(p:ClassicPatch){
  if(p.kind==='beepmap')return .01
  return p.kind==='plucked'?p.values[3]!>=.5?.008:pluckTime(p.values[0]!):
    5*legacyRelease(p.kind,p.values[p.kind==='keplerexo'?64:38]!)
}

// Fixed-rate digital string. An adjacent-sample average in the loop adds a
// half sample of effective delay, as heard at the top end of the keyboard.
// Cache the finite excitation per pitch so a repeated note shares a buffer
// even when it has a different duration, amplitude or playback offset.
const strings=new WeakMap<BaseAudioContext,{buffers:Map<string,AudioBuffer>;size:number}>()
function stringBuffer({ctx,hz,patch}:ClassicNote){
  const [decay,color,normalize,,widen]=patch.values as [number,number,number,number,number]
  const period=pluckPeriod(hz),time=pluckTime(decay)
  const key=[period,decay,color,normalize>=.5,widen>=.5].join(',')
  let cache=strings.get(ctx)
  if(!cache)strings.set(ctx,cache={buffers:new Map(),size:0})
  const hit=cache.buffers.get(key)
  if(hit)return hit
  const length=Math.ceil(time*44100)
  const buffer=ctx.createBuffer(widen>=.5?2:1,length,44100)
  const attenuation=Math.exp(-Math.log(1000)*(period+.5)/(44100*time))
  for(let c=0;c<buffer.numberOfChannels;c++){
    const wave=buffer.getChannelData(c)
    let seed=0x2f41c^period^(c*0x103b7)
    const n=Math.min(length,period+1)
    let mean=0,peak=0
    for(let i=0;i<n;i++){
      seed^=seed<<13;seed^=seed>>>17;seed^=seed<<5
      const noise=(seed>>>0)/2147483648-1
      const value=(i<period/2?.48:-.48)*(1-color)+noise*color
      wave[i]=value
      mean+=value/n
    }
    for(let i=0;i<n;i++){
      wave[i]=wave[i]!-mean
      peak=Math.max(peak,Math.abs(wave[i]!))
    }
    const level=normalize>=.5?.53/Math.max(peak,.01):.53
    for(let i=0;i<n;i++)wave[i]=wave[i]!*level
    for(let i=n;i<length;i++)wave[i]=(wave[i-period]!+wave[i-period-1]!)*.5*attenuation
    const fade=Math.min(length,50)
    for(let i=1;i<=fade;i++)wave[length-i]=wave[length-i]!*i/fade
  }
  cache.buffers.set(key,buffer)
  cache.size+=buffer.numberOfChannels*length*4
  while(cache.size>32*1024*1024){
    const [old,removed]=cache.buffers.entries().next().value!
    cache.buffers.delete(old)
    cache.size-=removed.numberOfChannels*removed.length*4
  }
  return buffer
}
function string(note:ClassicNote):Source[]{
  const {ctx,start,stop,out,elapsed,patch,duration,motion}=note
  if(elapsed>=pluckTime(patch.values[0]!)||start>=stop)return []
  const voice=ctx.createBufferSource()
  voice.buffer=stringBuffer(note)
  if(motion)bend(voice,motion,start)
  if(patch.values[3]!>=.5){
    const env=gain(ctx,1)
    const gate=Math.min(stop,start+duration)
    env.gain.setValueAtTime(1,gate)
    env.gain.linearRampToValueAtTime(0,Math.min(stop,gate+.008))
    voice.connect(env).connect(out)
  }else voice.connect(out)
  voice.start(start,elapsed)
  voice.stop(stop)
  return [voice]
}
export function playLegacy(note:ClassicNote):AudioScheduledSourceNode[]{
  const {ctx,patch,start,stop,hz,out,elapsed}=note
  if(patch.kind==='beepmap')return playImage(note)
  if(patch.kind==='plucked')return string(note)
  const v=(i:number)=>patch.values[i]!
  const sources:Source[]=[]
  const filter=ctx.createBiquadFilter()
  filter.type='lowpass'
  function noise(level:number){
    if(level<=0)return
    const src=ctx.createBufferSource()
    src.buffer=gmsNoise(ctx)
    src.loop=true
    src.connect(gain(ctx,level)).connect(filter)
    src.start(start,elapsed%src.buffer.duration);src.stop(stop)
    sources.push(src)
  }
  function oscillator(f:number,level:number,shape:number,pw:number,lfo=0){
    if(level<=0||f<1||f>ctx.sampleRate*.47)return
    if(shape===4){noise(level);return}
    // Band-limited triangle, saw, pulse and variable-harmonic sine.
    const osc=harmonic(note,f,192,n=>shape===0?(n%2?8*Math.sin(n*Math.PI/2)/(n*Math.PI)**2:0):
      shape===1?2/(Math.PI*(exo?n:n**1.32)):shape===2?4*Math.sin(Math.PI*n*pw)/(Math.PI*n):
      shape===3?(n===2?1:0):n===1?1:0,shape===2?-Math.PI*pw:0,shape===2?Math.PI/2:0)
    osc.connect(gain(ctx,level)).connect(filter)
    if(lfo){
      const mod=ctx.createOscillator()
      mod.frequency.value=4.5
      mod.connect(gain(ctx,40*lfo)).connect(osc.detune)
      mod.start(start);mod.stop(stop)
      sources.push(mod)
    }
    sources.push(osc)
    return osc
  }
  const exo=patch.kind==='keplerexo'
  const at=exo?61:35
  const attack=legacyAttack(patch.kind,v(at)),decay=.00015+1.52*v(at+1)**3
  const sustain=exo?v(63):v(37)**4
  const release=legacyRelease(patch.kind,v(at+3))
  const instant=!exo&&v(36)<.002
  const env=envelope(note,exo?Math.SQRT2:instant?sustain:1,attack,decay,instant?1:sustain,release)
  if(exo){
    const f=hz*2**(exoOctave(v(83))/12)
    const osc=(base:number,g:number,pulse:number,saw:number,sub:number,width:number,lfo:number)=>{
      if(v(pulse)>=.5)oscillator(base,.209*g,2,.46-.43*width,lfo)
      if(v(saw)>=.5)oscillator(base,.209*g,1,.5,lfo)
      if(v(sub)>=.5)oscillator(base/2,.231*g*v(sub+1)**2,2,.5,lfo)
    }
    osc(f,v(32),7,8,9,v(5),v(0))
    if(v(12)>=.5)osc(f*2**((exoPitch(v(13))+2*v(14)-1)/12),v(33),26,15,16,v(5),v(20))
    noise(.14*v(34)**2)
    const cut=(n:number)=>clamp(3.25*6000**n,20,ctx.sampleRate*.45)
    filter.frequency.setValueAtTime(cut(v(37)),start)
    if(v(41)>0){
      const end=cut(v(37)+v(41)*sustain)
      filter.frequency.exponentialRampToValueAtTime(cut(v(37)+v(41)),start+Math.max(.001,attack-elapsed))
      filter.frequency.setTargetAtTime(end,start+Math.max(.001,attack-elapsed),decay)
    }
    filter.Q.value=-3+15*v(38)**2
    filter.connect(env)
    const pan=ctx.createStereoPanner()
    pan.pan.value=2*v(74)-1
    env.connect(pan).connect(out)
  }else{
    for(let i=0;i<3;i++){
      const group=59+4*i,slot=7*i
      if(v(group)<.5)continue
      const semitone=simPitch(v(slot+1))+2*v(slot+2)-1+8*(v(slot+5)-.5)
      const f=hz*2**(semitone/12)
      const shape=Math.round(v(slot+6)*(i===2?5:4)),pw=clamp(v(slot),.02,.98)
      const amp=Math.min(1,v(slot+3)*(i===2?3:1))**2*(shape===4?.62:shape===1?.70:shape===2?.35:.51)
      oscillator(f,amp,shape,pw)
      if(v(group+1)>=.5)oscillator(f*2,amp,shape,pw)
      if(v(group+2)>=.5)oscillator(f*4,amp,shape,pw)
      if(v(group+3)>=.5)oscillator(f*1.0118,amp,shape,pw)
    }
    filter.frequency.value=v(73)>=.5?clamp(25*800**v(26),20,ctx.sampleRate*.45):ctx.sampleRate*.45
    filter.Q.value=-4+16*v(27)**2
    filter.connect(env).connect(out)
    if(v(77)>=.5){
      const delay=ctx.createDelay(.05)
      delay.delayTime.value=.019
      const mod=ctx.createOscillator()
      mod.frequency.value=.53
      mod.connect(gain(ctx,.002)).connect(delay.delayTime)
      mod.start(start);mod.stop(stop);sources.push(mod)
      const pan=ctx.createStereoPanner()
      pan.pan.value=.82
      env.connect(delay).connect(gain(ctx,.38)).connect(pan).connect(out)
    }
  }
  return sources
}
