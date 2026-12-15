// The earlier automation_serialization, automation_coefficients and
// automation_steps studies establish the point fields and shape families.
export function curve(kind: number, tension: number, t: number) {
  const half = kind === 1 || kind === 8
  const x = half ? 2*Math.min(t,1-t) : t
  const y = tension > 0 ? 1-x : x
  const amount = Math.abs(tension)
  let v = x
  if ((kind === 0 || kind === 1) && amount > 1e-6) {
    const k = amount * Math.log1p(1e6)
    const shaped = Math.expm1(k*y) / Math.expm1(k)
    v = tension > 0 ? 1-shaped : shaped
  } else if (kind === 7 || kind === 8) {
    v = x - (y**6-y)*tension
  } else if (kind === 9) {
    const arc = tension > 0 ? Math.sin(x*Math.PI/2) : 1-Math.cos(x*Math.PI/2)
    v += (arc-x)*amount
  } else if (kind === 10) {
    v += (3*x*x - 2*x*x*x - x) * (1-amount)
  } else if (kind === 11) {
    const k = (1-.9*amount)**3
    const shaped = k*y / (1-(1-k)*y)
    v = tension > 0 ? 1-shaped : shaped
  }
  return half ? (t<.5 ? v*.5 : 1-v*.5) : v
}

// Keep this scalar evaluator usable in a worklet without allocating a point
// per sample. The renderer supplies the same curve family as the editor.
export function shapeProgress(shape:number,tension:number,x:number,spline:typeof curve){
  if(x>=1)return 1
  if(x<=0||shape===2)return 0
  if(shape>=3&&shape<=6) {
    // The automation study's exponential density yields 17 periods at
    // half tension and two at 80%. Sign changes the phase or step law.
    const steps=1+Math.round((1000001**(1-.6*Math.abs(tension))-1)/1000)
    const n=x*steps,i=Math.round(n),v=2*(n-i)
    if(shape===3)return tension>=0?Math.floor(x*(steps+1))/steps:Math.ceil(n)/(steps+1)
    if(shape===4)return (i+.5*(tension>=0?v**3:Math.sign(v)*(1-(1-Math.abs(v))**3)))/steps
    if(shape===5)return (Math.floor(2*n)+(tension<0?1:0))%2
    const phase=x*(steps-.5)
    return tension<0?.5-.5*Math.cos(2*Math.PI*phase):2*Math.abs(phase-Math.round(phase))
  }
  if(shape===12)return x<.5?spline(11,tension,2*x)*.5:1-spline(11,tension,2*(1-x))*.5
  return spline(shape,tension,x)
}

// A shape belongs to the outgoing endpoint in Orion and the incoming
// endpoint in the FL wire record. An untensioned shape 0 is a straight line.
export const curveKinds=['curve','double','hold','stairs','smoothSteps','pulse','triangle','curve2',
  'double2','halfSine','smooth','curve3','double3'] as const
export type CurveShape='linear'|typeof curveKinds[number]
type ShapeFields={shape?:CurveShape;tension?:number}
export function curveKind(p?:ShapeFields){
  return p?.shape&&p.shape!=='linear'?curveKinds.indexOf(p.shape):0
}
export function curveAmount(p?:ShapeFields){
  return p?.shape&&p.shape!=='linear'&&p.shape!=='hold'?p.tension??0:0
}
