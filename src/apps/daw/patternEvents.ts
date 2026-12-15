import type { Automation, AutomationPlacement, Mode, Project } from './model'

// A read-only view, never written to disk or attached to undo history. Keep
// the original clip list for duration, note dispatch and arm/mute handling.
// The symbol survives the shallow copies made for stems and native inserts.
const scope=Symbol('pattern event playback')
type Playback=Project&{[scope]?:Mode}
const cache=new WeakMap<Project,{song?:Playback;pattern?:{id:string;view:Playback}}>()
const periods=new WeakMap<AutomationPlacement,number>()
export const eventPeriod=(clip:AutomationPlacement)=>periods.get(clip)
export const usesAutomation=(p:Playback,mode:Mode)=>mode==='song'||p[scope]==='pattern'
const key=(a:Automation)=>a.insert+'|'+a.target

export function performanceProject(p:Playback,mode:Mode,patternId?:string):Project {
  if(p[scope]||mode==='pattern'&&!patternId)return p
  let saved=cache.get(p)
  if(!saved){saved={};cache.set(p,saved)}
  if(mode==='pattern') {
    if(saved.pattern?.id===patternId&&saved.pattern)return saved.pattern.view
    const selected=p.patterns.find(pat=>pat.id===patternId)??p.patterns[0]
    const events=selected?.events
    if(!selected||!events?.length)return p
    const view:Playback={...p,[scope]:mode,automation:events.filter(a=>a.points.length).map(lane=>{
      const first=lane.points[0]!.step
      if(!first)return lane
      // A delayed first event starts from the current knob position.
      const clip={id:lane.id,start:0,track:0,length:selected.length,points:lane.points}
      periods.set(clip,selected.length)
      return {...lane,clips:[clip]}
    }),mutedTracks:[]}
    saved.pattern={id:selected.id,view}
    return view
  }
  if(saved.song)return saved.song
  if(!p.patterns.some(pat=>pat.events?.length))return saved.song=p
  const byId=new Map(p.patterns.map(a=>[a.id,a]))
  const muted=new Set(p.mutedTracks)
  const order=p.automation.slice()
  const original=new Map(order.map((a,i)=>[key(a),i]))
  const pending=new Map<string,AutomationPlacement[]>()
  let count=0
  for(const c of p.clips) {
    if(c.muted||muted.has(c.track))continue
    const pattern=byId.get(c.pattern)
    if(!pattern?.events?.length)continue
    const offset=p.triggerPatterns?c.offset??0:(c.offset??0)%pattern.length
    const length=p.triggerPatterns?Math.min(c.length,pattern.length-offset):c.length
    if(length<=0)continue
    for(const lane of pattern.events) {
      if(!lane.points.length)continue
      const id=key(lane)
      let clips=pending.get(id)
      if(!clips) {
        const i=original.get(id)
        const current=i===undefined?undefined:order[i]
        // A continuous Playlist envelope controls the entire song. Placed
        // automation clips override pattern events only within their bounds.
        if(current&&!current.clips&&current.points.length)continue
        clips=current?.clips?.slice()??[]
        pending.set(id,clips)
        if(i===undefined)order.push({...lane,points:[],clips})
        else order[i]={...current!,clips}
      }
      if(++count>250000)throw new Error('Reduce the number of overlapping pattern event lanes before playing.')
      const clip:AutomationPlacement={id:c.id,track:c.track,start:c.start,length,offset,points:lane.points}
      periods.set(clip,pattern.length)
      clips.push(clip)
    }
  }
  return saved.song=pending.size?{...p,[scope]:mode,automation:order}:p
}
