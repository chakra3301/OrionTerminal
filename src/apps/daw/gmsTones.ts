import { gmsWaves } from './gms'

// Analytical Orion oscillators. Shape names identify native slots only.
// The custom spectra are independently generated and use no sample files.
const tau=2*Math.PI
const saw=(x:number)=>2*(x-Math.floor(x)) - 1
const sine=(x:number)=>Math.sin(tau*x)
export function gmsWave(name:string,t:number) {
  const x=t-Math.floor(t)
  switch(name){
    case 'Sine':return sine(x)
    case 'Square':return x<.5?1:-1
    case 'Square Retro':return x<.46?1:-.85
    case 'Square Smooth':return Math.tanh(2.6*sine(x))
    case 'Triangle':return 1-4*Math.abs(.5-x)
    case 'Smooth Sub':return .83*sine(x)+.17*sine(2*x)
    case 'Saw':return saw(x)
    case 'Saw Mean':return Math.tanh(2.3*saw(x))
    case 'Saw Retro':return .84*saw(x)+.16*saw(2*x)
    case 'Rhodes':return .74*sine(x)+.17*sine(2*x)+.09*sine(7*x)
    case 'String':return .51*saw(x)+.33*saw(2*x)+.16*sine(3*x)
    case 'Keys':return .66*sine(x)+.2*sine(2*x)+.08*sine(3*x)+.06*sine(6*x)
    case 'Silk':return .6*sine(x)+.4*sine(x+.14*sine(3*x))
    case 'Vocal':return .54*sine(x)+.15*sine(3*x)+.18*sine(5*x)+.13*sine(7*x)
    case 'Double Spike':return .55*saw(x)+.45*saw(x+.19)
    case 'Digital':return Math.round(8*sine(x+.19*sine(5*x)))/8
    default:{
      const i=gmsWaves.indexOf(name)
      const mod=(i%5)+1
      const amount=.14+.06*(i%3)
      return Math.tanh((1+i%4)*(.6*sine(x+amount*sine(mod*x))+.4*saw(x)))
    }
  }
}

type Coefficients={re:Float32Array;im:Float32Array}
const coefficients=new Map<string,Coefficients>()
const waves=new WeakMap<BaseAudioContext,Map<string,PeriodicWave>>()

// Use browser band-limited PeriodicWave tables for anti-aliasing. Cache
// the real Fourier basis once and rotate it for individual unison phases.
function basis(name:string,sync:number) {
  const key=name+'|'+sync
  const ready=coefficients.get(key)
  if(ready)return ready
  const size=512
  const samples=Float64Array.from({length:size},(_,i)=>gmsWave(name,i/size*(1+3*sync)))
  const re=new Float32Array(size/2),im=new Float32Array(size/2)
  for(let k=1;k<re.length;k++){
    const theta=tau*k/size,c=Math.cos(theta),s=Math.sin(theta)
    let x=1,y=0,a=0,b=0
    for(let i=0;i<size;i++){
      a+=x*samples[i]!
      b+=y*samples[i]!
      const next=c*x-s*y
      y=x*s+y*c;x=next
    }
    const weight=(1-k/re.length)*2/size
    re[k]=a*weight
    im[k]=b*weight
  }
  if(coefficients.size>=128)coefficients.delete(coefficients.keys().next().value!)
  coefficients.set(key,{re,im})
  return {re,im}
}
export function gmsPeriodic(ctx:BaseAudioContext,name:string,phase:number,sync:number) {
  const offset=Math.round((phase-Math.floor(phase))*128)/128
  sync=Math.round(sync*128)/128
  const key=name+'|'+offset+'|'+sync
  let cache=waves.get(ctx)
  if(!cache)waves.set(ctx,cache=new Map())
  const ready=cache.get(key)
  if(ready)return ready
  const data=basis(name,sync)
  const re=new Float32Array(data.re.length),im=new Float32Array(data.re.length)
  for(let i=1;i<re.length;i++) {
    const x=data.re[i]!,y=data.im[i]!,c=Math.cos(tau*i*offset),s=Math.sin(tau*i*offset)
    re[i]=x*c+y*s
    im[i]=y*c-x*s
  }
  const wave=ctx.createPeriodicWave(re,im,{disableNormalization:true})
  if(cache.size>=128)cache.delete(cache.keys().next().value!)
  cache.set(key,wave)
  return wave
}

const noise=new WeakMap<BaseAudioContext,AudioBuffer>()
export function gmsNoise(ctx:BaseAudioContext) {
  const existing=noise.get(ctx)
  if(existing)return existing
  const out=ctx.createBuffer(1,Math.ceil(ctx.sampleRate),ctx.sampleRate)
  const data=out.getChannelData(0)
  let state=7711
  for(let i=0;i<data.length;i++) {
    state=(Math.imul(state,1664525)+1013904223)>>>0
    data[i]=state/2147483648-1
  }
  noise.set(ctx,out)
  return out
}
