import { matches, chTarget, normalized, targetValue, targets, type Target } from './automation'
import { projectAutomation } from './automationClips'
import type { TimeRange } from './audioPlan'
import { afterStep, valueAt, type Curve } from './curve'
import { clamp, uid, type Automation, type Channel, type Pattern, type Project } from './model'
import { resizePattern } from './project'
import { freeTrack, placementCount, pointCount } from './editorsPlacement'
import { replaceWindow } from './editorsLfo'
import { spliceEvents } from './editorsTime'
import { scaleLevel, type Curve as LevelCurve } from './routingVfx'

export type EventTool='Draw'|'Paint'|'Line'|'Erase'|'Interpolate'|'Select'|'Edit'
export type EventInfo=Target&{name:string;initial:number;center:boolean}
export type EventSelection={points:Curve;length:number}
// Deliberately separate from the note and clip clipboards. Only a copied
// curve crosses editors, never a reference to its original destination.
export const eventClipboard:{current?:EventSelection}={}
export type EventSnap='main'|'line'|'cell'|number

// Cell and line share a zoom-dependent grid. Cell edits use the start of
// the containing cell, while line edits land on the closest divider.
export function eventSnap(snap:EventSnap,main:number,px:number,beat:number,bar:number) {
  if(typeof snap==='number')return snap
  if(snap==='main')return main
  for(const unit of [.125,.25,.5,1,beat,bar])if(unit<=bar&&unit*px>=8)return unit
  return bar*2**Math.max(0,Math.ceil(Math.log2(8/(bar*px))))
}
export const eventId=(t:Target)=>t.insert+'|'+t.target
export const eventLane=(p:Pattern,target:Target)=>p.events?.find(lane=>matches(lane,target))
export function currentTarget(pattern:Pattern,channel?:Channel):Target {
  return pattern.events?.[0]??(channel?{insert:channel.insert,target:chTarget(channel.id,'volume')}:{insert:0,target:'volume'})
}
export function eventTargets(p:Project,insert:number,pattern?:Pattern):EventInfo[] {
  return targets(p,insert,pattern).map(t=>({...t,insert}))
}
// Opening a channel control should not enumerate the parameters of every
// plugin on the same mixer insert or create a lane until the first gesture.
export function pianoEvents(p:Project,channel:Channel):EventInfo[] {
  return ([
    ['volume','Volume',false],['pan','Pan',true],['bend','Pitch',true],
    ['cutoff','Cutoff',false],['multiplier','Level',true],
  ] as const).map(([key,name,center])=>{
    const spec={insert:channel.insert,target:chTarget(channel.id,key)}
    const initial=normalized(spec.target,targetValue(p,spec))
    return {...spec,name:channel.name+' · '+name,center,initial}
  })
}
export function usedTargets(p:Project,pattern:Pattern) {
  const byInsert=new Map<number,Map<string,EventInfo>>()
  const list:EventInfo[]=[]
  for(const lane of pattern.events??[]) {
    if(!byInsert.has(lane.insert))byInsert.set(lane.insert,new Map(eventTargets(p,lane.insert,pattern).map(t=>[t.target,t])))
    const spec=byInsert.get(lane.insert)!.get(lane.target)
    if(spec)list.push(spec)
  }
  return list
}
export function eventValue(points:Curve,step:number,initial:number) {
  return points[0]&&step>=points[0].step?valueAt(points,step):initial
}

// Project the controller traces into a single bounded SVG fill. Sample
// each lane from its first event, retaining short peaks between bins.
export function eventPreview(pattern:Pattern) {
  const lanes=pattern.events
  if(!lanes?.length)return ''
  const steps=96
  const values=new Float32Array(steps+1)
  const length=pattern.length
  let first=Infinity
  for(const {points} of lanes) {
    if(!points[0])continue
    first=Math.min(first,points[0].step)
    for(let i=Math.ceil(points[0].step/length*steps);i<=steps;i++) {
      const value=valueAt(points,i*length/steps)
      values[i]=Math.max(values[i]!,value)
    }
    for(const n of points) {
      const i=Math.round(n.step/length*steps)
      if(i>=0&&i<=steps)values[i]=Math.max(values[i]!,n.value)
    }
  }
  if(first>=length)return ''
  const y=(i:number)=>93-Math.round(values[i]!*90)
  let index=Math.round(first/length*steps)
  let path='M'+first+' 100V'+y(index)
  while(++index<steps) {
    if(y(index-1)===y(index)&&y(index)===y(index+1))continue
    path+='L'+Number((index*length/steps).toFixed(5))+' '+y(index)
  }
  return path+'L'+length+' '+y(steps)+'V100Z'
}
export function eventLimits(p:Project,pattern:Pattern,target:Target,points:Curve) {
  if(!points.length)return
  if(points.length>50000)return 'Shorten this edit or reduce the number of events below 50,000.'
  const current=eventLane(pattern,target)
  if(!current&&(pattern.events?.length??0)>=1024)return 'This pattern has reached its event lane limit.'
  if(!current&&p.patterns.reduce((n,a)=>n+(a.events?.length??0),0)>=4096)return 'The project has reached its event lane limit.'
  const count=p.patterns.reduce((n,row)=>n+(row.events??[]).reduce((m,a)=>m+a.points.length,0),0)
  if(points.length+count-(current?.points.length??0)>1000000)return 'The project has reached its event limit.'
}
export function setEventData(d:Project,patternId:string,t:Target,points:Curve,length?:number) {
  const pattern=d.patterns.find(p=>p.id===patternId)
  if(!pattern||points.length>50000)return
  if(length&&length>pattern.length)resizePattern(d,patternId,length)
  const next=points.filter(n=>n.step>=0&&n.step<=pattern.length)
  if(!next.length) {
    const lanes=pattern.events?.filter(a=>!matches(a,t))
    if(lanes?.length)pattern.events=lanes
    else delete pattern.events
    return
  }
  pattern.events=eventLane(pattern,t)?pattern.events!.map(a=>matches(a,t)?{...a,points:next}:a):
    [...pattern.events??[],{id:uid(),insert:t.insert,target:t.target,points:next}]
}

export function eventRange(a:number,b:number,step:number,length:number):TimeRange {
  const low=Math.min(a,b),high=Math.max(a,b)
  const start=clamp(low,0,Math.max(0,length-Math.min(length,step)))
  return {start,end:Math.min(length,Math.max(start+step,high))}
}
export function eventSlice(p:Project,points:Curve,area:TimeRange,initial:number):EventSelection {
  const length=area.end-area.start
  const source=withBaseline(points,initial)
  const result=projectAutomation({...p,mutedTracks:[]},{insert:0,id:'slice',target:'volume',points:source,
    clips:[{id:'selection',track:0,start:0,offset:area.start,length}]},initial)
  return {length,points:result}
}
export function withBaseline(points:Curve,initial:number):Curve {
  return !points[0]||points[0].step>0?[{step:0,value:initial,shape:'hold'},...points]:points
}
export function replaceEvents(p:Project,points:Curve,area:TimeRange,fresh:Curve,initial:number) {
  const source=withBaseline(points,initial)
  const lane:Automation={id:'edit',insert:0,target:'volume',points:source}
  return replaceWindow(p,lane,area,fresh,initial)
}

export function pasteEvents(p:Project,points:Curve,source:EventSelection,at:number,initial:number,insert=false) {
  const range={start:at,end:at+source.length}
  if(!Number.isFinite(range.end)||range.start<0||range.start>=range.end||range.end>1e6)
    return 'The pasted events exceed the pattern length limit.'
  const base=insert?shiftEvents(points,range,true):points
  const shifted=source.points.map(n=>({...n,step:clamp(n.step+at,at,range.end)}))
  const result=replaceEvents(p,base,range,shifted,initial)
  const length=Math.max(range.end,result.at(-1)?.step??0)
  if(length>1e6)return 'The pasted events exceed the pattern length limit.'
  return {points:result,range,length}
}

// Join an edit to existing data at the nearest unchanged event. One tick
// before the first new event, preserve the old curve instead of allowing
// its previous point to ramp all the way to the new level.
export function drawEvents(base:Curve,points:Curve,initial:number) {
  const from=points[0]?.step,last=points.at(-1)?.step
  if(from===undefined||last===undefined)return base
  const before=base.slice(0,afterStep(base,from-1e-8))
  const prev=before.at(-1)
  if(!prev&&from>0)before.push({step:0,value:initial,shape:'hold'})
  else if(prev&&prev.shape!=='hold') {
    const next=base[before.length]
    if(next&&next.step>from)before.push({step:from,value:valueAt(base,from)})
    else if(next&&next.step===from)before.push({step:from,value:next.value})
    else before[before.length-1]={...prev,shape:'hold'}
  }
  return before.concat(points,base.slice(afterStep(base,last+1e-8)))
}

export function eraseEvents(points:Curve,area:TimeRange,length:number,initial:number) {
  if(area.start<=0&&area.end>=length)return []
  const before=points.filter(n=>n.step<area.start)
  const after=points.filter(n=>n.step>=area.end)
  if(!before.length&&!after.length)return []
  const held=eventValue(points,area.start,initial)
  if(area.start===0)before.push({step:0,value:initial,shape:'hold'})
  else before.push({step:area.start,value:held,shape:'hold'})
  return before.concat(after)
}
export function interpolateEvents(points:Curve,area:TimeRange,initial:number,smooth=false) {
  return drawEvents(points,[
    {step:area.start,value:eventValue(points,area.start,initial),shape:smooth?'smooth':'linear'},
    {step:area.end,value:eventValue(points,area.end,initial),shape:points[afterStep(points,area.end)-1]?.shape},
  ],initial)
}
export function scaleEvents(p:Project,points:Curve,settings:LevelCurve,initial:number,area?:TimeRange) {
  if(!points.length)return points
  const source=area?eventSlice(p,points,area,initial).points:points
  const next=source.map(n=>({...n,step:n.step+(area?.start??0),value:scaleLevel(n.value,settings)}))
  return area?replaceEvents(p,points,area,next,initial):next
}
export function smoothEvents(points:Curve,area?:TimeRange) {
  return points.map((point,i)=>{
    if(area&&(point.step<area.start||point.step>area.end))return point
    const a=points[i-1],b=points[i+1]
    if(!a||!b||b.step===a.step)return {...point,shape:'smooth' as const}
    const t=(point.step-a.step)/(b.step-a.step)
    return {...point,value:(point.value+a.value*(1-t)+b.value*t)/2,shape:'smooth' as const,tension:0}
  })
}
export function shiftEvents(points:Curve,area:TimeRange,insert:boolean) {
  return spliceEvents(points,area,!insert)
}
export function simplifyEvents(points:Curve,tolerance:number) {
  if(!tolerance||points.length<=2)return points
  const result=[points[0]!]
  for(let j=1;j+1<points.length;j++) {
    const a=result.at(-1)!,b=points[j]!,c=points[j+1]!
    if(b.step<=a.step||c.step<=b.step||b.shape&&b.shape!=='linear'||a.shape&&a.shape!=='linear'||
      Math.abs(b.value-a.value-(c.value-a.value)*(b.step-a.step)/(c.step-a.step))>tolerance)result.push(b)
  }
  result.push(points.at(-1)!)
  return result
}

type Conversion={anchor:'clips'|number;remove:boolean;span?:TimeRange;tolerance:number}
export function eventClips(p:Project,pattern:Pattern,t:EventInfo,opts:Conversion) {
  const events=eventLane(pattern,t)
  if(!events?.points.length)return 'There are no events to convert.'
  const current=p.automation.find(a=>matches(a,t))
  if(current&&!current.clips)return 'A continuous lane controls this parameter. Place it in the Playlist first.'
  if(!current&&p.automation.length>=1024)return 'The Playlist already has 1,024 automation lanes.'
  const track=freeTrack(p)
  if(track===undefined)return 'Free a Playlist track for the new automation.'
  const area=opts.span??{start:0,end:pattern.length}
  const cut=eventSlice(p,events.points,area,t.initial)
  const points=simplifyEvents(cut.points,opts.tolerance)
  if(points.length>50000)return 'Reduce the number of points below 50,000.'
  const clips:NonNullable<Automation['clips']>=[]
  const room=100000-placementCount(p)
  if(typeof opts.anchor==='number') {
    if(!room||opts.anchor+cut.length>1e6)return 'The Playlist has no space at this position.'
    clips.push({id:uid(),track,start:opts.anchor,length:cut.length})
  } else {
    if(area.end<=Math.max(area.start,events.points[0]!.step)+1e-7)
      return 'This selection ends before the first event. Choose a later time range.'
    for(const clip of p.clips)if(clip.pattern===pattern.id) {
      const phase=p.triggerPatterns?clip.offset??0:(clip.offset??0)%pattern.length
      const stop=clip.start+clip.length-1e-8
      for(let at=clip.start-phase;at<stop;at=p.triggerPatterns?stop:at+pattern.length) {
        const start=Math.max(clip.start,at+area.start,at+events.points[0]!.step)
        const end=Math.min(clip.start+clip.length,at+area.end)
        if(end-start<1e-7)continue
        if(clips.length>=room||end>1e6)return 'The converted clips exceed the Playlist limits.'
        clips.push({id:uid(),track,start,length:end-start,offset:Math.max(0,start-at-area.start),muted:clip.muted||p.mutedTracks.includes(clip.track)})
      }
    }
    if(!clips.length)return 'This pattern has no clips covering this selection. Choose the song start or playhead.'
  }
  if(pointCount(p)+points.length*(current?clips.length:1)>1e6)return 'The converted events exceed the automation point limit.'
  return {count:clips.length,points:points.length,track,apply(d:Project) {
    const existing=d.automation.find(a=>matches(a,t))
    if(existing?.clips) {
      for(const clip of clips)existing.clips.push({...clip,points:points.map(n=>({...n}))})
    } else if(!existing)d.automation.push({id:uid(),insert:t.insert,target:t.target,points,clips})
    if(opts.remove)setEventData(d,pattern.id,t,eraseEvents(events.points,area,pattern.length,t.initial))
  }}
}
