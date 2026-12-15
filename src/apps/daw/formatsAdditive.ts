import { cycleLength, type FmOperator, type FmSettings } from './fm'
import { clamp, type AdditivePart } from './model'
import { faderGain } from './levels'

// Render a single band-limited editable cycle from partial levels and phases.
// The FM editor's real-valued 64-point table has 31 usable harmonics.
export function partialWave(at:(harmonic:number)=>[number,number,number?],count=cycleLength/2-1) {
  const points=Array<number>(cycleLength).fill(0)
  let custom=false
  for(let k=1;k<=count;k++) {
    const [amp,offset,harmonic=k]=at(k)
    if(!Number.isFinite(offset)||!(amp>0&&amp<=32)||harmonic>=cycleLength/2)continue
    if(k>1||offset)custom=true
    for(let j=0;j<cycleLength;j++)points[j]=points[j]!+amp*Math.sin(2*Math.PI*(harmonic*j/cycleLength+offset))
  }
  const peak=Math.max(...points.map(Math.abs))
  const cycle:Pick<FmOperator,'wave'|'points'>=custom&&peak>.00001
    ? {wave:'Draw',points:points.map(x=>x/peak)}:{wave:'Sine'}
  return {cycle,peak}
}

type Filter=FmSettings['filter']
const filters:Filter[]=['lowpass','bandpass','notch','highpass']
const filterType=(n:number)=>n<12?filters[n%4]!:n===12?'bandpass':n===14?'notch':'off'

// Approximate the spectral slope and phase relationships of the built-in
// timbres. The selector at 11 instead carries user-supplied partials.
export function spectrum(timbre:number,h:number):[number,number] {
  const even=h%2===0
  const saw=even?.5:0
  const octave=even?1/(h+1):0
  const double=h%4===0?1/(h+3):0
  switch(timbre) {
    case 1:return [Math.SQRT2/(h+1),saw]
    case 2:return [2/(h+3),saw]
    case 3:return [1/h,even?-.25:0]
    case 4:return [1/h,h%4===0?.5:0]
    case 5:return [1.1/h/(even?h-1:1),even?-.25:0]
    case 6:return [1.1/h/(even?(h-1)**.2:1),even?-.25:0]
    case 7:return [(.568+(.55+(.37+(.13+.132/h)/h)/h)/h)/h,even?.25:0]
    case 8:return [.5/h+octave,saw]
    case 9:return [(1/h+2*octave+4*double)/3,saw]
    case 10:return [(1/h+octave+double)/2,saw]
    default:return [1/h,saw]
  }
}

function additiveTimbre(data:DataView,read:(index:number)=>number) {
  const timbre=read(0)<9?0:read(105)
  const mix=read(24)/1000
  const detune=2**(read(40)/1200)
  const levels:number[]=[],phases:number[]=[]
  const eq=Array.from({length:6},(_,i)=>(3**(1+read(6+i)/1024)-1)/2)
  for(let h=1;h<=64;h++) {
    const [level,phase]=timbre===11
      ? [data.getFloat32(432+4*h,true),data.getFloat32(432+4*(h+524),true)]
      : spectrum(timbre,h)
    // Repeating twelve-harmonic mask and the six octave-relative EQ bands.
    const mask=read(12+(h-1)%12)/1000
    const weight=1-mix*(1-mask)*clamp(h-read(2)/256,0,1)
    const band=Math.min(5,Math.log2(h))
    const n=Math.floor(band)
    const blend=(1-Math.cos(Math.PI*(band-n)))/2
    const gain=eq[n]!*(1-blend)+eq[Math.min(5,n+1)]!*blend
    if(!Number.isFinite(level)||!Number.isFinite(phase))return
    levels.push(clamp(level*weight*gain,0,8))
    phases.push((phase%1+(timbre===11?1:1.5))%1)
  }
  const peak=Math.max(1,...levels)
  return {amplitudes:levels.map(x=>x/peak),phases,spacing:detune,peak}
}

// Harmless uses a flat array of controls. Revision 12 appends a byte.
// An optional spectrum is two blocks of 524 floats, levels then phases.
export function readHarmless(data:DataView) {
  const raw=(n:number)=>data.getInt32(n*4,true)
  if(data.byteLength<428)return
  const v=raw(0)
  if(![4,5,9,10,11,12].includes(v))return
  const size=v<9?428:v===12?437:436
  const custom=v>=9&&raw(108)===524
  if(data.byteLength!==size+(custom?4192:0))return
  if(v>=9&&(![0,524].includes(raw(108))||raw(105)<0||raw(105)>(custom?11:10)))return
  const valid=(i:number,min=0,max=1000)=>raw(i)>=min&&raw(i)<=max
  if(!valid(1,-1000)||!valid(2,0,1024)||!valid(37,0,2000)||!valid(39,-2400,2400)||!valid(40,-2400,2400)
    ||!valid(55,0,8192)||!valid(66,1,9)||!valid(67,0,128)||!valid(68,0,256)||!valid(101,0,16))return
  for(let i=3;i<6;i++)if(!valid(i,0,2048))return
  for(let i=6;i<12;i++)if(!valid(i,-1024,1024))return
  for(let i=12;i<=24;i++)if(!valid(i))return
  for(const i of [27,28,29,32,50,60])if(!valid(i))return
  // Fit a linear attack and exponential decay to isolated notes. The source
  // release is exponential, represented here by an equal-area linear tail.
  const x=raw(27)/1000
  const env={
    attack:clamp(.04*130**x*Math.min(1,x*3),.001,8),
    decay:clamp(5*(.025*1050**(raw(28)/1000)-.014),.001,12),
    sustain:raw(28)===1000?1:0,release:.01*106**(raw(29)/1000)+.005,
  }
  const wave=additiveTimbre(data,raw)
  if(!wave)return
  const {amplitudes,phases,spacing,peak}=wave
  const cutoff=clamp(20*1500**(raw(55)/8192),20,20000)
  const pluck=raw(32)/1000
  const filter=filterType(raw(101))
  const part:AdditivePart={
    ...env,amplitudes,phases,ratio:1,spacing,pan:0,volume:Math.min(2,peak),
    subs:[3,4,5].map(n=>raw(n)/1024),below:false,
    phaseRandom:Math.abs(raw(1))/1000,
    unison:raw(66),width:raw(67)/128,detune:43.85*faderGain(raw(68)/256),
    filter:pluck<1?'lowpass':cutoff===20000&&filter==='lowpass'?'off':filter,
    cutoff:pluck<1?Math.min(cutoff,400):cutoff,resonance:.7+4*(raw(60)/1000)**2,
    sweep:pluck<1?clamp(Math.log2(cutoff/400),0,6):clamp(raw(53)*.006,-6,6),
    fall:pluck<1?.04*120**pluck:.05*100**(raw(50)/1000),
  }
  // A few percussion patches mute every EQ band and use filter resonance
  // alone as the oscillator. Keep intentional silence in all other cases.
  const resonant=raw(60)>0&&raw(63)>0&&[6,7,8,9,10,11].every(i=>raw(i)===-1024)&&!part.subs.some(Boolean)
  if(resonant) {
    amplitudes[0]=raw(60)/1000
    part.ratio=clamp(cutoff/261.6256,.1,8)
    part.filter='off'
  }
  return {additive:{parts:[part],volume:raw(37)/1000},release:env.release,shift:raw(39)/100,resonant}
}
