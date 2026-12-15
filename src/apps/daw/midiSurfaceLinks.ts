import { eventLane, eventLimits, setEventData } from './editorsEvents'
import { placeAutomation } from './editorsPlacement'
import type { TimeRange } from './audioPlan'
import { normalized,targetValue,activeTarget, link, matches, type Binding, type Target } from './automation'
import type { Pattern,Project } from './model'

export type LearnQueue={targets:Target[];pairs:Binding[]}
export function touch(queue:LearnQueue,targets:Target[]) {
  if(queue.pairs.length)return queue
  const next=queue.targets.slice()
  for(const target of targets)if(next.length<128&&!next.some(t=>matches(t,target)))
    next.push({insert:target.insert,target:target.target})
  return next.length===queue.targets.length?queue:{...queue,targets:next}
}
export function pair(queue:LearnQueue,channel:number,cc:number) {
  const target=queue.targets[queue.pairs.length]
  if(!target||queue.pairs.some(x=>x.channel===channel&&x.cc===cc))return queue
  return {...queue,pairs:[...queue.pairs,{...target,channel,cc}]}
}
export function canCommit(p:Project,pairs:Binding[]) {
  if(!pairs.length||pairs.some(t=>!activeTarget(p,t)))return false
  const kept=p.links?.filter(t=>!pairs.some(b=>matches(b,t)||t.channel===b.channel&&t.cc===b.cc)).length??0
  return kept+pairs.length<=1002
}
export function commit(p:Project,pairs:Binding[]) {
  if(!canCommit(p,pairs))return
  // Free every destination and address before adding links. This also makes
  // swaps work correctly when the current project is already at capacity.
  if(p.links)p.links=p.links.filter(t=>!pairs.some(b=>matches(b,t)||t.channel===b.channel&&t.cc===b.cc))
  for(const b of pairs)link(p,b)
}

// Prepare a complete edit first. A project running out of tracks, clip slots
// or event capacity must never get the first half of a controller gesture.
export function automationBatch(p:Project,targets:Target[],range?:TimeRange) {
  const next={...p,automation:p.automation.map(a=>({...a}))}
  let count=0
  for(const target of targets){
    if(!activeTarget(p,target))return 'One of the selected controls is unavailable.'
    const lane=next.automation.find(a=>matches(a,target))
    if(lane&&(!lane.clips||lane.clips.length))continue
    if(!placeAutomation(next,target,range))return 'Free Playlist tracks or automation lanes before placing this group.'
    count++
  }
  return {automation:next.automation,count}
}
export function initPattern(p:Project,pattern:Pattern,targets:Target[]) {
  const copy={...pattern}
  const view={...p,patterns:p.patterns.map(a=>a.id===copy.id?copy:a)}
  for(const target of targets){
    if(!activeTarget(p,target))return 'One of the selected controls is unavailable.'
    const previous=eventLane(copy,target)?.points??[]
    const initial=normalized(target.target,targetValue(p,target))
    const first=previous[0]
    const points=first?.step===0?
      previous.map(n=>n.step===0?{...n,value:initial}:n):[{step:0,value:initial,shape:'hold' as const},...previous]
    const issue=eventLimits(view,copy,target,points)
    if(issue)return issue
    setEventData(view,copy.id,target,points)
  }
  return {events:copy.events}
}
