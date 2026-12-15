import { curve,curveKind,shapeProgress } from './formatsCurve'
import { clamp, type Automation } from './model'
import { controlDials,fromWire,toWire } from './flControlScale'

export type Curve = Automation['points']
export function afterStep(points: Curve, step: number) {
  let a = 0
  let b = points.length
  while (a < b) {
    const m = (a + b) >>> 1
    if (points[m]!.step <= step) a = m + 1
    else b = m
  }
  return a
}

export function valueAt(points: Curve, step: number): number {
  const a = afterStep(points, step)
  const prev = points[a - 1]
  const next = points[a]
  if (!prev) return next?.value ?? 0
  if (!next) return prev.value
  const t=(step-prev.step)/(next.step-prev.step)
  return interpolatePoint(prev,next,t)
}

export function interpolatePoint(a:Curve[number],b:Curve[number],t:number){
  const u=segment(a,t)
  if(u===0||a.value===b.value)return a.value
  if(u===1)return b.value
  if(!a.dial)return a.value+(b.value-a.value)*u
  const c=controlDials[a.dial]
  const start=toWire(a.value,c)
  return fromWire(start+(toWire(b.value,c)-start)*u,c)
}

// Cutting an exponential at a new knot rescales its exponent on each
// side. Recalculate in knob space to keep the shape when writing a point
// on top of the displayed curve.
export function insertDialPoint(points:Curve,i:number,point:Curve[number]){
  const a=points[i-1],b=points[i]
  const dial=a?.dial??b?.dial
  if(!dial)return point
  if(a&&b&&a.step<point.step&&point.step<b.step&&a.shape==='curve'){
    const fraction=(point.step-a.step)/(b.step-a.step)
    const tension=a.tension??0
    points[i-1]={...a,tension:tension*fraction}
    return {...point,dial,shape:a.shape,tension:tension*(1-fraction)}
  }
  return {...point,dial}
}

export function segment(point:Curve[number],t:number) {
  if(t<=0||t>=1)return clamp(t,0,1)
  if(point.shape==='hold')return 0
  const tension=point.tension??0
  if(point.shape==='smooth')return t+(3*t*t-2*t*t*t-t)*(1-Math.abs(tension))
  if(!point.shape||point.shape==='linear')return t
  if(point.shape==='curve')return shapeCurve(t,tension)
  return shapeProgress(curveKind(point),tension,t,curve)
}

// Playlist audio placements store exponential coefficients, whereas Orion
// exposes a signed, normalized tension like the automation curve handles.
export function rawCurve(tension=0) {
  return Math.sign(tension)*Math.expm1(Math.abs(tension)*Math.log1p(1e6))
}
export function normalizedCurve(raw:number) {
  return Number.isFinite(raw)?Math.sign(raw)*Math.min(1,Math.log1p(Math.abs(raw))/Math.log1p(1e6)):0
}
export function shapeCurve(t:number,tension:number) {
  if(Math.abs(tension)<1e-6||t<=0||t>=1)return t
  const k=Math.abs(tension)*Math.log1p(1e6)
  const x=tension>0?1-t:t
  const shaped=Math.expm1(k*x)/Math.expm1(k)
  return tension>0?1-shaped:shaped
}

// Visit phase boundaries in source time. In particular, an even number of
// pulses can have equal endpoint and midpoint values, so ordinary adaptive
// subdivision could skip an entire segment. A hold requires a true jump.
export function periodicShape(p:Curve[number]){
  return p.shape==='stairs'||p.shape==='smoothSteps'||p.shape==='pulse'||p.shape==='triangle'
}
export function visitCycles(a:Curve[number],b:Curve[number],from:number,to:number,
  emit:(step:number,value:number,jump:boolean)=>void) {
  const tension=a.tension??0
  const count=1+Math.round((1000001**(1-.6*Math.abs(tension))-1)/1000)
  const stairs=a.shape==='stairs',pulse=a.shape==='pulse'
  const divisions=stairs?(tension<0?count:count+1):pulse?2*count:
    a.shape==='smoothSteps'?16*count:(2*count-1)*(tension<0?16:1)
  const length=b.step-a.step
  const position=(t:number)=>a.step+t*length
  const jump=stairs||pulse
  const start=(from-a.step)/length,end=(to-a.step)/length
  const first=Math.max(0,Math.floor(start*divisions))
  if(jump){
    const v=interpolatePoint(a,b,(first+.5)/divisions)
    emit(from,v,true)
  }
  for(let i=first+1;i<divisions&&i/divisions<end;i++){
    const step=position(i/divisions)
    if(step>from&&step<to)emit(step,interpolatePoint(a,b,(i+(jump?.5:0))/divisions),jump)
  }
  emit(to,interpolatePoint(a,b,end),jump)
}
