import { clipPeriods } from './editorsSources'
import { afterStep, valueAt, type Curve, type TimeRange } from './audioPlan'
import { decodeTarget, matches, type Target } from './automation'
import type { Project } from './model'
import { playlistItems } from './editorsPlacement'
import { endOf, split, updateItems, type Item } from './editorsTimeline'
import { resizePattern } from './project'

export type TimeAction='insert'|'slice'|'delete'
type Scope={pattern:string;channel:string;event?:Target}
const limit=1_000_000
const min=1e-7
const removeTiny=(item:Item)=>item.length>=min

export function spliceTime(items:Item[],area:TimeRange,action:TimeAction,cycle:(i:Item)=>number) {
  const {start,end}=area
  const delta=end-start
  const out:Item[]=[]
  for(const item of items) {
    if(endOf(item)<=start||item.start<start&&action==='insert') {
      out.push(item)
      continue
    }
    if(action!=='delete') {
      if(item.start<start) {
        const [left,right]=split(item,start,cycle(item))
        out.push(left!,{...right!,start:end})
      } else out.push({...item,start:item.start+delta})
      continue
    }
    if(item.start>=end) {
      out.push({...item,start:item.start-delta})
      continue
    }
    if('pitch' in item&&item.start<start&&endOf(item)>end) {
      out.push({...item,length:item.length-delta})
      continue
    }
    if(item.start<start)out.push(split(item,start,cycle(item))[0]!)
    if(endOf(item)>end) {
      const tail=split(item,end,cycle(item))[1]!
      out.push({...tail,start})
    }
  }
  return out.filter(removeTiny)
}

// Preserve levels at both sides of the splice. Equal timestamps in an
// automation lane represent a discontinuity, such as a jump at a cut.
export function spliceCurve(points:Curve,area:TimeRange,remove:boolean):Curve {
  const {start,end}=area
  const delta=end-start
  if(!points.length||points.at(-1)!.step<start)return points
  const first=afterStep(points,start)
  const last=remove?afterStep(points,end):first
  const before=points.slice(0,first).filter(p=>p.step<start)
  const after=points.slice(last).map(p=>({...p,step:p.step+(remove?-delta:delta)}))
  const at=valueAt(points,start)
  const next=remove?end:start
  const source=points[last-1]
  if(before.length) {
    const previous=before.at(-1)!
    const exact=points[before.length]
    const value=exact?.step===start?exact.value:at
    before.push({step:start,value,shape:'hold'})
    if(previous.shape==='curve'&&exact&&exact.step>start)before[before.length-2]={
      ...previous,tension:(previous.tension??0)*(start-previous.step)/(exact.step-previous.step),
    }
  }
  if(!remove&&!before.length)before.push({step:start,value:at,shape:'hold'})
  const join={...source,step:remove?start:end,value:valueAt(points,next)}
  const toward=points[last]
  if(source?.shape==='curve'&&toward&&source.step<next)
    join.tension=(source.tension??0)*(toward.step-next)/(toward.step-source.step)
  return before.concat(join,after)
}

export function spliceEvents(points:Curve,area:TimeRange,remove:boolean) {
  const {start,end}=area
  const first=points[0],last=points.at(-1)
  if(!first||!last||last.step<start)return points
  // No implicit controller event is issued until the first actual event.
  // A cut entirely before that event must keep that silence intact.
  if(first.step>=(remove?end:start)) {
    const shift=remove?start-end:end-start
    return points.map(point=>({...point,step:Math.max(start,point.step+shift)}))
  }
  if(remove&&first.step>=start&&last.step<end)return []
  return spliceCurve(points,area,remove)
}

export function planTime(p:Project,area:TimeRange,action:TimeAction,scope?:Scope) {
  const remove=action==='delete'
  const {start,end}=area
  const delta=end-start
  if(!(delta>=min&&start>=0&&end<=limit))return 'Choose a shorter time range.'
  const patterns=new Map(p.patterns.map(a=>[a.id,a]))
  const source:Item[]=scope ? patterns.get(scope.pattern)?.notes.filter(n=>n.channel===scope.channel)??[] : playlistItems(p)
  const durations=scope?undefined:clipPeriods(p)
  const next=spliceTime(source,area,action,i=>'pattern' in i?durations!.get(i.pattern)!:1)
  const overflow='This edit would exceed the project length limit.'
  if(next.some(i=>i.start>limit||i.start<0))return overflow
  if(scope) {
    if(p.patterns.reduce((n,a)=>n+a.notes.length,next.length-source.length)>250000)
      return 'This edit would exceed the 250,000-note limit.'
    const clear=new Set(source.map(i=>i.id))
    const pattern=patterns.get(scope.pattern)
    let length=pattern?.length??0
    const events=pattern?.events?.map(lane=>{
      const control=decodeTarget(lane.target)
      if(!(control?.kind==='channel'&&control.id===scope.channel)&&!(scope.event&&matches(lane,scope.event)))return lane
      const points=spliceEvents(lane.points,area,remove)
      length=Math.max(length,points.at(-1)?.step??0)
      return {...lane,points}
    }).filter(lane=>lane.points.length)
    if(length>limit)return overflow
    if(events?.some(a=>a.points.length>50000))return 'This edit would exceed the 50,000-point event limit.'
    return (d:Project)=>{
      updateItems(d,scope.pattern,next,clear)
      if(!events)return
      const row=d.patterns.find(a=>a.id===scope.pattern)!
      if(events.length)row.events=events
      else delete row.events
      if(length>row.length)resizePattern(d,row.id,length)
    }
  }
  if(next.length>100000)return 'This edit would exceed the 100,000-clip limit.'
  const markers=p.markers?.flatMap(m=>{
    if(m.pattern||m.step<start)return [m]
    if(remove&&m.step<end)return []
    return [{...m,step:m.step+(remove?-delta:delta)}]
  })
  if(markers?.some(m=>m.step>limit))return overflow
  const automation=p.automation.map(lane=>lane.clips?lane:{...lane,points:spliceCurve(lane.points,area,remove)})
  if(automation.some(a=>(a.points.at(-1)?.step??0)>limit))return overflow
  if(automation.some(a=>a.points.length>50000))return 'This edit would exceed the 50,000-point lane limit.'
  return (d:Project)=>{
    updateItems(d,null,next,new Set(source.map(i=>i.id)))
    d.markers=markers
    d.automation.forEach((lane,i)=>{if(!lane.clips)lane.points=automation[i]!.points})
  }
}
