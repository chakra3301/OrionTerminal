import { clamp, uid, type Channel, type Project } from './model'
import { endOf, type Item } from './editorsTimeline'
import { copyPattern } from './project'
import { audioSources } from './editorsSources'
import { canCopyAudio, copyAudio } from './editorsAudio'
import { pointCount, uniquePlacements } from './editorsPlacement'

export function neighbor(channels:Channel[],current:string,delta:number,allowed?:Set<string>) {
  const count=channels.length
  let i=channels.findIndex(c=>c.id===current)
  for(let n=0;n<count;n++) {
    i=(i+delta+count)%count
    const channel=channels[i]!
    if(!allowed||allowed.has(channel.id))return channel.id
  }
  return current
}

export function timeSpan(items:Item[]) {
  let start=Infinity,end=0
  for(const i of items) {
    start=Math.min(start,i.start)
    end=Math.max(end,endOf(i))
  }
  return start<end?{start,end}:undefined
}

// One selection-width to either side, preserving fractional boundaries
// and clipping the last selection to the available score.
export function adjacentRange(range:{start:number;end:number},length:number,direction:number) {
  const span=Math.min(length,range.end-range.start)
  const start=clamp(range.start+Math.sign(direction)*span,0,length-span)
  return {start,end:Math.min(length,start+span)}
}

export function rotateItems(items:Item[],delta:number,start:number,end:number) {
  const span=end-start
  return items.map(i=>i.start<start||i.start>=end?i:{
    ...i,start:clamp(start+((i.start-start+delta)%span+span)%span,0,1_000_000),
  })
}

// A unique copy for each selected clip makes each instance independently editable.
export function uniqueClips(p:Project,ids:Set<string>,copies?:Map<string,string>) {
  const patterns=new Map(p.patterns.map(a=>[a.id,a]))
  const clips=p.clips.filter(c=>ids.has(c.id)&&patterns.has(c.pattern))
  let extra=0,placed=false
  for(const a of p.automation)for(const c of a.clips??[])if(ids.has(c.id)){
    placed=true
    if(!c.points)extra+=a.points.length
    else if(copies)extra+=c.points.length
  }
  if(extra&&pointCount(p)+extra>1_000_000)return 'The copies would exceed the 1,000,000-point limit.'
  if(!clips.length&&!placed)return
  if(clips.length+p.patterns.length>1024)return 'A project can hold 1,024 patterns.'
  const size=p.patterns.reduce((n,a)=>n+a.notes.length,0)
  if(clips.reduce((n,c)=>n+patterns.get(c.pattern)!.notes.length,size)>250000)
    return 'The copies would exceed the 250,000-note limit.'
  const audio=audioSources(p)
  const sources=clips.flatMap(c=>audio.get(c.pattern)??[])
  const error=canCopyAudio(p,sources)
  if(error)return error
  const output=(id:string)=>copies?.get(id)??id
  const plan=new Map(clips.map(c=>[output(c.id),uid()]))
  const id=clips[0]?plan.get(output(clips[0].id)):undefined
  return {id,apply(d:Project) {
    if(placed)uniquePlacements(d,copies?new Set(copies.values()):ids)
    const names=new Set(d.patterns.map(p=>p.name))
    for(const clip of d.clips) {
      const id=plan.get(clip.id)
      if(!id)continue
      const origin=patterns.get(clip.pattern)!
      const sample=audio.get(origin.id)
      if(sample) {
        copyAudio(d,origin,sample,id,clip)
        names.add(d.patterns.at(-1)!.name)
        continue
      }
      const copy=copyPattern(d,origin,undefined,id)
      const base=origin.name.replace(/ #\d+$/,'').slice(0,152)
      let number=2
      while(names.has(base+' #'+number))number++
      copy.name=base+' #'+number
      names.add(copy.name)
      clip.pattern=id
    }
  }}
}

export function withGroups(hits:Item[],all:Item[]) {
  const groups=new Set(hits.map(i=>i.group).filter(Boolean))
  if(!groups.size)return hits
  const ids=new Set(hits.map(i=>i.id))
  return all.filter(i=>ids.has(i.id)||groups.has(i.group))
}

// The time selection sets the period independently of the selected notes
// or clips. It can be anywhere, even in an empty section of the timeline.
export function repeatItems(items:Item[],period?:{start:number;end:number}){
  const span=period&&period.end>period.start?period:timeSpan(items)
  return span?duplicateItems(items,span.end-span.start):[]
}

export function duplicateItems(items:Item[],offset=0,channel?:string) {
  const groups=new Map<string,string>()
  const takes=new Map<string,string>()
  const sources=new Set<string>()
  for(const item of items)if('pattern' in item&&item.take&&item.takeLane)sources.add(item.take)
  if(sources.size)for(const item of items)
    if('pattern' in item&&item.take&&item.takeLane===0&&sources.has(item.take)&&!takes.has(item.take))takes.set(item.take,uid())
  return items.map(item=>{
    if(item.group&&!groups.has(item.group))groups.set(item.group,uid())
    const next={...item,id:uid(),start:Math.max(0,item.start+offset)}
    if(next.group)next.group=groups.get(next.group)
    if('pattern' in next&&next.take) {
      next.take=takes.get(next.take)
      if(!next.take)delete next.takeLane
    }
    if('pitch' in next&&channel)next.channel=channel
    return next
  })
}
