import { setLinkedMute } from './editorsLinks'
import { clamp, type Project } from './model'

type Track=NonNullable<Project['tracks']>[number]
export function setTrack(draft:Project,row:number,changes:Partial<Track>) {
  if(row<0||row>499)return
  const tracks=draft.tracks??={}
  const track=tracks[row]??{name:'Track '+(row+1),color:'#53616c'}
  tracks[row]={...track,...changes}
}

export function trackGroup(project:Project,row:number) {
  let first=row,end=row+1
  while(first>0&&project.tracks?.[first]?.grouped)first--
  while(end<500&&project.tracks?.[end]?.grouped)end++
  return Array.from({length:end-first},(_,i)=>i+first)
}

// Height values originally represented pixels. Retain the appearance of
// existing projects. A new unlocked size is a ratio of the 48-pixel unit
// shared with FL track metadata, so zooming keeps relative lane sizes.
export function trackHeight(track:Track|undefined,unit:number){
  if(!track?.height)return unit
  return track.heightLock===false?clamp(Math.round(track.height*unit/48),16,180):track.height
}
export function fixedHeight(track:Track|undefined){
  return !!track?.height&&track.heightLock!==false
}
export function resizeTrack(d:Project,row:number,height:number,unit:number,fixed:boolean){
  setTrack(d,row,{height:clamp(Math.round(fixed?height:height*48/unit),16,180),heightLock:fixed})
}
export function resetTrackSize(d:Project,row:number){
  if(d.tracks?.[row])setTrack(d,row,{height:undefined,heightLock:undefined})
}
export function groupTrack(d:Project,row:number){
  if(row<=0||row>=500)return
  const grouped=!d.tracks?.[row]?.grouped
  const parent=trackGroup(d,row-1)[0]!
  const color=d.tracks?.[parent]?.color??'#53616c'
  const linked=d.tracks?.[row]?.mode||d.tracks?.[parent]?.mode
  setTrack(d,row,{grouped,...(grouped&&linked?{color}:{})})
}

export type SoloState={before:number[];active:number[]}
function sameMute(a:number[],b:number[]){
  return a.length===b.length&&a.every((x,i)=>x===b[i])
}

export function planMute(p:Project,row:number,solo:boolean,withGroup=false,selection?:Set<number>,last?:SoloState){
  const rows=withGroup?trackGroup(p,row):selection?.has(row)?Array.from(selection):[row]
  const free=(i:number)=>i>=0&&i<500&&!p.tracks?.[i]?.muteLock
  const target=new Set(rows.filter(free))
  if(!target.size||!free(row)&&!withGroup)return
  const muted=new Set(p.mutedTracks)
  if(solo){
    // Retain the previous mix while moving solo between rows. Only restore
    // when the current state matches the last solo action (including undo).
    const all=Array.from({length:500},(_,i)=>i)
    const only=all.every(i=>!free(i)||muted.has(i)!==target.has(i))
    const restore=last&&sameMute(last.active,p.mutedTracks)?last.before:undefined
    const original=new Set(restore)
    const active=all.filter(i=>!free(i)?muted.has(i):only?original.has(i):!target.has(i))
    return {apply:(d:Project)=>{d.mutedTracks=active.slice()},memory:only?undefined:{active,before:restore??p.mutedTracks.slice()}}
  }
  const mute=!muted.has(row)
  for(const i of target)if(mute)muted.add(i);else muted.delete(i)
  return {apply:(d:Project)=>{
    d.mutedTracks=[...muted]
    for(const i of target)setLinkedMute(d,i,mute)
  },memory:undefined}
}
export function toggleTrack(d:Project,row:number,solo:boolean,withGroup=false) {
  planMute(d,row,solo,withGroup)?.apply(d)
}

// Keep logical track numbers stable for clips, recording and audio drops.
// Folded tracks have zero height, with their old sizes retained in the project.
export function rowLayout(tracks:Project['tracks'],unit:number,piano:boolean) {
  const count=piano?128:500
  const offsets=new Float64Array(count+1)
  const visible:number[]=[]
  let folded=false
  for(let i=0;i<count;i++) {
    const track=piano?undefined:tracks?.[i]
    const child=!!i&&track?.grouped
    const height=child&&folded?0:trackHeight(track,unit)
    if(!child)folded=!!track?.collapsed
    if(height)visible.push(i)
    offsets[i+1]=offsets[i]!+height
  }
  const total=offsets[count]!
  const top=(i:number)=>offsets[i]??total
  const size=(i:number)=>top(i+1)-top(i)
  const at=(y:number)=>{
    let low=0,high=visible.length
    while(low+1<high) {
      const mid=(low+high)>>>1
      if(top(visible[mid]!)<=y)low=mid
      else high=mid
    }
    return visible[low]!
  }
  const move=(i:number,delta:number)=>{
    const index=visible.indexOf(i)
    return index<0 ? i : visible[clamp(index+delta,0,visible.length-1)]!
  }
  return {at,top,size,total,move}
}
