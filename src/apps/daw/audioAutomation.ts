import type { TempoMap } from './tempo'
import { afterStep, interpolatePoint, valueAt, periodicShape, visitCycles, type Curve } from './curve'
import { controlDials,fromWire,toWire } from './flControlScale'

export type SetValue = (v:number,time:number,initial:boolean)=>void
type Grid={step:number;units:number;rate:number;budget:number}
export type ScheduledLane={points:Curve;set:SetValue;grid?:Grid}

// Half-frame ties at e.g. 120 BPM and 96 PPQ land on an even frame.
function nearest(x:number){
  const lower=Math.floor(x)
  return Math.abs((x-lower)-.5)<1e-7?lower+(lower%2):Math.round(x)
}

// Schedule in normalized control space, then translate each knot through the
// destination's taper. Hold and coincident points require real discontinuities.
export function writeCurve({points,set,grid}:ScheduledLane,from:number,to:number,at:number,seconds:number,clock?:TempoMap) {
  if(!points.length||from>=to)return 0
  const origin=clock?.time(from)??0
  const when=(step:number)=>clock?at+(clock.time(step)-origin):at+(step-from)*seconds
  let count=1
  let time=from
  let value=valueAt(points,from)
  set(value,at,true)
  for(let i=afterStep(points,from);i<points.length&&time<to;i++) {
    const b=points[i]!
    const a=points[i-1]
    const end=Math.min(to,b.step)
    const t=when(end)
    if(a&&a.shape!=='hold'&&a.step<b.step) {
      const range=b.step-a.step
      const fraction=(end-a.step)/range
      const target=end===b.step?b.value:interpolatePoint(a,b,fraction)
      const delta=Math.abs(target-value)
      const periodic=a.value!==b.value&&periodicShape(a)
      if(grid&&(delta||periodic)&&count+1+(end-time)/grid.step<grid.budget){
        // A plugin reads the next tick's position at the current tick,
        // rounded to its own knob precision. Keep the time grid anchored
        // to the song when a scheduler window begins between ticks.
        const dial=a.dial&&controlDials[a.dial]
        let last=NaN
        for(let n=Math.floor(time/grid.step+1e-8);n*grid.step<end-1e-10;n++){
          const x=interpolatePoint(a,b,((n+1)*grid.step-a.step)/range)
          const v=nearest((dial?toWire(x,dial):x)*grid.units)
          if(v===last)continue
          last=v
          const sample=nearest(when(Math.max(time,n*grid.step))*grid.rate)
          const raw=v/grid.units
          // setValueAtTime applies on the first sample at or after the
          // event. Bias just inside the intended frame on both engines.
          set(dial?fromWire(raw,dial):raw,Math.max(at,(sample-.1)/grid.rate),true)
          if(++count>65536)throw new Error('Thin dense automation points in this section.')
        }
        value=target
        time=end
        continue
      }
      if(periodic){
        visitCycles(a,b,time,end,(step,v,jump)=>{
          if(++count>65536)throw new Error('Thin dense automation points in this section.')
          set(v,when(step),jump)
        })
        value=target
        time=end
        continue
      }
      if(a.dial&&delta){
        // A linear input-gain motion can begin with a very sharp rise
        // out of silence. Spend extra knots there, not on its flat tail.
        const schedule=(left:number,right:number,v0:number,v1:number,depth:number)=>{
          const mid=(left+right)*.5
          const half=interpolatePoint(a,b,(mid-a.step)/range)
          const differs=(x:number,y:number)=>Math.abs(interpolatePoint(a,b,(x-a.step)/range)-y)>1e-4
          if(depth<20&&mid>left&&mid<right&&
             (Math.abs(half-(v0+v1)*.5)>1e-4||Math.abs(v1-v0)>1/32||
              differs((left+mid)*.5,.75*v0+.25*v1)||differs((right+mid)*.5,.25*v0+.75*v1))){
            schedule(left,mid,v0,half,depth+1)
            schedule(mid,right,half,v1,depth+1)
          }else{
            if(++count>65536)throw new Error('Thin dense automation points in this section.')
            set(v1,when(right),false)
          }
        }
        schedule(time,end,value,target,0)
        value=target
        time=end
        continue
      }
      const smooth=a.shape&&a.shape!=='linear'
      const divisions=Math.ceil(Math.max(1,delta*32,smooth&&(target!==value)?64*(end-time)/range:0))
      if(count+divisions>65536)throw new Error('Thin dense automation points in this section.')
      for(let j=1;j<=divisions;j++) {
        const step=j===divisions?end:time+(end-time)*j/divisions
        const v=j===divisions?target:interpolatePoint(a,b,(step-a.step)/range)
        set(v,when(step),false)
      }
      count+=divisions
      value=target
    } else if(end===b.step) {
      set(b.value,t,true)
      value=b.value
      if(++count>65536)throw new Error('Thin dense automation points in this section.')
    }
    time=end
  }
  return count
}

export function scheduled(param:AudioParam,value:number,at:number,initial:boolean) {
  if(initial)param.setValueAtTime(value,at)
  else param.linearRampToValueAtTime(value,at)
}
