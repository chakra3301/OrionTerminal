import { copyClipLfo } from './automationLfo'
import { clipPeriods } from './editorsSources'
import { markerText } from './editorsMarkerTools'
import { createArrangement } from './project'
import { projectAutomation } from './automationClips'
import { valueAt, type TimeRange } from './audioPlan'
import { spliceSelection } from './editorsGestures'
import { activeTarget, matches, projectedPoints } from './automation'
import { placementCount, pointCount, type PlaylistItem } from './editorsPlacement'
import { updateItems, type Item } from './editorsTimeline'
import { uid, type Automation, type AutomationPlacement, type Clip, type Project } from './model'

export function arrangementName(names:string[],clone?:string) {
  const used=new Set(names.map(s=>s.toLowerCase()))
  const base=(clone?.replace(/ #\d+$/,'')??'Arrangement').slice(0,152)
  let n=2
  while(used.has((base+' #'+n).toLowerCase()))n++
  return base+' #'+n
}

export function copiedLanes(project:Project,items:Item[]) {
  const ids=new Set(items.flatMap(i=>'source' in i?[i.source]:[]))
  return new Map(project.automation.filter(a=>ids.has(a.id)).map(a=>[a.id,a]))
}

// Pattern clips retain their global pattern ID. An automation clip needs a
// local destination lane and must not overwrite an existing curve there.
export function pasteArrangement(project:Project,items:Item[],copied:Map<string,Automation>) {
  const clips:PlaylistItem[]=[]
  const patterns=new Set(project.patterns.map(p=>p.id))
  const additions:Automation[]=[]
  const resolved=new Map<string,Automation>()
  let extra=0
  for(const item of items) {
    if(item.start>1_000_000)return 'Choose an earlier position for the copied clips.'
    if('pitch' in item)continue
    if('pattern' in item) {
      if(!patterns.has(item.pattern))return 'A copied pattern has been removed.'
      clips.push(item)
      continue
    }
    const source=copied.get(item.source)
    if(!source)return 'A copied automation source is missing.'
    let lane=resolved.get(source.id)
    if(!lane) {
      if(!activeTarget(project,source))return 'The mixer control for this clip has changed. Copy the clip again.'
      lane=project.automation.find(a=>matches(a,source))
      if(!lane) {
        lane={...source,id:uid(),clips:[]}
        additions.push(lane)
        extra+=source.points.length
      } else if(!lane.clips)return 'Place the destination’s continuous automation lane in the Playlist before pasting clips on this control.'
      resolved.set(source.id,lane)
    }
    const points=item.points??(lane.points===source.points?undefined:source.points)
    extra+=points?.length??0
    clips.push({...item,source:lane.id,points,lfo:copyClipLfo(item.points?item.lfo:points?source.lfo:undefined)})
  }
  if(project.automation.length+additions.length>1024||placementCount(project)+clips.length>100000||
    extra+pointCount(project)>1_000_000)return 'The copied clips exceed the arrangement limits.'
  return (draft:Project)=>{
    draft.automation.push(...additions.map(a=>({...a,points:a.points.map(n=>({...n}))})))
    updateItems(draft,null,clips.map(c=>'source' in c&&c.points?{...c,points:c.points.map(n=>({...n}))}:c))
  }
}

// Build a new arrangement at bar one from a time range or a set of clips.
// The source patterns remain linked. Local placements, points and markers
// all receive new identities in the destination.
export function extractArrangement(p:Project,area:TimeRange,ids?:Set<string>) {
  if((p.alternates?.length??0)>=31)return 'A project can hold 32 arrangements.'
  const {start,end}=area
  const length=end-start
  if(length<1/24-1e-8||length>1e6||start>1e6)return 'Choose a range between 1/24 and 1,000,000 steps.'
  const source=p.clips.filter(c=>!ids||ids.has(c.id))
  const durations=clipPeriods(p)
  const parts=spliceSelection(source,area,'isolate',i=>'pattern' in i?durations.get(i.pattern)!:1)
  const clips=source.filter(c=>!parts.clear.has(c.id)&&parts.selected.has(c.id))
    .concat(parts.next.filter((c):c is Clip=>'pattern' in c)).map(c=>({...c,id:uid(),start:Math.max(0,c.start-start)}))
  const markers=(p.markers??[]).filter(m=>!m.pattern&&m.step>=start&&m.step<end)
    .map(m=>({...m,id:uid(),step:m.step-start}))
  // Keep the effective meter and key when an excerpt starts inside a section.
  const earlier=(p.markers??[]).filter(m=>!m.pattern&&m.step<start).sort((a,b)=>b.step-a.step)
  const signature=markers.some(m=>!m.step&&m.signature)?undefined:earlier.find(m=>m.signature)?.signature
  const key=markers.some(m=>!m.step&&m.key)?undefined:earlier.find(m=>m.key)?.key
  if(signature||key) {
    const initial=markers.find(m=>!m.step)
    if(initial) {
      if(signature)initial.signature={...signature}
      if(key)initial.key={...key}
    } else {
      const flag={id:uid(),step:0,color:'#82c8e9',name:'',signature,key}
      markers.unshift({...flag,name:markerText(flag)})
    }
  }
  const automation:Automation[]=[]
  const muted=new Set(p.mutedTracks)
  try {
    for(const lane of p.automation) {
      if(!lane.clips) {
        if(!lane.points.length)continue
        const crop={id:uid(),track:0,start:0,length,offset:start}
        const points=projectAutomation({...p,mutedTracks:[]},{...lane,clips:[crop]},0)
        if(points.length>50000)return 'The range contains a dense automation curve. Choose a shorter range.'
        automation.push({...lane,id:uid(),points})
        continue
      }
      const placed:AutomationPlacement[]=[]
      let first=length,previous:AutomationPlacement|undefined
      for(const c of lane.clips) {
        const active=!c.muted&&!muted.has(c.track)
        const right=c.start+c.length
        if(right<=start&&active&&(!previous||right>previous.start+previous.length))previous=c
        const left=Math.max(start,c.start)
        const duration=Math.min(right,end)-left
        if(duration<1e-7)continue
        const offset=(c.offset??0)+left-c.start
        if(offset>1e6)return 'Automation trim exceeds the source length limit.'
        placed.push({...c,id:uid(),start:left-start,length:duration,offset,points:c.points?.map(q=>({...q}))})
        if(active)first=Math.min(first,left-start)
      }
      if(previous&&first>=1e-7) {
        // A previous placement can hold a value across a gap. Preserve it
        // without introducing a point into the shared source curve.
        const value=valueAt(projectedPoints(p,lane),start)
        placed.unshift({id:uid(),track:previous.track,start:0,length:first,points:[{step:0,value,shape:'hold'}]})
      }
      automation.push({...lane,id:uid(),points:lane.points.map(q=>({...q})),clips:placed})
    }
  } catch(e) {return e instanceof Error?e.message:'Unable to crop the automation in this section.'}
  if(!clips.length&&!automation.some(a=>a.clips?.length))return 'There are no clips in this section.'
  return (d:Project,name:string)=>{
    const tracks=d.tracks,mutedTracks=d.mutedTracks
    if(!createArrangement(d,name))return
    d.clips=clips
    d.automation=automation
    d.mutedTracks=[...mutedTracks]
    d.tracks=tracks&&Object.fromEntries(Object.entries(tracks).map(([i,t])=>[i,{...t}]))
    d.markers=[...d.markers?.filter(m=>m.pattern)??[],...markers]
  }
}
