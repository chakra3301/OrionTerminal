import type { FmOperator } from './fm'
import { nativeShape, shapeHarmonic } from './fmNative'

export const harmonicCount=256
export type FmPartials={levels:number[];phases:number[]}
export function clonePartials(p?:FmPartials){
  return p&&{levels:p.levels.slice(),phases:p.phases.slice()}
}
export function validPartials(p?:FmPartials) {
  const valid=(a:number[])=>Array.isArray(a)&&a.length===harmonicCount&&
    Array.from(a).every(v=>Number.isFinite(v)&&v>=0&&v<=1)
  return p===undefined||!!p&&valid(p.levels)&&valid(p.phases)
}
export function emptyPartials():FmPartials {
  return {levels:Array<number>(harmonicCount).fill(0),phases:Array<number>(harmonicCount).fill(0)}
}

// Fourier data stays separate from the small drawing grid. Projecting back
// onto that grid is for the editor only, never a round trip through audio.
const tau=2*Math.PI
export function partialCycle(p:FmPartials,n=64,shape=0) {
  const points=Array<number>(n).fill(0)
  for(let i=0;i<harmonicCount;i++)if(p.levels[i]) {
    for(let j=0;j<n;j++){
      const t=((i+1)*j/n+p.phases[i]!)%1
      points[j]=points[j]!+p.levels[i]!*(shape?nativeShape(shape,t):Math.sin(tau*t))
    }
  }
  const peak=Math.max(.000001,...points.map(Math.abs))
  return points.map(x=>x/peak)
}
export function partialCoefficients(p:FmPartials,phase:number,shape=0) {
  const real=new Float32Array(harmonicCount+1),imag=new Float32Array(harmonicCount+1)
  let energy=0
  for(let i=0;i<harmonicCount;i++) {
    const h=i+1,m=p.levels[i]!
    if(!m)continue
    // Each partial plays a copy of the selected source shape. Rotate
    // the entire bank by its fundamental phase and add coincident bins.
    const offset=tau*(p.phases[i]!+phase*h)
    for(let k=1;k<=(shape?harmonicCount/h:1);k++){
      const [a,b]=shapeHarmonic(shape,k)
      const cos=Math.cos(offset*k),sin=Math.sin(offset*k),bin=h*k
      real[bin]=real[bin]!+m*(a*cos+b*sin)
      imag[bin]=imag[bin]!+m*(b*cos-a*sin)
    }
  }
  for(let i=1;i<=harmonicCount;i++)energy+=real[i]!**2+imag[i]!**2
  return {real,imag,energy}
}
export function fromCoefficients({real,imag}:{real:Float32Array;imag:Float32Array}):FmPartials {
  const p=emptyPartials()
  let max=1e-8
  for(let h=1;h<real.length&&h<=harmonicCount;h++){
    const a=real[h]!,b=imag[h]!,level=Math.hypot(a,b)
    if(level<1e-7)continue
    p.levels[h-1]=level
    p.phases[h-1]=(Math.atan2(a,b)/tau+1)%1
    max=Math.max(level,max)
  }
  p.levels=p.levels.map(x=>x/max)
  return p
}
export function operatorPartials(o:FmOperator,coefficients:(op:FmOperator,phase:number)=>{real:Float32Array;imag:Float32Array}){
  if(o.partials)return clonePartials(o.partials)!
  if(o.shape===undefined||o.wave==='Draw')return fromCoefficients(coefficients(o,0))
  // Native shapes are the source played by each harmonic. A single
  // triangle, saw or pulse therefore begins with just the fundamental.
  const p=emptyPartials()
  p.levels[0]=1
  return p
}
