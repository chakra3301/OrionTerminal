import { clamp, stepsPerBeat, type Automation, type AutomationPlacement, type AutomationPoint, type Note, type Project } from './model'
import type { TimeRange } from './audioPlan'
import { drawProperty, propertyLevel, type Parameter } from './editorsParameters'
import { projectAutomation } from './automationClips'

export const waves=['Sine','Triangle','Square','Saw up','Saw down'] as const
export type Oscillator={
  wave:typeof waves[number];phase:number;ramp:boolean
  levelA:number;levelB:number;depthA:number;depthB:number;periodA:number;periodB:number
}
export function oscillator(p:Pick<Project,'signature'>={},level=.5):Oscillator {
  const period=stepsPerBeat(p)
  const value=Math.round(level*100)
  return {wave:'Sine',phase:0,ramp:false,levelA:value,levelB:value,depthA:50,depthB:0,periodA:period,periodB:period/2}
}

// Integrate a linear frequency sweep. Changing speed does not restart the
// cycle, and exact transition times can be recovered for stepped curves.
export function lfo(s:Oscillator,duration:number) {
  const start=duration/s.periodA
  const delta=s.ramp?duration/s.periodB-start:0
  const cycles=start+delta/2
  const origin=s.phase/360
  const time=(cycle:number)=>{
    const t=Math.max(0,cycle-origin)
    return 2*t/(start+Math.sqrt(Math.max(0,start*start+2*delta*t)))
  }
  function value(fraction:number,cycle=origin+fraction*(start+fraction*delta/2),before=false) {
    const part=cycle-Math.floor(cycle)
    const phase=before&&!part?1:part
    const position=s.ramp?clamp(fraction,0,1):0
    const level=s.levelA+(s.levelB-s.levelA)*position
    const depth=s.depthA+(s.depthB-s.depthA)*position
    const wave=s.wave==='Sine'?Math.sin(phase*2*Math.PI):s.wave==='Triangle'?1-4*Math.abs((phase+.25)%1-.5):
      s.wave==='Square'?(phase<.5||before&&phase===.5?1:-1):s.wave==='Saw up'?phase*2-1:1-phase*2
    return clamp((level+depth*wave*.5)/100,0,1)
  }
  return {value,time,cycles,origin}
}

export function modulateNotes(notes:Note[],s:Oscillator&{control:Parameter;strength:number},span:TimeRange) {
  const length=Math.max(1e-7,span.end-span.start)
  const osc=lfo(s,length)
  return notes.map(n=>{
    if(n.muted||n.start<span.start||n.start>=span.end)return n
    const level=propertyLevel(n,s.control)
    const next={...n}
    drawProperty(next,s.control,level+(osc.value((n.start-span.start)/length)-level)*s.strength/100)
    return next
  })
}

export function localWindow(clip:AutomationPlacement,range?:TimeRange) {
  const start=Math.max(range?.start??0,clip.start)
  const end=Math.min(range?.end??Infinity,clip.start+clip.length)
  if(end-start<1e-7)return
  const shift=clip.start-(clip.offset??0)
  return {start:start-shift,end:end-shift}
}

export function lfoPoints(s:Oscillator,span:TimeRange) {
  const length=span.end-span.start
  if(span.start<0||span.end>1e6||length<1e-7)return
  const osc=lfo(s,length)
  const begin=osc.origin
  const end=begin+osc.cycles
  // A square/saw has a discontinuity at phase zero. Store both sides of
  // the jump at the same time so interpolation and slow playback agree.
  const square=s.wave==='Square',saw=s.wave==='Saw up'||s.wave==='Saw down'
  const segments=s.wave==='Sine'?32:s.ramp?16:square?2:saw?1:4
  if(osc.cycles*segments>50000)return
  const points:AutomationPoint[]=[]
  function add(at:number,fraction:number,cycle:number,before=false) {
    const value=osc.value(fraction,cycle,before)
    const prior=points.at(-1)
    if(prior&&prior.step===at&&Math.abs(prior.value-value)<1e-10)return
    points.push({step:at,value})
  }
  add(span.start,0,begin)
  for(let i=Math.floor(begin*segments)+1;i/segments<end-1e-10;i++) {
    const cycle=i/segments
    const fraction=osc.time(cycle)
    const step=clamp(span.start+fraction*length,span.start,span.end)
    if((square&&Number.isInteger(cycle*2))||(saw&&Number.isInteger(cycle)))add(step,fraction,cycle,true)
    add(step,fraction,cycle)
    if(points.length>50000)return
  }
  add(span.end,1,end,true)
  return points.length<=50000?points:undefined
}

export function replaceWindow(project:Project,lane:Automation,span:TimeRange,fresh:AutomationPoint[],baseline:number) {
  const end=lane.points.at(-1)?.step??0
  const crop=(from:number,to:number)=>{
    if(!lane.points.length)return [{step:from,value:baseline,shape:'hold' as const}]
    const cut={id:'window',track:0,start:0,offset:from,length:to-from}
    return projectAutomation({...project,mutedTracks:[]},{...lane,clips:[cut]},baseline)
      .map(n=>({...n,step:clamp(n.step+from,from,to)}))
  }
  const before=span.start>0?crop(0,span.start):[]
  const after=span.end<end?crop(span.end,end):[]
  return [...before,...fresh,...after]
}
