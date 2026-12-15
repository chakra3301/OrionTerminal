import { clamp, type MixerBand, type MixerParameter } from './model'

export function eqFrequency(position:number) {
  return 10+159.9*(101**clamp(position,0,1)-1)
}
export function eqPosition(hz:number) {
  return Math.log1p((clamp(hz,10,16000)-10)/159.9)/Math.log(101)
}
export function defaultBands():MixerBand[] {
  return [90,1500,8000].map(frequency=>({frequency,gain:0,width:17500/65536}))
}
export const bandNames=['Low shelf','Peaking','High shelf'] as const
export const bandKeys=['gain','frequency','width'] as const
export function bandTarget(i:number,field:keyof MixerBand) {
  return ('eq:'+i+':'+field) as Extract<MixerParameter,`eq:${string}`>
}
export function unpackBand(target:MixerParameter) {
  return {index:Number(target[3]),field:target.slice(5) as keyof MixerBand}
}
export function bandPosition(field:keyof MixerBand,x:number) {
  return field==='gain'?clamp(.5+x/36,0,1):field==='width'?clamp(x,0,1):eqPosition(x)
}
export function bandValue(field:keyof MixerBand,v:number) {
  return field==='gain'?(v-.5)*36:field==='width'?v:eqFrequency(v)
}

// The two shelves use slope S, the middle band uses logarithmic Q. These
// tapers were measured independently with 30 width sweeps. Keep this kernel
// self-contained so the graph and the realtime audio thread agree.
export function eqSection(i:number,rate:number,gain:number,frequency:number,width:number,out:Float64Array) {
  const w=2*Math.PI*Math.min(rate*.499,Math.max(10,frequency))/rate
  const c=Math.cos(w),s=Math.sin(w)
  const a=10**(gain/40)
  if(i===1) {
    const alpha=s/(.2*1000**width)
    const d=1+alpha/a
    out[0]=(1+alpha*a)/d
    out[1]=-2*c/d
    out[2]=(1-alpha*a)/d
    out[3]=out[1]
    out[4]=(1-alpha/a)/d
  } else {
    const slope=.1+1.9*width
    const beta=Math.sqrt(a)*s*Math.sqrt((a+1/a)*(1/slope-1)+2)
    const x=a+1,y=a-1
    const polarity=i===0?1:-1
    const z=y*c*polarity
    const d=x+z+beta
    out[0]=a*(x-z+beta)/d
    out[1]=2*a*(polarity*y-x*c)/d
    out[2]=a*(x-z-beta)/d
    out[3]=-2*(polarity*y+x*c)/d
    out[4]=(x+z-beta)/d
  }
}

export function response(sections:MixerBand[],rate=44100) {
  const coefficients=sections.map(({gain,frequency,width},i)=>{
    const out=new Float64Array(5)
    eqSection(i,rate,gain,frequency,width,out)
    return out
  })
  return (hz:number)=>{
    const w=2*Math.PI*hz/rate
    const c=Math.cos(w),s=Math.sin(w),a=Math.cos(2*w),b=Math.sin(2*w)
    let ratio=1
    for(const co of coefficients) {
      const num=(co[0]!+co[1]!*c+co[2]!*a)**2+(co[1]!*s+co[2]!*b)**2
      const den=(1+co[3]!*c+co[4]!*a)**2+(co[3]!*s+co[4]!*b)**2
      if(den>0)ratio*=num/den
    }
    return 10*Math.log10(Math.max(1e-9,ratio))
  }
}
