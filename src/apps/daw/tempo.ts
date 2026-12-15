import { projectAutomation } from './automationClips'
import { segment, periodicShape, visitCycles, type Curve } from './curve'
import { performanceProject, usesAutomation } from './patternEvents'
import { clamp, stepsPerBeat, type Mode, type Project } from './model'

// Positions are sixteenth notes throughout the engine. A tempo change
// applies to the distance after its knot, even at a coincident jump.
export type TempoMap={
  dynamic:boolean
  time:(step:number)=>number
  step:(time:number)=>number
  bpm:(step:number)=>number
}
type Point={step:number;time:number;rate:number;slope:number;width?:number}
type Span={start:number;end:number;repeat?:number}

export function tempoValue(normalized:number) {
  return 10+512*clamp(normalized,0,1)
}

function fixed(bpm:number):TempoMap {
  const seconds=15/bpm
  return {dynamic:false,time:s=>s*seconds,step:t=>t/seconds,bpm:()=>bpm}
}

function locate(points:Point[],key:'step'|'time',position:number) {
  let a=0,b=points.length
  while(a<b) {
    const mid=(a+b)>>>1
    if(points[mid]![key]<=position)a=mid+1
    else b=mid
  }
  return points[Math.max(0,a-1)]!
}

// Project clocks are continuous unless an imported project declares a
// timebase. In that case tempo is sampled at the beginning of each tick.
// The difference of two digammas sums this reciprocal arithmetic series
// without iterating over potentially millions of ticks on each seek.
function correction(x:number) {
  const y=1/(x*x)
  return -.5/x-y*(1/12-y*(1/120-y*(1/252-y*(1/240-y/132))))
}
function sumRates(rate:number,delta:number,count:number) {
  if(delta<0){rate+=delta*(count-1);delta=-delta}
  let sum=0
  while(count>0&&(count<=6||rate<12*delta)) {
    sum+=1/rate
    rate+=delta
    count--
  }
  if(!count)return sum
  const x=rate/delta
  return sum+(Math.log1p(count/x)+correction(x+count)-correction(x))/delta
}

// log1p and expm1 preserve precision for shallow ramps and inversions
// near a boundary. A partial tick costs the same fraction of its duration.
function seconds(rate:number,slope:number,length:number,tick:number) {
  if(slope===0)return 15*length/rate
  if(!tick)return 15*Math.log1p(length*slope/rate)/slope
  const ticks=length/tick,n=Math.floor(ticks)
  const delta=tick*slope
  return 15*tick*(sumRates(rate,delta,n)+(ticks-n)/(rate+n*delta))
}

function distance(p:Point,elapsed:number,tick:number) {
  if(!p.slope)return p.rate*elapsed/15
  let x=p.rate*Math.expm1(elapsed*p.slope/15)/p.slope
  if(!tick)return x
  let low=0,high=p.width!
  x=clamp(x,low,high)
  for(let i=0;i<48;i++){
    const dt=elapsed-seconds(p.rate,p.slope,x,tick)
    if(Math.abs(dt)<1e-12)break
    if(dt<0)high=x
    else low=x
    const next=x+dt*(p.rate+Math.floor(x/tick)*tick*p.slope)/15
    x=low<next&&next<high?next:(low+high)/2
  }
  return x
}

export function mapTempo(curve:Curve,base:number,tick=0):TempoMap {
  if(!curve.length)return fixed(base)
  if(curve.length===1)return fixed(tempoValue(curve[0]!.value))
  const first=tempoValue(curve[0]!.value)
  const points:Point[]=[{step:0,time:0,rate:first,slope:0}]
  let cursor=points[0]!
  function add(step:number,rate:number,hold=false) {
    if(step>cursor.step) {
      const width=step-cursor.step
      cursor.slope=hold?0:(rate-cursor.rate)/width
      cursor.width=width
      const time=cursor.time+seconds(cursor.rate,cursor.slope,width,tick)
      cursor={step,time,rate,slope:0}
      points.push(cursor)
    } else cursor.rate=rate
  }
  // Curved segments use a bounded adaptive partition. Subdivide each
  // smooth S once even if it crosses its chord exactly at the midpoint.
  let extra=200000
  for(let i=0;i<curve.length;i++) {
    const a=curve[i-1],b=curve[i]!,rate=tempoValue(b.value)
    if(a&&b.step>a.step&&b.value!==a.value&&periodicShape(a)) {
      visitCycles(a,b,a.step,b.step,(step,value,jump)=>{
        if(--extra<0)throw new Error('Reduce the number of pulses on the tempo control.')
        add(step,tempoValue(value),jump)
      })
    }else if(a&&b.step>a.step&&b.value!==a.value&&a.shape&&a.shape!=='linear'&&a.shape!=='hold') {
      const length=b.step-a.step
      const from=tempoValue(a.value)
      const split=(left:number,x:number,right:number,y:number,depth:number)=>{
        const mid=(left+right)/2
        const value=from+(rate-from)*segment(a,mid)
        if(extra>0&&depth<13&&(depth===0||Math.abs(value-(x+y)/2)>2e-6*value)) {
          extra--
          split(left,x,mid,value,depth+1)
          split(mid,value,right,y,depth+1)
        } else add(right===1?b.step:a.step+right*length,y)
      }
      split(0,from,1,rate,0)
    } else add(b.step,rate,a?.shape==='hold')
  }
  return {
    dynamic:true,
    bpm(step) {
      if(step<0)return first
      const p=locate(points,'step',step)
      return p.rate+(step-p.step)*p.slope
    },
    time(step) {
      if(step<0)return 15*step/first
      const p=locate(points,'step',step)
      return p.time+seconds(p.rate,p.slope,step-p.step,tick)
    },
    step(time) {
      if(time<0)return time*first/15
      const p=locate(points,'time',time)
      return p.step+distance(p,time-p.time,tick)
    },
  }
}

export function tempoMap(p:Project,mode:Mode='song',patternId?:string) {
  p=performanceProject(p,mode,patternId)
  const lane=usesAutomation(p,mode)&&p.automation.find(a=>a.target==='tempo')
  return lane?mapTempo(projectAutomation(p,lane,(p.bpm-10)/512),p.bpm,p.ppq?stepsPerBeat(p)/p.ppq:0):fixed(p.bpm)
}

export function swingPoints(p:Project,mode:Mode,patternId?:string) {
  p=performanceProject(p,mode,patternId)
  const lane=usesAutomation(p,mode)&&p.automation.find(a=>a.target==='swing')
  const points=lane&&projectAutomation(p,lane,p.swing)
  return points&&points.length?points:undefined
}

// A transport may look ahead across several repetitions of a short
// selection. Keep the public coordinate unwrapped for the scheduler.
export function loopClock(clock:TempoMap,span:Span) {
  const start=span.repeat??span.start,end=span.end
  const origin=clock.time(start),duration=clock.time(end)-origin
  const length=end-start
  if(!(duration>0&&length>0))throw new Error('Choose a positive playback range.')
  return {
    duration,
    time(step:number) {
      if(!clock.dynamic||step<end)return clock.time(step)
      const cycle=Math.floor((step-start)/length)
      return cycle*duration+clock.time(step-cycle*length)
    },
    step(time:number) {
      if(!clock.dynamic||time<origin+duration)return clock.step(time)
      const cycle=Math.floor((time-origin)/duration)
      return cycle*length+clock.step(time-cycle*duration)
    },
  }
}
