import { expandedRack, ghosts, rackPeriods, setRackPoint } from './rackLoops'
import type { LoopPoint, Pattern, Project } from './model'

// Tiny previews should never force expansion of a whole imported score.
// All channels of one pattern share this projection across all its clips.
export function rackPreview(p:Project,a:Pattern,limit:number) {
  if(!a.rackLoop?.enabled)return a
  const periods=rackPeriods(p,a)
  if(!periods.size)return a
  const source=a.notes.filter(n=>n.start<(periods.get(n.channel)??Infinity)-1e-8)
  const repeats=ghosts(p,a,undefined,0,a.length,limit)
  return {...a,rackLoop:undefined,notes:source.concat(repeats)}
}

// An edit which commits playback to a score must never use a decimated
// thumbnail. Expand the referenced patterns once, leaving the rest untouched.
export function expandedPatterns(p:Project,ids:Set<string>) {
  const source=p.patterns.filter(a=>ids.has(a.id))
  const view=source.some(a=>a.rackLoop?.enabled)?expandedRack({...p,patterns:source}).patterns:source
  return new Map(view.map(a=>[a.id,a]))
}

// Setting the first Piano roll loop targets this channel only. The Rack
// can still opt in to the broader step/beat/bar defaults for all rows.
export function setPianoLoop(p:Project,id:string,channel:string,point:LoopPoint) {
  const pattern=p.patterns.find(a=>a.id===id)
  if(!pattern)return
  if(!pattern.rackLoop?.enabled&&point==='off')return
  if(!pattern.rackLoop)pattern.rackLoop={enabled:true,mode:'advanced',points:Object.fromEntries(p.channels.map(c=>[c.id,'off']))}
  setRackPoint(pattern,channel,point)
}
