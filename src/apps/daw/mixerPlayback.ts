import { canGate, projectedPoints } from './automation'
import { isSend } from './audioRouting'
import { valueAt } from './curve'
import type { Automation, Channel, Mode, Project } from './model'
import { usesAutomation } from './patternEvents'

// A Channel Rack mute tests the key at the trigger. It does not interrupt
// voices already in flight. Preserve muted flags for undo, previews and
// unplaced automation. Project pattern events before collecting these.
export function channelGates(p:Project,mode:Mode){
  const out=new Map<string,{points?:Automation['points'];controller?:number}>()
  const byId=new Map(p.channels.filter(canGate).map(c=>[c.id,c]))
  function find(t:{target:string;insert:number}){
    if(!t.target.startsWith('ch:')||!t.target.endsWith(':enabled'))return
    const ch=byId.get(t.target.slice(3,-8))
    if(ch?.insert===t.insert)return ch.id
  }
  let count=0
  if(usesAutomation(p,mode))for(const lane of p.automation){
    const id=find(lane)
    if(!id)continue
    const points=projectedPoints(p,lane)
    count+=points.length
    if(count>1_000_000)throw new Error('Thin the Channel Rack automation before playing.')
    if(points.length)out.set(id,{points})
  }
  for(const link of p.controllers??[]){
    const id=find(link)
    if(id&&!out.has(id))out.set(id,{})
  }
  return out
}

export function triggerEnabled(gates:ReturnType<typeof channelGates>,ch:Channel,onset:number) {
  const gate=gates.get(ch.id)
  if(gate?.controller!==undefined)return gate.controller>=.5
  return gate?.points?valueAt(gate.points,onset)>=.5:!ch.muted
}

// A zero-send may be a detector, or it may fade into the arrangement.
// Inspect each lane once for the selected time span. Internal controllers
// receive their signal during rendering, so retain any buses they feed.
export function sendAudibility(p:Project,mode:Mode,span:{start:number;end:number},blocked:Set<string>) {
  const moving=new Map<string,boolean>()
  let count=0
  if(usesAutomation(p,mode))for(const lane of p.automation) {
    if(!isSend(lane.target))continue
    const points=projectedPoints(p,lane)
    if(!points.length)continue
    count+=points.length
    if(count>1_000_000)throw new Error('Simplify mixer send automation before exporting.')
    const {start,end}=span
    const heard=valueAt(points,start)>0||valueAt(points,end-Math.min(1e-7,(end-start)/2))>0||
      points.some(pt=>pt.value>0&&pt.step>start&&pt.step<end)
    moving.set(lane.insert+'>'+lane.target.slice(5),heard)
  }
  for(const t of p.controllers??[])if(isSend(t.target))
    moving.set(t.insert+'>'+t.target.slice(5),true)
  return (from:number,edge:{insert:number;amount:number})=>{
    const key=from+'>'+edge.insert
    return !blocked.has(key)&&(moving.get(key)??edge.amount>0)
  }
}
