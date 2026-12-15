import { clamp, uid, type Arrangement, type Project } from './model'

type Title=Pick<Arrangement,'id'|'name'>
export function activeArrangement(p:Project):Title {
  return p.arrangement?{id:p.arrangement.id,name:p.arrangement.name}:{id:'main',name:'Arrangement'}
}
const index=(p:Project)=>clamp(p.arrangement?.index??0,0,p.alternates?.length??0)
export function arrangements(p:Project):Title[] {
  const rows=(p.alternates??[]).map(({id,name})=>({id,name}))
  rows.splice(index(p),0,activeArrangement(p))
  return rows
}

function current(p:Project):Arrangement {
  return {...activeArrangement(p),clips:p.clips,automation:p.automation,mutedTracks:p.mutedTracks,
    tracks:p.tracks,markers:p.markers?.filter(m=>m.pattern===undefined)}
}

// Piano-roll markers and pattern data belong to the entire project. Keep
// them when selecting a different Playlist. Older projects need no migration.
function select(p:Project,rows:Arrangement[],at:number) {
  const [next]=rows.splice(at,1)
  if(!next)return
  p.arrangement={id:next.id,name:next.name,index:at}
  p.alternates=rows
  p.clips=next.clips
  p.automation=next.automation
  p.mutedTracks=next.mutedTracks
  p.tracks=next.tracks
  p.markers=[...p.markers?.filter(m=>m.pattern!==undefined)??[],...next.markers??[]]
}

export function switchArrangement(p:Project,id:string) {
  if(id===activeArrangement(p).id)return
  const rows=[...p.alternates??[]]
  rows.splice(index(p),0,current(p))
  const at=rows.findIndex(a=>a.id===id)
  if(at>=0)select(p,rows,at)
}

export function createArrangement(p:Project,name:string,clone=false) {
  if((p.alternates?.length??0)>=31||!name.trim())return
  const rows=[...p.alternates??[]]
  const origin=current(p)
  rows.splice(index(p),0,origin)
  const next:Arrangement={id:uid(),name:name.trim().slice(0,160),clips:[],mutedTracks:[],automation:[]}
  if(clone) {
    // A clone can immediately diverge, including within the same edit.
    // Give its placements fresh identities so stale selection cannot follow.
    next.clips=origin.clips.map(c=>({...c,id:uid()}))
    next.mutedTracks=[...origin.mutedTracks]
    next.markers=origin.markers?.map(m=>({...m,id:uid()}))
    if(origin.tracks)next.tracks=Object.fromEntries(Object.entries(origin.tracks).map(([id,t])=>[id,{...t}]))
    next.automation=origin.automation.map(a=>({...a,id:uid(),points:a.points.map(n=>({...n})),
      clips:a.clips?.map(c=>({...c,id:uid(),points:c.points?.map(n=>({...n}))}))}))
  }
  rows.push(next)
  select(p,rows,rows.length-1)
  return next.id
}

export function renameArrangement(p:Project,id:string,name:string) {
  const next=name.trim().slice(0,160)
  if(!next)return
  if(activeArrangement(p).id===id)p.arrangement={id,name:next,index:index(p)}
  else {
    const found=p.alternates?.find(a=>a.id===id)
    if(found)found.name=next
  }
}

export function removeArrangement(p:Project,id:string) {
  if(!p.alternates?.length)return
  const rows=[...p.alternates]
  let at=index(p)
  if(activeArrangement(p).id===id)select(p,rows,Math.min(at,rows.length-1))
  else {
    const removed=rows.findIndex(row=>row.id===id)
    if(removed<0)return
    rows.splice(removed,1)
    if(removed<at)at--
    p.arrangement={...activeArrangement(p),index:at}
    p.alternates=rows
  }
}
