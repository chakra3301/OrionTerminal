import { afterStep, segment, valueAt, type Curve } from './audioPlan'
import { insertDialPoint,interpolatePoint } from './curve'
import { controlDials,toWire } from './flControlScale'
import { clamp, type AutomationPoint } from './model'
import { quantize } from './editorsTimeline'

export type Shape=NonNullable<AutomationPoint['shape']>
export const shapeLabels:Record<Shape,string>={linear:'Linear',hold:'Hold',curve:'Single curve',smooth:'Smooth',
  double:'Double curve',stairs:'Stairs',smoothSteps:'Smooth steps',pulse:'Pulse',triangle:'Triangle',
  curve2:'Single curve 2',double2:'Double curve 2',halfSine:'Half sine',curve3:'Single curve 3',double3:'Double curve 3'}
export function defaultTension(shape:Shape) {
  if(shape==='linear'||shape==='smooth'||shape==='hold')return 0
  if(['stairs','smoothSteps','pulse','triangle'].includes(shape))return .72
  if(shape==='curve'||shape==='double')return .15
  return .6
}
export function dragShape(a:AutomationPoint):Shape{
  return a.shape&&a.shape!=='linear'&&a.shape!=='hold'?a.shape:'curve'
}
export function dragTension(a:AutomationPoint,b:AutomationPoint,dy:number,value:number,relative=false){
  // A periodic or symmetric curve may have many (or no) solutions at the
  // handle. Change its actual setting, retaining the family and phase.
  return relative||dragShape(a)!=='curve'?clamp((a.tension??0)-dy/95,-1,1):curveTension(a,b,value)
}
export const shapes=Object.keys(shapeLabels) as Shape[]
export type CurveArea={x:number;width:number;height:number;px:number}
export const pointStep=(step:number,snap:number)=>clamp(quantize(step,snap),0,1_000_000)
export const pointY=(v:number,h:number)=>6+(1-v)*(h-12)
export const pointValue=(y:number,h:number)=>clamp(1-(y-6)/(h-12),0,1)

export function changed(points:Curve,index:number,fields:Partial<AutomationPoint>,tick=1/24) {
  const next=points.slice()
  const original=next[index]
  if(!original)return next
  const lower=points[index-1]
  const upper=points[index+1]
  const step=fields.step===undefined?original.step:clamp(fields.step,
    lower?Math.min(original.step,lower.step+tick):0,upper?Math.max(original.step,upper.step-tick):1_000_000)
  next[index]={...original,...fields,step}
  return next
}

// A stroke replaces only its covered time span. Rebuilding from the original
// list allows dragging backwards without erasing points outside the final ramp.
export function ramp(points:Curve,initial:number,a:AutomationPoint,b:AutomationPoint) {
  const [start,end]=a.step<=b.step?[a,b]:[b,a]
  const left=afterStep(points,start.step-1e-7)
  const right=afterStep(points,end.step+1e-7)
  if(start.step===end.step&&left===right&&points[0]?.dial) {
    const next=points.slice()
    next.splice(left,0,insertDialPoint(next,left,end))
    return next
  }
  const next=points.slice(0,left)
  if(!points.length&&start.step>0)next.push({step:0,value:initial})
  const dial=points[left]?.dial??points[left-1]?.dial
  if(start.step!==end.step)next.push(dial?{...start,dial}:start)
  next.push(dial?{...end,dial}:end)
  return next.concat(points.slice(right))
}

export function curveTension(left:AutomationPoint,right:AutomationPoint,value:number) {
  if(left.value===right.value)return 0
  const smooth=left.shape==='smooth'
  const t=smooth?1/3:.5
  const dial=left.dial&&controlDials[left.dial]
  const fraction=dial?(toWire(value,dial)-toWire(left.value,dial))/(toWire(right.value,dial)-toWire(left.value,dial)):
    (value-left.value)/(right.value-left.value)
  let low=smooth?0:-1, high=1
  const test:AutomationPoint={...left,shape:smooth?'smooth':'curve'}
  for(let i=0;i<16;i++) {
    test.tension=(low+high)/2
    if(segment(test,t)<fraction)low=test.tension
    else high=test.tension
  }
  return Math.round((low+high)*5000)/10000
}

type Dot={x:number;y:number;index:number}
export function geometry(points:Curve,baseline:number,area:CurveArea,compact=false) {
  const {x,width,height,px}=area
  const first=(x-7)/px,last=(width+x+7)/px
  const start=afterStep(points,first)
  const end=afterStep(points,last)
  const dots:Dot[]=[],handles:Dot[]=[]
  const ordinate=(step:number)=>pointY(points.length?valueAt(points,step):baseline,height)
  const coord=(step:number)=>step*px-x
  let d='M-7 '+ordinate(first)
  let right=-Infinity
  const dense=end-start>Math.max(width,128)
  if(dense) {
    // Imported controller data can exceed 50 events per screen pixel.
    for(let n=-6;n<=width+7;n++)d+='L'+n+' '+ordinate((x+n)/px)
  }
  for(let i=start;i<=end;i++) {
    const a=points[i-1],b=points[i]
    if(!b)break
    const pos=coord(b.step)
    if(a&&(!dense||pos-right>6)) {
      const span=b.step-a.step
      const t=a.shape==='smooth'?1/3:a.shape?.startsWith('double')?.25:.5
      const mid=a.step+span*t
      if(!compact&&a.shape!=='hold'&&a.value!==b.value&&span*px>24&&first<mid&&mid<=last) {
        handles.push({x:coord(mid),y:ordinate(mid),index:i-1})
      }
      if(!dense&&a.shape==='hold')d+='L'+Math.min(pos,width+7)+' '+pointY(a.value,height)
      if(!dense&&((a.shape&&a.shape!=='linear'||a.dial)&&a.shape!=='hold')) {
        const lo=Math.max(a.step,first)
        const hi=Math.min(b.step,last)
        const n=Math.ceil((hi-lo)*px/2)
        for(let k=1;k<n;k++) {
          const step=lo+(hi-lo)*k/n
          const y=pointY(interpolatePoint(a,b,(step-a.step)/span),height)
          d+='L'+coord(step)+' '+y
        }
      }
    }
    if(i===end)break
    const y=pointY(b.value,height)
    if(!dense)d+='L'+pos+' '+y
    if(!compact&&pos-right>=5) {dots.push({x:pos,y,index:i});right=pos}
  }
  if(!dense)d+='L'+(width+7)+' '+ordinate(last)
  return {d,dots,handles}
}

export function hitPoint(points:Curve,area:CurveArea,x:number,y:number) {
  let index=-1,best=64
  const start=afterStep(points,(area.x+x-8)/area.px)
  const end=afterStep(points,(area.x+x+8)/area.px)
  for(let i=start;i<end;i++) {
    const point=points[i]!
    const distance=(point.step*area.px-area.x-x)**2+(pointY(point.value,area.height)-y)**2
    if(distance<=best) {index=i;best=distance}
  }
  return index
}
