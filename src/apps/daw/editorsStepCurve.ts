import { afterStep, type Curve } from './audioPlan'
import { clamp, type AutomationPoint } from './model'
import { ramp } from './editorsCurves'

export function slidePoint(points:Curve,index:number,position:number,value:number,tick=1/24):Curve {
  const anchor=points[index],tail=points.at(-1)
  if(!anchor||!tail)return points
  const previous=points[index-1]
  const low=previous?Math.min(anchor.step,previous.step+tick):0
  const delta=clamp(position-anchor.step,low-anchor.step,1_000_000-tail.step)
  return points.map((p,i)=>i<index?p:{...p,step:p.step+delta,value:i===index?value:p.value})
}

// A fast pointer may skip many grid lines between two events. Fill every
// crossed cell, preserving the original control dial metadata on each one.
export function stepStroke(points:Curve,initial:number,a:AutomationPoint,b:AutomationPoint,
  advance:(from:number)=>number,pulse:boolean):Curve|undefined {
  const shape=(p:AutomationPoint):AutomationPoint=>pulse?{...p,shape:'hold',tension:0}:p
  const next=ramp(points,initial,shape(a),shape(b))
  if(next.length>50_000)return
  if(a.step===b.step)return next
  const [left,right]=a.step<b.step?[a,b]:[b,a]
  const at=afterStep(next,left.step)
  const base=next[at-1]!
  const additions:Curve=[]
  for(let step=advance(left.step);step>left.step+1e-7&&step<right.step-1e-7;) {
    if(next.length+additions.length>=50_000)return
    const value=pulse?left.value:left.value+(right.value-left.value)*(step-left.step)/(right.step-left.step)
    additions.push({...base,step,value})
    const nextStep=advance(step)
    if(nextStep<=step+1e-7)break
    step=nextStep
  }
  return next.slice(0,at).concat(additions,next.slice(at))
}
