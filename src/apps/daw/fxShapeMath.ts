import { defaultWaveCurve, settings } from './fx'
import { curve, shapeProgress } from './formatsCurve'
export { shapeProgress } from './formatsCurve'
import { faderGain } from './levels'
import { clamp, type Effect } from './model'

export type ShapePoint=NonNullable<Effect['curve']>[number]
export const segmentKinds=['Curve','Double curve','Hold','Stairs','Smooth steps','Pulse','Triangle','Curve 2',
  'Double curve 2','Half sine','Smooth','Curve 3','Double curve 3']
export const shapeColors=['#9ed9b1','#f6c184','#8ecafa','#d6aafa']
export const modeDescriptions=['Lift bass and air','Bring vocals forward','Dense and bright','Full-band level']
export { enhancerProfiles } from './fxEnhance'

// Triangle sweeps at all ten thresholds show two distinct laws. Mode A
// flattens the gain below -25 dB. Mode B applies a power to dB magnitude.
export function fastDist(x:number,threshold:number,mode:number) {
  if(!x)return 0
  const db=-20*Math.log10(Math.min(1,Math.abs(x)))
  const level=mode?db**(1-.02*threshold):db+(.9-.1*Math.min(25,db))*(threshold-1)
  return Math.sign(x)*Math.min(32767/32768,10**(-level/20))
}

export const distortionLevel=(n:number)=>faderGain(n/128)
export const wavePre=(n:number)=>(4**(n/128)-1)/3
export const waveMix=(n:number)=>n/128
export function shapeBetween(point:ShapePoint,x:number){
  return shapeProgress(point.shape,point.tension,x,curve)
}

// The destination stores segment tension. Upper-bound lookup makes a
// vertical edge jump to its last value exactly at a repeated x-coordinate.
export function waveAt(points:ShapePoint[],x:number){
  let lo=0,hi=points.length
  while(lo<hi){
    const i=(lo+hi)>>>1
    if(points[i]!.x<=x)lo=i+1
    else hi=i
  }
  if(!lo)return points[0]!.y
  const a=points[lo-1]!,b=points[lo]
  if(!b)return a.y
  return a.y+(b.y-a.y)*shapeBetween(b,(x-a.x)/(b.x-a.x))
}
export function transfer(fx:Effect) {
  const p=settings(fx)
  if(fx.type==='fastdist'){
    const threshold=p('threshold'),mode=p('mode')
    return (x:number)=>fastDist(x,threshold,mode)
  }
  const points=fx.curve??defaultWaveCurve()
  const bipolar=!!p('bipolar')
  const upper=32767/32768
  return (x:number)=>bipolar?
    2*waveAt(points,clamp((x+1)/2,0,upper))-1:
    Math.sign(x)*waveAt(points,Math.min(Math.abs(x),upper))
}

export function transferTable(fx:Effect) {
  const fn=transfer(fx)
  const table=new Float32Array(65537)
  for(let i=0;i<table.length;i++)table[i]=fn(i/32768-1)
  return table
}

export function distortionResponse(fx:Effect){
  const p=settings(fx),fast=fx.type==='fastdist',fn=transfer(fx)
  const drive=(fast?distortionLevel:wavePre)(p('pre'))
  const mix=(fast?distortionLevel:waveMix)(p('blend')),gain=distortionLevel(p('post'))
  return (x:number)=>gain*((1-mix)*x+mix*fn(x*drive))
}
