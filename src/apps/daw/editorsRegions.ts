import { uid, type Project, type TimeMarker } from './model'
import { playlistItems, pointCount } from './editorsPlacement'
import { duplicateItems } from './editorsSelection'
import { updateItems } from './editorsTimeline'

const limit=1_000_000

// The loop action belongs to one Playlist marker. Setting a new one must
// never remove someone's labels, key changes or pattern markers.
export function loopMarkers(p:Project,step:number,marker?:TimeMarker):TimeMarker[]|undefined {
  if(marker?.pattern||step<0||step>limit)return
  const old=p.markers??[]
  const target=marker??old.find(m=>!m.pattern&&Math.abs(m.step-step)<1e-8)
  const result=old.map(m=>{
    if(m===target&&!target.songLoop)return {...m,songLoop:true}
    if(!m.songLoop)return m
    const next={...m}
    delete next.songLoop
    return next
  })
  if(!target) {
    if(result.length>=1024)return
    result.push({id:uid(),step,name:'Loop',color:'#f3bf78',songLoop:true})
  }
  return result
}

export function playlistRegions(flags:TimeMarker[],total:number) {
  const boundaries=[...new Set(flags.filter(m=>!m.pattern&&m.step<total).map(m=>m.step))].sort((a,b)=>a-b)
  return boundaries.map((start,i)=>({start,end:boundaries[i+1]??total}))
}

export type RegionCommand='left'|'right'|'duplicate'

// Move whole clips by their note-on/placement time, including muted and
// linked automation clips. Continuous envelopes stay on the song clock.
export function moveRegion(p:Project,total:number,step:number,action:RegionCommand) {
  const regions=playlistRegions(p.markers??[],total)
  const index=regions.findIndex(a=>a.start===step)
  const current=regions[index]
  if(!current)return 'This marker has no content region.'
  const {start,end}=current
  const copy=action==='duplicate'
  const neighbor=regions[index+(action==='left'?-1:1)]
  if(!copy&&!neighbor)return 'There is no adjacent marker in that direction.'
  const span=end-start
  const delta=copy?span:(action==='left'?-1:1)*(neighbor!.end-neighbor!.start)
  const shift=(at:number)=>copy?at>=end?at+span:at:
    at>=start&&at<end?at+delta:at>=neighbor!.start&&at<neighbor!.end?at+(action==='left'?span:-span):at
  const markers:TimeMarker[]=[]
  for(const m of p.markers??[]) {
    if(m.pattern){markers.push(m);continue}
    markers.push({...m,step:shift(m.step)})
    if(copy&&m.step===start)markers.push({...m,id:uid(),step:end,songLoop:undefined})
  }
  if(markers.length>1024)return 'This would exceed the 1,024-marker limit.'
  const items=playlistItems(p)
  const contents=items.filter(i=>i.start>=start&&i.start<end)
  if(copy&&items.length+contents.length>100000)return 'This would exceed the 100,000-clip limit.'
  const copies=copy?duplicateItems(contents,delta):[]
  if(copy&&copies.reduce((n,i)=>n+('source' in i?i.points?.length??0:0),pointCount(p))>limit)
    return 'This would exceed the automation point limit.'
  const updates=items.flatMap(i=>{
    const at=shift(i.start)
    return at===i.start?[]:[{...i,start:Math.max(0,at)}]
  })
  if(markers.some(m=>m.step>limit)||updates.some(i=>i.start>limit)||copies.some(i=>i.start>limit))
    return 'This edit would exceed the project length limit.'
  return {step:start+delta,ids:new Set((copy?copies:contents).map(i=>i.id)),apply(d:Project) {
    d.markers=markers
    updateItems(d,null,[...updates,...copies])
  }}
}
