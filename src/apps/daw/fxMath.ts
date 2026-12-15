import { bandsOf, eqWidth, settings, type EqBand } from './fx'
import { eqSections } from './fxEq'
import { clamp, type Effect } from './model'

export const dbGain = (db:number)=>10**(db/20)
export const gainDb = (gain:number)=>20*Math.log10(Math.max(gain,1e-9))
export const frequencyX = (hz:number)=>Math.log(hz/20)/Math.log(1000)
export const xFrequency = (x:number)=>20*1000**clamp(x,0,1)
export const usesGain = (type:EqBand['type'])=>type==='peaking'||type==='lowshelf'||type==='highshelf'

export function shapeFunction(fx:Effect) {
  const p=settings(fx)
  if (fx.type==='drive') {
    const drive=dbGain(p('gain'))
    const bias=p('bias')
    const mode=p('curve')
    const shape=(x:number)=>mode===1 ? clamp(x,-1,1) : mode===2 ? Math.sin(x) : Math.tanh(x)
    const offset=shape(bias)
    return (sample:number)=>(shape(sample*drive+bias)-offset)/Math.sqrt(drive)
  }
  const ceiling=dbGain(p(fx.type==='limiter'?'ceiling':'threshold'))
  if(fx.type==='clipper'&&p('native')){
    return (sample:number)=>{
      const x=Math.abs(sample)
      if(x<=ceiling)return sample
      const headroom=1-ceiling
      return Math.sign(sample)*(headroom>0?ceiling-headroom*Math.expm1(-(x-ceiling)/headroom):1)
    }
  }
  const width=p('softness')*.95*ceiling
  const knee=ceiling-width
  return (sample:number)=>{
    const x=Math.abs(sample)
    if (x<=knee) return sample
    return Math.sign(sample)*(width ? knee+width*Math.tanh((x-knee)/width) : ceiling)
  }
}

export function stereoCoefficients(width:number,native:boolean,swap:boolean){
  const s=clamp(1-width,-.75,.75)
  const same=native?1-s/2:(1+width)/2
  const other=native?s*same:(1-width)/2
  return swap?[other,same] as const:[same,other] as const
}

export function filterBands(fx:Effect):EqBand[] {
  if (fx.type==='eq') return bandsOf(fx)
  const p=settings(fx)
  const type=fx.type==='highpass'?'highpass':'lowpass'
  return Array.from({length:p('slope')+1},(_,i)=>({
    type, enabled:true, gain:0, frequency:p('cutoff'), q:i===0?p('q'):Math.SQRT1_2,
  }))
}

// Standard normalized biquad coefficients. Web Audio uses dB for low-pass
// and high-pass resonance and a fixed shelf slope of one.
function coefficients(band:EqBand,rate:number) {
  const omega=Math.PI*2*Math.min(band.frequency,rate*.49)/rate
  const cos=Math.cos(omega)
  const alpha=Math.sin(omega)/(2*band.q)
  const a=10**(band.gain/40)
  const p=a+1, m=a-1, root=Math.sqrt(2*a)*Math.sin(omega)
  switch(band.type) {
    case 'peaking':return [1+alpha*a,-2*cos,1-alpha*a,1+alpha/a,-2*cos,1-alpha/a]
    case 'lowpass':return [(1-cos)/2,1-cos,(1-cos)/2,1+alpha,-2*cos,1-alpha]
    case 'highpass':return [(1+cos)/2,-1-cos,(1+cos)/2,1+alpha,-2*cos,1-alpha]
    case 'notch':return [1,-2*cos,1,1+alpha,-2*cos,1-alpha]
    case 'bandpass':return [alpha,0,-alpha,1+alpha,-2*cos,1-alpha]
    case 'lowshelf':return [a*(p-m*cos+root),2*a*(m-p*cos),a*(p-m*cos-root),p+m*cos+root,-2*(m+p*cos),p+m*cos-root]
    case 'highshelf':return [a*(p+m*cos+root),-2*a*(m+p*cos),a*(p+m*cos-root),p-m*cos+root,2*(m-p*cos),p-m*cos-root]
  }
}

export function response(bands:EqBand[],rate=44100,quality?:number) {
  if(quality!==undefined&&(quality&1))rate*=2
  const rows=bands.filter(b=>b.enabled).flatMap(b=>quality===undefined?[coefficients(b,rate)]:
    eqSections(b.type,b.order??0,b.frequency,b.gain,eqWidth(b.type).fromQ(b.q)/65536,rate))
  return (hz:number)=>{
    const omega=2*Math.PI*hz/rate
    const c=Math.cos(omega),s=Math.sin(omega)
    let total=0
    for (const row of rows) {
      // Evaluate z H(z) instead of H(z) to avoid the second trigonometric pair.
      const mag=(i:number)=>Math.hypot((row[i]!+row[i+2]!)*c+row[i+1]!, (row[i]!-row[i+2]!)*s)
      total+=gainDb(mag(0)/Math.max(1e-15,mag(3)))
    }
    return total
  }
}

export function compressorDb(db:number,threshold:number,ratio:number,knee:number) {
  const over=db-threshold
  const slope=1/ratio-1
  if (over<=-knee/2) return db
  if (over>=knee/2) return db+over*slope
  return db+slope*(over+knee/2)**2/(2*knee)
}
