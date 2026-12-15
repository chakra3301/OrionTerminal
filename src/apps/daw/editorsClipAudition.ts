import type { Clip, Pattern, Project } from './model'
import type { TimeRange } from './audioPlan'

const end=(c:Clip)=>c.start+c.length
export type Audition={id:string;project:Project;pattern:string;area:TimeRange;mode:'song'|'pattern'}

export function sourceAudition(p:Project,pattern:Pattern):Audition {
  return {id:pattern.id,project:p,pattern:pattern.id,area:{start:0,end:pattern.length},mode:'pattern'}
}

// Use the production transport on a view of the arrangement. Retain the
// original timing and offsets, mixer, automation, velocities and clip fades.
// A muted take is intentionally audible when explicitly previewed.
export function songAudition(p:Project,clip:Clip,clips:Clip[],range?:TimeRange,at?:number):Audition|undefined {
  if(!clips.length)return
  let start=Infinity,finish=0
  const tracks=new Set<number>()
  for(const c of clips) {
    start=Math.min(start,c.start)
    finish=Math.max(finish,end(c))
    tracks.add(c.track)
  }
  if(at!==undefined)start=Math.max(start,Math.min(at,finish-1/24))
  else if(range&&range.start<finish&&range.end>start) {
    start=Math.max(start,range.start)
    finish=Math.min(finish,range.end)
  }
  return {
    id:clip.id,mode:'song',pattern:clip.pattern,area:{start,end:finish},
    project:{...p,clips:clips.map(c=>({...c,muted:false})),mutedTracks:p.mutedTracks.filter(n=>!tracks.has(n))},
  }
}

// Audition both sides of a transition with one beat of context. Limit to
// the closest actual overlap, never an unrelated muted take in the stack.
export function overlapAudition(p:Project,clip:Clip,audio:Map<string,unknown>,beat:number) {
  if(!audio.has(clip.pattern))return
  const start=clip.start,finish=end(clip)
  const touched=p.clips.filter(c=>c.id!==clip.id&&!c.muted&&c.track===clip.track&&
    audio.has(c.pattern)&&c.start<finish&&end(c)>start)
  if(!touched.length)return
  const clips=[clip,...touched]
  let left=finish,right=start
  for(const c of touched) {
    left=Math.min(left,Math.max(start,c.start))
    right=Math.max(right,Math.min(finish,end(c)))
  }
  return songAudition(p,clip,clips,{start:left-beat,end:right+beat})
}
