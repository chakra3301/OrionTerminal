import { gain } from './audioNodes'
import type { ClassicNote } from './classicAudio'
import { envelope, harmonic, toxicAttack, toxicDecay, toxicTune } from './classicVoices'
import { gmsNoise } from './gmsTones'
import { clamp } from './model'

type Source=OscillatorNode|AudioBufferSourceNode
export const analogFrequency=(x:number)=>30*620**x
export const keplerTune=(x:number)=>12*(Math.round(2*x)-1)
export const analogTime=(x:number)=>.002+5*x**3
export const keplerAttack=(x:number)=>.002+1.86*x**3
export const keplerRelease=(x:number)=>.006+.043*x*x+2.28*x**4
export const analogRelease=(x:number)=>.002+1.3*x**4
export const analogTune=(k:string,x:number)=>k==='kepler'?keplerTune(x):k==='sawer'?toxicTune(x):Math.round(48*(x-.5))
export const analogLevel=(k:string)=>k==='kepler'?33:k==='poizone'?15:0
export function analogVolume(k:string,x:number){
  if(x===0)return 0
  if(k==='kepler')return (10**(x*1.42)-1)/(10**.71-1)
  return 10**((x-.5)*(k==='poizone'?1.5:2.7))
}
export function playAnalog(note:ClassicNote) {
  const {patch,ctx,start,stop,hz,elapsed}=note
  const v=(i:number)=>patch.values[i]!
  const sources:Source[]=[]
  const low=ctx.createBiquadFilter()
  low.type='lowpass'
  low.frequency.value=ctx.sampleRate*.43
  function tone(freq:number,amount:number,width?:number,phase=0) {
    if(!amount||freq>ctx.sampleRate*.47||freq<1)return
    const src=harmonic(note,freq,256,n=>width!==undefined?
      4*Math.sin(Math.PI*n*width)/(Math.PI*n):2/(Math.PI*n),phase)
    src.connect(gain(ctx,amount)).connect(low)
    sources.push(src)
    return src
  }
  function noise(amount:number){
    if(!amount)return
    const src=ctx.createBufferSource()
    src.buffer=gmsNoise(ctx);src.loop=true
    src.connect(gain(ctx,amount)).connect(low)
    src.start(start,elapsed%src.buffer.duration);src.stop(stop)
    sources.push(src)
  }
  function filter(cutoff:number,resonance:number){
    low.frequency.value=clamp(analogFrequency(cutoff),20,ctx.sampleRate*.46)
    low.Q.value=-3+17*resonance**2
  }
  function output(level:number,a:number,d:number,s:number,r:number){
    low.connect(envelope(note,level,a,d,s,r)).connect(note.out)
  }
  function lfo(param:AudioParam,frequency:number,depth:number){
    if(!depth)return
    const osc=ctx.createOscillator()
    osc.frequency.value=frequency
    osc.connect(gain(ctx,depth)).connect(param)
    osc.start(start);osc.stop(stop)
    sources.push(osc)
  }
  function peak(cut:number,res:number,depth:number,a:number,d:number,s:number){
    filter(cut,res)
    const limit=(n:number)=>clamp(analogFrequency(n),20,ctx.sampleRate*.46)
    const at=(time:number)=>limit(cut+depth*(time<a?time/a:s+(1-s)*Math.exp((a-time)/d)))
    const until=Math.max(0,a-elapsed)
    low.frequency.setValueAtTime(at(elapsed),start)
    if(until>0)low.frequency.exponentialRampToValueAtTime(at(a),start+until)
    low.frequency.setTargetAtTime(limit(cut+depth*s),start+until,d)
  }
  if(patch.kind==='kepler'){
    const f=hz*2**(keplerTune(v(32))/12)
    const width=.5-.47*v(11)
    if(v(14)>=.5)tone(f,.73)
    if(v(13)>=.5)tone(f,.37,width)
    if(v(15)>=.5)tone(f/2,v(16)**2*.21,.5)
    noise(v(17)**2*.42)
    const a=keplerAttack(v(26)),d=analogTime(v(27)),s=v(28),r=keplerRelease(v(29))
    const tracking=v(24)*Math.log2(f/130.81)/8
    peak(v(19)+tracking,v(20),v(22)*(v(21)>=.5?-1:1),a,d,s)
    lfo(low.detune,.22+12*v(5)**2,1400*v(23)**2)
    const high=ctx.createBiquadFilter()
    high.type='highpass'
    high.frequency.value=20*90**v(18)
    high.Q.value=-4
    const env=v(25)>=.5?envelope(note,.25,.002,.01,1,.002):envelope(note,.25,a,d,s,r)
    low.connect(high).connect(env).connect(note.out)
    if(v(30)>.1){
      const delay=ctx.createDelay(.05)
      delay.delayTime.value=.008
      lfo(delay.delayTime,.37+v(30),.001+.002*v(30))
      env.connect(delay).connect(gain(ctx,.23)).connect(note.out)
    }
  }else if(patch.kind==='poizone'){
    const f=hz*2**((analogTune('poizone',v(17))+2*v(16)-1)/12)
    const g=f*2**((analogTune('poizone',v(6))+v(7)*.5)/12)
    tone(f,1-v(8),v(0)>=.5?.05+.45*v(1):undefined)
    tone(g,v(8),v(4)>=.5?.05+.45*v(5):undefined,1)
    noise(v(9)*.48)
    filter(Math.sqrt(v(10)*v(18)),v(19))
    const pulse=(v(0)>=.5?v(1)*(1-v(8)):0)+(v(4)>=.5?v(5)*v(8):0)
    output(.25*(1-.75*v(9))*(1-.74*pulse),analogTime(v(22)),analogTime(v(23)),v(24),analogRelease(v(25)))
  }else{
    const f=hz*2**((analogTune('sawer',v(6))+2*v(7)-1)/12)
    const detune=v(15)**2*.04
    tone(f*(1-detune),.1+.9*v(14))
    tone(f*(1+detune),v(15)*.48,undefined,.8)
    tone(f*2**(2*v(18)-2),1-v(17),.5,.32)
    peak(.04+.93*v(36),v(37),.5*(v(39)-.5),analogTime(v(32)),analogTime(v(33)),v(34))
    const hp=ctx.createBiquadFilter()
    hp.type='highpass'
    hp.frequency.value=analogFrequency(v(31))
    hp.Q.value=-4
    const level=.25*(1-.36*v(15))
    const env=envelope(note,level,toxicAttack(v(2)),toxicDecay(v(3)),v(4),.02+analogRelease(v(5)))
    low.connect(hp).connect(env).connect(note.out)
  }
  return sources
}
