import { additivePart, defaultAdditive, isAdditiveSettings, partialCount } from './additive'
import { clamp, type AdditivePart, type AdditiveSettings } from './model'
import type { Wave } from './waveData'
import { analyzePitch, runAudioJob } from './wavePitch'

const section=(value:(h:number)=>number)=>Array.from({length:partialCount},(_,i)=>value(i+1))
const saw=(h:number)=>1/h
const alternate=section(h=>h%2?.5:0)
const odd=(h:number)=>h%2?saw(h):0
const taper=(center:number,width:number)=>(h:number)=>Math.exp(-((h-center)**2)/(width*width))
const chime=additivePart(h=>[1,.23,.18,.02,.01,.05][h-1]??0,{spacing:1.004,decay:2.8,sustain:.12,release:1.1})
export type HarmonicPreset={name:string;settings:AdditiveSettings}
const patch=(name:string,part:AdditivePart,second?:AdditivePart,volume=.66):HarmonicPreset=>({
  name,settings:{volume,parts:second?[part,second]:[part]},
})
export const harmonicPresets:HarmonicPreset[]=[
  {name:'Crystal harp',settings:defaultAdditive},
  patch('Reed organ',additivePart(h=>[1,.3,.62,.04,.22,.01,.1,.08][h-1]??0,{subs:[.35,.23,.15],attack:.014,sustain:.97,release:.14})),
  patch('Silver bell',chime,additivePart(h=>[.48,.31,.16,.08,.07,.05][h-1]??0,
    {ratio:2.716,spacing:1.293,decay:1.7,sustain:.01,release:.8,pan:.27})),
  patch('Hollow tube',additivePart(odd,{phases:alternate,decay:1.24,sustain:.14,release:.85,filter:'lowpass',cutoff:1600,sweep:2})),
  patch('Music box',additivePart(h=>h<5?1/h**1.4:0,{ratio:2.002,spacing:1.0126,decay:1.38,sustain:.02,release:.65}),
    additivePart(h=>Math.min(1,1.4/h**1.5),{ratio:4.08,spacing:2.458,volume:.18,decay:.26,sustain:0})),
  patch('Warm strings',additivePart(saw,{phases:alternate,attack:.21,release:1.2,unison:5,width:.9,detune:11,phaseRandom:.64,
    filter:'lowpass',cutoff:4500,sweep:-2.8,fall:1.7}),undefined,.5),
  patch('Vocal cloud',additivePart(h=>.4/h+.35*taper(3,1.4)(h)+.21*taper(9,1.9)(h),
    {attack:.33,release:1.4,phaseRandom:.8,unison:4,detune:9,pan:-.12}),
    additivePart(h=>taper(5,1.6)(h),{attack:.51,release:1.34,ratio:.501,phaseRandom:.59,unison:3,detune:7,volume:.23,pan:.17})),
  patch('Glass choir',additivePart(h=>h%3===1?1/h:0,{unison:3,width:.85,phaseRandom:.5,attack:.18,release:1.25}),
    additivePart(h=>taper(3,1.1)(h),{ratio:2,spacing:1.002,filter:'bandpass',cutoff:3400,sweep:-3,fall:3,volume:.33,pan:-.3})),
  patch('Precise bass',additivePart(h=>1/h**1.4,{ratio:.5,subs:[.3,0,0],decay:.47,sustain:.5,release:.08,
    filter:'lowpass',cutoff:490,sweep:3.4,resonance:1.25,fall:.48})),
  patch('Neon brass',additivePart(saw,{phases:alternate,unison:3,width:.7,detune:7,phaseRandom:.24,attack:.036,release:.16,
    filter:'lowpass',cutoff:1780,sweep:2.9,fall:.35,resonance:1.55}),undefined,.48),
  patch('Damped wire',additivePart(h=>1/h**1.16,{phases:alternate,spacing:1.005,decay:1.8,sustain:.04,release:.33,
    filter:'lowpass',cutoff:840,sweep:4,fall:.69}),{...chime,volume:.28,ratio:1.003}),
  patch('Bronze bowl',additivePart(h=>h<6?1/h:0,{spacing:1.689,decay:4.4,sustain:.16,release:1.4,unison:2,detune:3,width:.4}),
    additivePart(h=>h<8?.47/h:0,{ratio:2.431,spacing:1.081,decay:2.1,sustain:.05,release:1.4})),
  patch('Saw',additivePart(saw,{phases:alternate})),
  patch('Square',additivePart(odd)),
  patch('Triangle',additivePart(h=>h%2?1/h**2:0,{phases:section(h=>h%4===3?.5:0)})),
  patch('Sine',additivePart(h=>Number(h===1))),
]
export const harmonicKey='orion.daw.harmonic.v1'
export function customHarmonics(raw:string|null):HarmonicPreset[] {
  if(!raw||raw.length>1536*1024)return []
  try {
    const values:unknown=JSON.parse(raw)
    if(!Array.isArray(values))return []
    return values.slice(0,96).filter(x=>x&&typeof x.name==='string'&&x.name.trim().length&&
      x.name.length<=160&&isAdditiveSettings(x.settings))
  } catch {return []}
}

export function copyPartial(p:AdditivePart) {
  return {...p,image:p.image&&{...p.image},amplitudes:[...p.amplitudes],phases:[...p.phases],subs:[...p.subs]}
}
export function drawPartial(levels:number[],i:number,start:number,j:number,end:number) {
  const next=levels.slice()
  if(i===j)next[j]=clamp(end,0,1)
  else for(let k=Math.min(i,j);k<=Math.max(i,j);k++) {
    next[k]=clamp(start+(end-start)*(k-i)/(j-i),0,1)
  }
  return next
}

// A short Hann window around a steady note lets users transfer the timbre
// into an editable spectrum. Keep phase relative to the first partial.
export function analyzeTimbre(data:Float32Array,rate:number,frequency:number,center:number) {
  if(!Number.isFinite(frequency)||frequency<20||frequency>rate/2)throw new Error('No usable fundamental.')
  const size=Math.min(data.length,Math.round(rate*12/frequency))
  if(size<8)throw new Error('Choose a longer note.')
  const start=clamp(Math.round(center-size/2),0,data.length-size)
  const hann=Float64Array.from({length:size},(_,i)=>data[start+i]!*(1-Math.cos(2*Math.PI*i/size)))
  const phases:number[]=[]
  const amplitudes=section(h=>{
    const omega=2*Math.PI*h*frequency/rate
    let re=0,im=0
    if(omega<Math.PI)for(let i=0;i<size;i++) {
      re+=hann[i]!*Math.sin(i*omega)
      im+=hann[i]!*Math.cos(i*omega)
    }
    phases.push(Math.atan2(im,re)/(2*Math.PI))
    return Math.hypot(re,im)
  })
  const peak=Math.max(...amplitudes)
  if(!Number.isFinite(peak)||peak<size*1e-5)throw new Error('No audible harmonics found.')
  const fundamental=phases[0]!
  for(let i=0;i<partialCount;i++) {
    const level=amplitudes[i]!/peak
    amplitudes[i]=level<.001?0:level
    phases[i]=level<.001?0:((phases[i]!-(i+1)*fundamental)%1+1)%1
  }
  return {amplitudes,phases}
}

export async function fromWave(wave:Wave,signal:AbortSignal) {
  const {rate,left,right}=wave
  const analysis=await runAudioJob(analyzePitch(wave),signal,()=>{})
  let best:{power:number;pitch:number;index:number;data:Float32Array}|undefined
  const hop=analysis.hop
  for(let i=1;i<analysis.line.length-1;i++) {
    const pitch=analysis.line[i]!
    if(!pitch||Math.abs(pitch-analysis.line[i-1]!)>.38||Math.abs(pitch-analysis.line[i+1]!)>.38)continue
    const index=Math.round((i+.5)*hop)
    for(const data of [left,right]) {
      let power=0
      for(let j=Math.max(0,index-hop);j<Math.min(index+hop,data.length);j++)power+=data[j]!**2
      if(!best||power>best.power)best={power,pitch,index,data}
    }
  }
  if(!best)throw new Error('No stable note found. Try a sustained voice or instrument playing one note.')
  const frequency=440*2**((best.pitch-69)/12)
  return {...analyzeTimbre(best.data,rate,frequency,best.index),frequency}
}
