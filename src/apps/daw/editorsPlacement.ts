import { copyClipLfo } from './automationLfo'
import { addLane, matches, targets, type Target } from './automation'
import { clamp, songLength, stepsPerBar, uid, type Automation, type AutomationPlacement, type AutomationPoint,
  type Clip, type Project } from './model'
import type { TimeRange } from './audioPlan'

export type PlacedAutomation=AutomationPlacement&{source:string}
export type PlaylistItem=Clip|PlacedAutomation
export const automationTransfer='application/x-orion-automation'
export const curveColors=['#d7a6ee','#e9b58c','#91d6c5','#9ec8eb','#e7a3b0','#c9d793']
export const clipSpan=(a:Automation,p:Pick<Project,'signature'>={})=>a.points.at(-1)?.step||stepsPerBar(p)
export function placementName(track:string,label:string) {
  return label.startsWith(track+' · ')?label:track+' · '+label
}

export function playlistItems(project:Project):PlaylistItem[] {
  if(!project.automation.some(a=>a.clips?.length))return project.clips
  const items:PlaylistItem[]=project.clips.slice()
  for(const lane of project.automation) {
    for(const c of lane.clips??[])items.push({...c,source:lane.id})
  }
  return items
}

export function placementCount(p:Project) {
  return p.automation.reduce((n,a)=>n+(a.clips?.length??0),p.clips.length)
}

export function pointCount(p:Project) {
  let count=0
  for(const lane of p.automation) {
    count+=lane.points.length
    for(const clip of lane.clips??[])count+=clip.points?.length??0
  }
  return count
}

export function freeTrack(p:Project,after=-1) {
  const occupied=new Set(p.mutedTracks)
  for(const c of p.clips)occupied.add(c.track)
  for(const lane of p.automation)for(const c of lane.clips??[])occupied.add(c.track)
  const first=after>=0?after+1:p.clips.reduce((i,c)=>Math.max(i,c.track+1),0)
  let collapsed=false
  for(let i=0;i<500;i++) {
    const track=p.tracks?.[i]
    if(!track?.grouped)collapsed=!!track?.collapsed
    else if(collapsed)occupied.add(i)
  }
  for(let i=0;i<500;i++) {
    const track=(first+i)%500
    if(!occupied.has(track)&&!p.tracks?.[track])return track
  }
  for(let i=0;i<500;i++)if(!occupied.has(i))return i
}

// Mixer and Channel rack actions share the same creation path as Playlist.
export function placeAutomation(project:Project,target:Target,range?:TimeRange,track?:number):AutomationPlacement|undefined {
  const current=project.automation.find(a=>matches(a,target))
  if(current?.clips?.length)return current.clips[0]
  const row=track??freeTrack(project)
  if(row===undefined||row<0||row>=500||placementCount(project)>=100000)return
  const start=clamp(range?.start??0,0,999999)
  const duration=range?range.end-range.start:Math.max(songLength(project),current?.points.at(-1)?.step??0)
  const length=clamp(duration,1/24,1_000_000-start)
  if(!current&&pointCount(project)>999998)return
  const a=current??addLane(project,target)
  if(!a)return
  if(!current)a.points.push({step:length,value:a.points[0]!.value})
  const clip={id:uid(),track:row,start,length}
  a.clips=[clip]
  return clip
}

export function placementLabels(p:Project) {
  const byInsert=new Map<number,ReturnType<typeof targets>>()
  const info=new Map<string,{lane:Automation;name:string;color:string;initial:number;center:boolean}>()
  for(const [index,lane] of p.automation.entries()) {
    if(!byInsert.has(lane.insert))byInsert.set(lane.insert,targets(p,lane.insert))
    const spec=byInsert.get(lane.insert)!.find(t=>t.target===lane.target)
    const name=placementName(p.inserts[lane.insert]?.name??'Bus '+lane.insert,spec?.name??lane.target)
    info.set(lane.id,{lane,name,color:curveColors[index%curveColors.length]!,initial:spec?.initial??0,center:!!spec?.center})
  }
  return info
}

export function assignPoints(d:Project,laneId:string,placementId:string,points:AutomationPoint[],slide=false) {
  const lane=d.automation.find(a=>a.id===laneId)
  const clip=lane?.clips?.find(c=>c.id===placementId)
  if(!lane||!clip||!points.length)return
  if(slide){
    const previous=(clip.points??lane.points).at(-1)?.step??0
    const end=points.at(-1)!.step
    for(const row of clip.points?[clip]:lane.clips??[]){
      if(row!==clip&&row.points)continue
      const offset=row.offset??0
      if(Math.abs(row.length+offset-previous)<1e-6)row.length=clamp(end-offset,1/24,1_000_000)
    }
  }
  if(clip.points)clip.points=points
  else lane.points=points
}

export function uniquePlacements(p:Project,ids:Set<string>) {
  for(const lane of p.automation)for(const clip of lane.clips??[]) {
    if(ids.has(clip.id)&&!clip.points){clip.points=lane.points.map(n=>({...n}));clip.lfo=copyClipLfo(lane.lfo)}
  }
}

// Apply item edits atomically. Playlist clips stay in their original
// collection and the transient source field never enters serialized data.
export function updatePlaylist(p:Project,next:PlaylistItem[],keep:(c:{id:string})=>boolean) {
  const clips=p.clips.filter(keep)
  const changed=new Map<string,AutomationPlacement[]>()
  const lanes=new Map(p.automation.map(a=>[a.id,a]))
  let count=clips.length
  for(const lane of p.automation) {
    if(!lane.clips)continue
    const items=lane.clips.filter(keep)
    count+=items.length
    if(items.length!==lane.clips.length)changed.set(lane.id,items)
  }
  if(count+next.length>100000)return
  for(const item of next) {
    if('pattern' in item)clips.push(item)
    else {
      const {source,...clip}=item
      const lane=lanes.get(source)
      if(!lane)continue
      if(!changed.has(source))changed.set(source,lane.clips?.slice()??[])
      changed.get(source)!.push(clip)
    }
  }
  p.clips=clips
  for(const [id,items] of changed)lanes.get(id)!.clips=items
}
