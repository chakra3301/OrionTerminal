import { gain } from './audioNodes'
import type { ClassicNote } from './classicAudio'
import { bend } from './expression'
import { clamp } from './model'

const tau=Math.PI*2
const hzLimit=(ctx:BaseAudioContext,hz:number)=>clamp(hz,1,ctx.sampleRate*.46)

export function envelope(note:ClassicNote,level:number,a:number,d:number,s:number,r:number){
  const {ctx,start,duration,elapsed}=note
  const env=gain(ctx,0)
  const mix=(time:number)=>level*(time<a?time/a:s+(1-s)*Math.exp((a-time)/d))
  const peak=Math.max(0,a-elapsed)
  env.gain.setValueAtTime(mix(elapsed),start)
  if(peak>0)env.gain.linearRampToValueAtTime(mix(Math.min(a,duration+elapsed)),start+Math.min(peak,duration))
  if(duration>peak)env.gain.setTargetAtTime(level*s,start+peak,d)
  env.gain.setValueAtTime(mix(duration+elapsed),start+duration)
  env.gain.setTargetAtTime(0,start+duration,r)
  return env
}
export function harmonic(note:ClassicNote,hz:number,n:number,coeff:(i:number)=>number,phase=0,offsetPhase=0) {
  const {ctx,start,stop,motion,played}=note
  const source=ctx.createOscillator()
  source.frequency.value=hzLimit(ctx,hz)
  const count=Math.max(1,Math.min(n,Math.floor(.47*ctx.sampleRate/hz)))
  const re=new Float32Array(count+1),im=new Float32Array(count+1)
  const offset=tau*hz*played+phase
  for(let i=1;i<=count;i++){
    const a=coeff(i)
    re[i]=a*Math.sin(offset*i+offsetPhase)
    im[i]=a*Math.cos(offset*i+offsetPhase)
  }
  source.setPeriodicWave(ctx.createPeriodicWave(re,im,{disableNormalization:true}))
  if(motion)bend(source,motion,start)
  source.start(start);source.stop(stop)
  return source
}

export function stringPitch(v:number){return Math.round(72*(v-.5))}
export function playStrings(note:ClassicNote){
  const {ctx,out,hz,patch,start,elapsed}=note
  const v=(n:number)=>patch.values[n]!
  const pitch=hz*2**((stringPitch(v(113))+2*v(1)-1)/12)
  const sources:OscillatorNode[]=[]
  const cutoff=clamp((v(29)/.66)**2,.02,1.8)
  const mix=envelope(note,.5*cutoff,.001+.54*v(36)**3,.01+1.4*v(37)**3,v(38),.003+.13*v(43)**3)
  mix.connect(out)
  for(let i=0;i<2;i++){
    const slot=6+5*i
    const f=i?pitch*2**((Math.round(v(111)*6)-3)/2+.002*v(19)):pitch
    const position=.08+.4*v(16)
    const phase=v(slot+1)>.5?-1:1
    const pickup=.15+.68*v(20)
    const tint=v(slot+2)
    const osc=harmonic(note,f,96,j=>{
      const pluck=Math.sin(j*position*Math.PI)/Math.max(.25,Math.sin(position*Math.PI))
      const comb=1+.55*v(19)*Math.cos(tau*j*pickup)
      return pluck*comb*phase**j/j**(1.04+.65*tint)
    })
    const balance=i?v(17):1-v(17)
    const decay=.016+2.8*v(slot)**3/(1+.55*v(slot+3))
    const level=gain(ctx,balance*Math.exp(-elapsed/decay))
    level.gain.setTargetAtTime(0,start,decay)
    const tone=ctx.createBiquadFilter()
    tone.type='lowpass'
    tone.Q.value=-2+v(8)*8
    const end=hzLimit(ctx,f*(1.4+v(5)*6))
    const high=hzLimit(ctx,f*(1.4+80*v(4)*cutoff))
    tone.frequency.value=end+(high-end)*Math.exp(-elapsed/decay)
    tone.frequency.setTargetAtTime(end,start,.02+decay*.44)
    const pan=ctx.createStereoPanner()
    pan.pan.value=(i?1:-1)*(2*v(18)-1)
    osc.connect(level).connect(tone).connect(pan).connect(mix)
    sources.push(osc)
  }
  return sources
}

// Coarse knobs truncate toward zero. For example .625 is +24 semitones
// while .750 is +49. The independent offset is in Hz, even on low keys.
export const toxicCoarse=(v:number)=>Math.trunc((v-.5)*198)
export const toxicTune=(v:number)=>Math.trunc((v-.5)*48)
export const toxicOffset=(v:number)=>4000*(2*v-1)**5
export const toxicCutoff=(v:number)=>22+19978*v*v
export const toxicAttack=(v:number)=>.0005+48*v**4
export const toxicDecay=(v:number)=>.002+5.4*v**4
export const toxicRelease=(v:number)=>.0027+1.6*v**4
function wave(index:number,n:number) {
  if(index===0||index===1)return n===1?1:0
  if(index===2)return n<=2?.5:0
  if(index===3)return n<=2||n===4?.4:0
  if(index===4)return n<=2||n===4?.5/n:0
  if(index===5)return n===1?.8:n===2?.26:0
  if(index===6)return n%2?(n%4===1?1:-1)*.81/(n*n):0
  if(index===7)return n%2?0:2.04/(n*n)
  if(index===8)return n%2?.95/n:0
  if(index===10)return .51*Math.sin(Math.PI*n/4)/n
  if(index===12)return .51/n
  if(index===15)return n===1?.41:n===2?.24:n===3?.08:0
  if(index>=28)return n===8?.6:.4*Math.sin((.1+.005*(index-28))*Math.PI*n)*Math.exp(-n*.09)
  if(index===21)return .2*Math.exp(-.003*n*n)
  return .84*Math.cos(index*n*.32)/n
}
export function playToxic(note:ClassicNote){
  const {ctx,out,patch,hz}=note
  const v=(i:number)=>patch.values[i]!
  const sources:OscillatorNode[]=[]
  const main=envelope(note,1+4.3*v(1),toxicAttack(v(3)),toxicDecay(v(4)),v(5),toxicRelease(v(6)))
  const mode=Math.round(3*v(300))
  let last:AudioNode=main
  if(mode){
    for(let j=0;j<(mode===1?2:1);j++){
      const filter=ctx.createBiquadFilter()
      filter.type=(['lowpass','bandpass','highpass'] as const)[mode-1]!
      filter.frequency.value=hzLimit(ctx,toxicCutoff(v(22)))
      filter.Q.value=mode===2?.52+3*v(21):-5+7*v(21)
      last=last.connect(filter)
    }
  }
  last.connect(out)
  const pitch=hz*2**((toxicTune(v(2))+toxicTune(v(11)))/12)
  const operators=new Map<number,{osc:OscillatorNode;env:GainNode;freq:number}>()
  for(let i=0;i<6;i++) {
    if(v(25+i)<.5)continue
    const freq=hzLimit(ctx,Math.abs(pitch*2**((toxicCoarse(v(i+31))+2*v(i+37)-1)/12)+toxicOffset(v(i+43))))
    const type=Math.round(v(i+306)*32)
    const partials=patch.spectra?.[i]
    const custom=type===0&&partials?.some(n=>n>1e-6)
    const normal=custom?1/Math.max(1,Math.hypot(...partials!)):1
    const osc=harmonic(note,freq,custom?256:96,n=>custom?partials![n-1]!*normal:wave(type,n))
    const env=envelope(note,.64+.36*v(61+i),toxicAttack(v(i+73)),toxicDecay(v(i+79)),v(i+85),toxicRelease(v(i+91)))
    osc.connect(env)
    operators.set(i,{osc,env,freq})
    const level=gain(ctx,.215*v(103+i)**2)
    const pan=ctx.createStereoPanner()
    pan.pan.value=2*v(97+i)-1
    env.connect(level).connect(pan).connect(main)
    sources.push(osc)
  }
  // Keep the Web Audio dependency graph acyclic. Delayed feedback and
  // self-modulation are preserved for exchange but omitted in playback.
  const edges=new Map<number,number[]>()
  function reaches(from:number,to:number):boolean {
    if(from===to)return true
    return edges.get(from)?.some(k=>reaches(k,to))??false
  }
  for(const [i,op] of operators)for(const [j,mod] of operators) {
    const depth=v(i*6+j+109)
    if(!depth||reaches(i,j))continue
    const scale=gain(ctx,Math.min(ctx.sampleRate*.34,mod.freq*depth**2*10))
    mod.env.connect(scale).connect(op.osc.frequency)
    edges.set(j,[...edges.get(j)??[],i])
  }
  return sources
}
