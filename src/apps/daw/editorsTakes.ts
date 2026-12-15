import { uid, type Clip, type Project } from './model'
import { tempoMap } from './tempo'
import type { TimeRange } from './audioPlan'
import { setTrack } from './editorsTracks'

const min=1e-7
const equal=(a:number,b:number)=>Math.abs(a-b)<min
const end=(c:Clip)=>c.start+c.length
const byTime=(a:Clip,b:Clip)=>a.start-b.start||a.length-b.length
const count=(p:Project)=>p.automation.reduce((n,a)=>n+(a.clips?.length??0),p.clips.length)
export const defaultCompFade=12 // milliseconds
export function ordinary(c:Clip):Clip {
  const copy={...c}
  delete copy.take
  delete copy.takeLane
  return copy
}

// A comp is a row of ordinary playable clips. Sources are retained as
// muted clips, so every pass survives arrangement, undo and score export.
export function arrangeTakes(p:Project,clips:Clip[],preferred?:Clip) {
  if(clips.length<2||clips.length>500||count(p)>=100000||clips.some(c=>!!c.take))return
  const ids=new Set(clips.map(c=>c.id))
  if(ids.size!==clips.length)return
  const printed=preferred&&ids.has(preferred.id)?preferred:undefined
  const longest=Math.max(...clips.map(c=>c.length))
  const current=printed??clips.slice().reverse().find(c=>c.length>=longest*.999)!
  const origin=Math.min(...clips.map(c=>c.start))
  const occupied=new Set(p.mutedTracks)
  for(const clip of p.clips)if(!ids.has(clip.id))occupied.add(clip.track)
  for(const a of p.automation)for(const clip of a.clips??[])occupied.add(clip.track)
  for(const key of Object.keys(p.tracks??{}))occupied.add(+key)
  const track=clips[0]!.track
  occupied.add(track)
  const lanes:number[]=[]
  for(let i=1;i<500&&lanes.length<clips.length;i++) {
    const row=(track+i)%500
    if(!occupied.has(row)&&!p.tracks?.[row+1]?.grouped)lanes.push(row)
  }
  const take=uid()
  const patterns=new Map(p.patterns.map(a=>[a.id,a]))
  if(!p.tracks?.[track])setTrack(p,track,{name:'Comp',color:patterns.get(current.pattern)?.color??'#617e79'})
  setTrack(p,track,{collapsed:false})
  for(let i=0;i<clips.length;i++) {
    const c=clips[i]!
    const lane=lanes[i]
    c.start=origin
    c.take=take
    c.takeLane=i+1
    c.muted=true
    if(c.autoIn){delete c.autoIn;delete c.fadeIn}
    if(c.autoOut){delete c.autoOut;delete c.fadeOut}
    delete c.group
    // If all 500 rows are occupied the source can stay stacked and remains
    // selectable in the take menu. Never shift unrelated clips or automation.
    if(lane!==undefined) {
      c.track=lane
      setTrack(p,lane,{name:'Take '+(i+1),color:patterns.get(c.pattern)?.color??'#617e79',grouped:lane===track+i+1})
    }
  }
  const comp={...current,track,id:uid(),start:origin,muted:false,take,takeLane:0}
  p.clips.push(comp)
  return comp
}

export function takeGroups(clips:Clip[]) {
  const groups=new Map<string,Clip[]>()
  for(const clip of clips)if(clip.take) {
    let list=groups.get(clip.take)
    if(!list)groups.set(clip.take,list=[])
    list.push(clip)
  }
  for(const list of groups.values())list.sort((a,b)=>a.takeLane!-b.takeLane!||byTime(a,b))
  return groups
}

function trim(c:Clip,from:number,to:number,period:number) {
  const copy={...c,start:from,length:to-from}
  if(!equal(c.start,from)) {
    copy.offset=((c.offset??0)+from-c.start)%period
    delete copy.fadeIn
    delete copy.fadeInCurve
    delete copy.autoIn
  }
  if(!equal(end(c),to)) {
    delete copy.fadeOut
    delete copy.fadeOutCurve
    delete copy.autoOut
  }
  if(copy.fadeIn)copy.fadeIn=Math.min(copy.fadeIn,copy.length)
  if(copy.fadeOut)copy.fadeOut=Math.min(copy.fadeOut,copy.length)
  return copy
}

// Auto transitions extend the outgoing clip into the next region. Recover
// the precise edit points first so repeated swipes do not drift or accumulate
// tails. Hand-edited fades are left intact.
function regions(printed:Clip[]) {
  const sorted=printed.map(c=>({...c})).sort(byTime)
  for(let i=1;i<sorted.length;i++) {
    const prev=sorted[i-1]!,next=sorted[i]!
    if(!prev.autoOut||!next.autoIn||!prev.fadeOut||!next.fadeIn||prev.track!==next.track||
      !equal(prev.fadeOut,next.fadeIn)||!equal(end(prev)-prev.fadeOut,next.start)||prev.start>=next.start)continue
    prev.length=next.start-prev.start
    delete prev.fadeOut
    delete prev.autoOut
    delete next.fadeIn
    delete next.autoIn
  }
  return sorted
}

function compFades(p:Project,printed:Clip[],sources:Clip[],milliseconds:number) {
  if(milliseconds<=0||printed.length<2)return
  const clock=tempoMap(p)
  const available=new Map<string,number>()
  for(const c of sources)available.set(c.pattern,Math.max(end(c),available.get(c.pattern)??0))
  for(let i=1;i<printed.length;i++) {
    const left=printed[i-1]!,right=printed[i]!
    if(left.muted||right.muted||left.track!==right.track||left.fadeOut||right.fadeIn||!equal(end(left),right.start))continue
    const step=right.start
    const length=Math.min((available.get(left.pattern)??step)-step,right.length-(right.fadeOut??0),
      clock.step(clock.time(step)+milliseconds*.001)-step,1e6-left.length)
    if(length<min)continue
    left.fadeOut=right.fadeIn=length
    left.autoOut=right.autoIn=true
    left.length+=length
  }
}

type Plan={next:Clip[];apply:(d:Project)=>void}
// Compute the entire edit against one immutable snapshot. Committing once
// on pointer-up gives a single undo and prevents audition during a partial
// edit. Existing offsets are carried through each boundary.
export function compPlan(p:Project,source:Clip,range?:TimeRange,milliseconds=defaultCompFade):Plan|string {
  if(!source.take||!source.takeLane)return 'Choose a source take below the comp.'
  const group=p.clips.filter(c=>c.take===source.take)
  const sources=group.filter(c=>c.takeLane)
  const takes=regions(group.filter(c=>!c.takeLane))
  const channels=new Map(p.patterns.map(a=>[a.id,a.length]))
  if(!sources.some(c=>c.id===source.id))return 'This take is no longer available.'
  const from=Math.max(source.start,range?.start??0)
  const to=Math.min(end(source),range?.end??Infinity)
  if(to-from<min)return 'The selected time range does not intersect this take.'
  if(from>1e6||to>1e6)return 'Move the selection earlier in the Playlist.'
  let row=takes[0]?.track
  if(row===undefined) {
    row=sources.reduce((min,c)=>Math.min(min,c.track),499)
    while(row>0&&p.tracks?.[row]?.grouped)row--
  }
  const pieces:Clip[]=[]
  const cycle=(c:Clip)=>channels.get(c.pattern)??1
  for(const c of takes) {
    if(end(c)<=from+min||c.start>=to-min){pieces.push(c);continue}
    const left=from-c.start>=min
    if(left)pieces.push(trim(c,c.start,from,cycle(c)))
    if(end(c)-to>=min)pieces.push({...trim(c,to,end(c),cycle(c)),id:left?uid():c.id})
  }
  pieces.push({...trim(source,from,to,cycle(source)),muted:false,id:uid(),track:row,takeLane:0})
  const next:Clip[]=[]
  for(const c of pieces.sort(byTime)) {
    const last=next.at(-1)
    if(last&&equal(end(last),c.start)&&c.track===last.track&&last.pattern===c.pattern&&
       !last.fadeOut&&!c.fadeIn&&!!last.muted===!!c.muted&&(last.gain??1)===(c.gain??1)&&
       equal(((last.offset??0)+last.length)%cycle(last),(c.offset??0)%cycle(c))) {
      last.length+=c.length
      last.fadeOut=c.fadeOut
      last.fadeOutCurve=c.fadeOutCurve
      last.autoOut=c.autoOut
    } else next.push(c)
  }
  if(next.length-takes.length+count(p)>100000)return 'The Playlist can hold 100,000 clips.'
  compFades(p,next,sources,milliseconds)
  return {next,apply(d){
    d.clips=d.clips.filter(c=>c.take!==source.take||!!c.takeLane)
    for(const c of d.clips)if(c.take===source.take)c.muted=true
    d.clips.push(...next)
  }}
}

export function detachTakes(p:Project,id:string) {
  p.clips=p.clips.map(c=>c.take===id?ordinary(c):c)
}

export function selectedTakes(clips:Clip[],ids:Set<string>,audio:Map<string,unknown>) {
  if(ids.size<2||ids.size>500)return []
  const rows=clips.filter(c=>ids.has(c.id)&&!c.take&&audio.has(c.pattern)).sort((a,b)=>a.track-b.track||byTime(a,b))
  return rows.length===ids.size?rows:[]
}
