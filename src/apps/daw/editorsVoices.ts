import type { Note } from './model'
import { endOf } from './editorsTimeline'

export const laneOrder=(a:Note,b:Note)=>a.channel.localeCompare(b.channel)||(a.color??0)-(b.color??0)
export const laneTime=(a:Note,b:Note)=>laneOrder(a,b)||a.start-b.start
export const protectedVoice=(n:Note)=>!!(n.slide||n.muted||!n.velocity)

// A selection is a write mask. Unselected notes can optionally act as
// timing references without being duplicated or replaced by the tool.
export function tieVoices(notes:Note[],context?:Note[]) {
  const byLane=new Map<string,number[]>()
  const lane=(n:Note)=>n.channel+'|'+(n.color??0)
  const add=(n:Note)=>{
    const key=lane(n)
    let starts=byLane.get(key)
    if(!starts)byLane.set(key,starts=[])
    starts.push(n.start)
  }
  for(const n of notes)if(!protectedVoice(n))add(n)
  if(context)for(const n of context)if(!protectedVoice(n)&&byLane.has(lane(n)))add(n)
  for(const starts of byLane.values())starts.sort((a,b)=>a-b)
  return notes.map(n=>{
    if(protectedVoice(n))return n
    const starts=byLane.get(lane(n))!
    let lo=0,hi=starts.length
    while(lo<hi) {
      const i=(lo+hi)>>1
      if(starts[i]!<=n.start+1e-6)lo=i+1
      else hi=i
    }
    const next=starts[lo]
    return next===undefined?n:{...n,length:next-n.start}
  })
}

export type Phrase={start:number;end:number;origin:number;notes:Note[]}
// Sweep each channel and color separately. Every release can change the
// source voicing. Chord sync also restarts the clock at those boundaries.
// Cap expanded references before copying pathological overlapping scores.
export function phrases(notes:Note[],sync:'Block'|'Chord'|'Time') {
  const source=notes.filter(n=>!protectedVoice(n)).sort(laneTime)
  const result:Phrase[]=[]
  let begin=0,budget=1_000_000
  while(begin<source.length) {
    let end=begin+1
    while(end<source.length&&!laneOrder(source[begin]!,source[end]!))end++
    const events=source.slice(begin,end).flatMap(n=>[{time:n.start,n,off:false},{time:endOf(n),n,off:true}])
      .sort((a,b)=>a.time-b.time||Number(b.off)-Number(a.off))
    const active=new Set<Note>()
    let origin=0
    for(let i=0;i<events.length;) {
      const start=events[i]!.time
      while(i<events.length&&events[i]!.time===start) {
        const {off,n}=events[i++]!
        if(off) {
          active.delete(n)
          if(sync==='Chord')origin=start
        } else {
          if(!active.size)origin=start
          active.add(n)
        }
      }
      if(!active.size||i===events.length)continue
      if((budget-=active.size)<0)return null
      result.push({start,end:events[i]!.time,origin,notes:[...active]})
    }
    begin=end
  }
  return result
}
