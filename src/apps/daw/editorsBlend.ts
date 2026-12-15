import { uid, type Arrangement, type Automation, type Project } from './model'
import { matches } from './automation'
import { detachTrack } from './editorsLinks'
import { placementCount, playlistItems, pointCount, type PlaylistItem } from './editorsPlacement'
import { duplicateItems } from './editorsSelection'
import { planTime } from './editorsTime'

export type Blend={
  mode:'merge'|'insert'|'replace'
  position:'start'|'current'|'end'
  below:boolean
  automation:boolean
  markers:boolean
}

export const defaultBlend:Blend={mode:'merge',position:'end',below:false,automation:true,markers:true}
type Song=Pick<Arrangement,'clips'|'automation'|'tracks'|'mutedTracks'|'markers'>
function duration(p:Song) {
  let end=0
  for(const c of p.clips)end=Math.max(end,c.start+c.length)
  for(const lane of p.automation) {
    if(!lane.clips)end=Math.max(end,lane.points.at(-1)?.step??0)
    else for(const c of lane.clips)end=Math.max(end,c.start+c.length)
  }
  for(const m of p.markers??[])if(!m.pattern)end=Math.max(end,m.step)
  return end
}

function samePoints(a:Automation,b:Automation) {
  return a.points.length===b.points.length&&a.points.every((p,i)=>{
    const q=b.points[i]!
    return p.value===q.value&&p.step===q.step&&p.shape===q.shape&&p.tension===q.tension
  })
}

// Build a detached view of the destination. The source remains selectable
// after the merge and snapshot undo restores only the destination arrangement.
export function blendPlan(p:Project,source:Arrangement,settings:Blend,cursor=0) {
  const replace=settings.mode==='replace'
  const start=settings.position==='start'?0:settings.position==='current'?cursor:duration(p)
  const incoming:Project={...p,clips:source.clips,automation:settings.automation?source.automation:[],
    mutedTracks:source.mutedTracks,tracks:source.tracks,markers:settings.markers?source.markers:undefined}
  const span=duration(incoming)
  if(!span&&!incoming.automation.length&&!incoming.markers?.length)return 'There is no source data to merge.'
  const overflow='The combined arrangement would exceed 1,000,000 steps.'
  if(start<0||!Number.isFinite(start)||start+span>1e6)return overflow
  const old=duration(p)
  const view:Project={...p,clips:replace?[]:p.clips.slice(),
    markers:replace?p.markers?.filter(m=>m.pattern):p.markers?.slice(),
    tracks:replace?{}:{...p.tracks},mutedTracks:replace?[]:p.mutedTracks.slice(),
    automation:replace?[]:p.automation.map(a=>({...a,clips:a.clips?.slice()}))}
  if(settings.mode==='insert'&&start<old&&span>0) {
    if(old+span>1e6)return overflow
    const shift=planTime(p,{start,end:start+span},'slice')
    if(typeof shift==='string')return shift
    shift(view)
  }
  const destinationEnd=duration(view)
  const occupied=new Set(Object.keys(view.tracks!).map(Number))
  for(const c of playlistItems(view))occupied.add(c.track)
  const offset=settings.below&&occupied.size?Math.max(...occupied)+1:0
  const muted=new Set(view.mutedTracks)
  const quiet=new Set(source.mutedTracks)
  const targets=new Set(Object.keys(source.tracks??{}).map(Number))
  const originals=playlistItems(incoming)
  for(const c of originals)targets.add(c.track)
  for(const row of targets) {
    const to=row+offset
    if(to>499)return 'There is not enough room below the current tracks. Merge on the same tracks or remove unused track headers.'
    if(occupied.has(to))continue
    const header=source.tracks?.[row]
    if(header)view.tracks![to]=replace?{...header}:header.mode?detachTrack(header):{...header}
    if(quiet.has(row))muted.add(to)
  }
  const copies=duplicateItems(originals,start).filter((c):c is PlaylistItem=>'track' in c)
  const ids=new Set<string>()
  const inputs=new Map<string,Extract<PlaylistItem,{source:string}>[]>()
  for(const c of copies) {
    if(quiet.has(c.track)&&!muted.has(c.track+offset))c.muted=true
    c.track+=offset
    ids.add(c.id)
    if('pattern' in c)view.clips.push(c)
    else {
      let list=inputs.get(c.source)
      if(!list)inputs.set(c.source,list=[])
      list.push(c)
    }
    occupied.add(c.track)
  }
  const loop=view.markers?.some(m=>m.songLoop)
  for(const m of incoming.markers??[]) {
    const row={...m,id:uid(),step:start+m.step,signature:m.signature&&{...m.signature},key:m.key&&{...m.key}}
    if(loop&&row.songLoop)delete row.songLoop
    ;(view.markers??=[]).push(row)
  }
  if((view.markers?.length??0)>1024)return 'The arrangement can contain 1,024 markers. Try excluding source markers.'

  // A global automation lane at an offset needs a finite region. When the
  // destination already automates this same control, keep its existing curve
  // as the shared source and give incoming clips independent point data.
  const noLane='A continuous automation lane needs a free, unmuted track. Try excluding source automation.'
  const dense='The combined curves exceed one million points. Try excluding source automation.'
  let points=pointCount(view)
  let free=occupied.size?Math.max(...occupied)+1:0
  function available() {
    for(let n=0;n<500;n++) {
      const row=(free+n)%500
      if(!occupied.has(row)&&!muted.has(row)) {
        occupied.add(row)
        free=row+1
        return row
      }
    }
  }
  for(const lane of incoming.automation) {
    let dest=view.automation.find(a=>matches(a,lane))
    if(dest&&!lane.clips?.length&&lane.clips)continue
    const matching=!dest||samePoints(dest,lane)
    let row:number|undefined
    if(!dest) {
      points+=lane.points.length
      if(points>1e6)return dense
      dest={...lane,id:uid(),points:lane.points.map(n=>({...n})),clips:[]}
      view.automation.push(dest)
      if(!lane.clips&&!start){delete dest.clips;continue}
    } else if(!dest.clips) {
      row=available()
      if(row===undefined)return noLane
      dest.clips=[{id:uid(),track:row,start:0,length:Math.max(1/24,destinationEnd)}]
    }
    if(!lane.clips) {
      row??=available()
      if(row===undefined)return noLane
      const id=uid()
      ids.add(id)
      inputs.set(lane.id,[{id,source:lane.id,track:row,start,length:Math.max(1/24,span)}])
    }
    for(const item of inputs.get(lane.id)??[]) {
      const {source:_,...clip}=item
      const curve=clip.points??(matching?undefined:lane.points)
      points+=curve?.length??0
      if(points>1e6)return dense
      clip.points=curve?.map(t=>({...t}))
      dest.clips!.push(clip)
    }
  }
  if(placementCount(view)>100000||view.automation.length>1024)return 'The Playlist can contain 100,000 clips and 1,024 automation lanes.'
  view.mutedTracks=[...muted]
  return {
    start,span,offset,ids,count:copies.length,lanes:incoming.automation.length,
    apply(d:Project) {
      d.clips=view.clips
      d.tracks=view.tracks
      d.automation=view.automation
      d.markers=view.markers
      d.mutedTracks=view.mutedTracks
    },
  }
}
