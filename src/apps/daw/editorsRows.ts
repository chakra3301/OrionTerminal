import { type Project } from './model'
import { detachTrack } from './editorsLinks'
import { placementCount, playlistItems, pointCount, updatePlaylist, type PlaylistItem } from './editorsPlacement'
import { duplicateItems } from './editorsSelection'
import { ordinary } from './editorsTakes'

type Track=NonNullable<Project['tracks']>[number]
export type RowAction='clone'|'insert'|'delete'|'up'|'down'
const limit=500

export function cloneLabel(name:string,used:Set<string>) {
  const base=name.replace(/ #\d+$/,'').slice(0,153)
  let i=2
  while(used.has(base+' #'+i))i++
  const copy=base+' #'+i
  used.add(copy)
  return copy
}

// A plain track clone shares its generators and mixer like a duplicated
// clip. Its row controls are independent so renaming or muting a copy cannot
// change the original instrument or an armed recording bus.
export function planRows(project:Project,selection:Set<number>,action:RowAction,includeAutomation=true) {
  if(!selection.size)return 'Select one or more track headers first.'
  const indexes=Array.from({length:limit},(_,i)=>i)
  const rows=indexes.filter(i=>selection.has(i))
  if(rows.length!==selection.size)return 'Choose tracks between 1 and 500.'
  const first=rows[0]!,last=rows.at(-1)!
  const all=playlistItems(project)
  let order:(number|null)[]=indexes.slice()
  let at=first
  if(action==='up'||action==='down') {
    const up=action==='up'
    if(up?first===0:last===limit-1)return 'The selected tracks are at the edge of the Playlist.'
    for(const row of up?rows:[...rows].reverse()) {
      const other=row+(up?-1:1)
      ;[order[row],order[other]]=[order[other]!,order[row]!]
    }
  } else if(action==='delete')order=order.filter(n=>!selection.has(n!))
  else {
    if(action==='clone') {
      at=last+1
      // Do not insert a cloned parent between a group and its children.
      while(at<limit&&project.tracks?.[at]?.grouped)at++
    }
    const overflow=limit-rows.length
    if(at>overflow||all.some(c=>c.track>=overflow)||Object.keys(project.tracks??{}).some(n=>+n>=overflow))
      return 'Make room at the bottom of the Playlist first. Track 500 is the last available row.'

    order.splice(at,0,...rows.map(()=>null))
    order.length=limit
  }
  const mapping=new Map<number,number>()
  order.forEach((source,to)=>{if(source!==null)mapping.set(source,to)})
  const focus=action==='delete'?[first]:rows.map((source,i)=>action==='clone'||action==='insert'?at+i:mapping.get(source)!)
  const muted=new Set<number>()
  const tracks:NonNullable<Project['tracks']>={}
  const oldMute=new Set(project.mutedTracks)
  const used=new Set(Object.values(project.tracks??{}).map(t=>t.name))
  const group=indexes.slice()
  for(const row of indexes)if(row&&project.tracks?.[row]?.grouped)group[row]=group[row-1]!
  for(const [source,to] of mapping) {
    if(oldMute.has(source))muted.add(to)
    const header=project.tracks?.[source]
    if(!header)continue
    const row={...header}
    // Deleting a parent promotes the first surviving grouped member.
    if(row.grouped&&(!to||action==='delete'&&group[order[to-1]!]!==group[source]))delete row.grouped
    tracks[to]=row
  }
  const copies:PlaylistItem[]=[]
  if(action==='clone') {
    const inputs=all.filter(i=>selection.has(i.track)&&(includeAutomation||'pattern' in i))
    if(placementCount(project)+inputs.length>100000)return 'The Playlist can contain 100,000 clips.'
    const extra=inputs.reduce((n,c)=>n+('source' in c?c.points?.length??0:0),0)
    if(extra+pointCount(project)>1000000)return 'The extra automation points exceed the arrangement limit.'
    const destination=new Map<number,number>()
    rows.forEach((source,i)=>{
      const to=at+i
      destination.set(source,to)
      if(oldMute.has(source))muted.add(to)
      const old=project.tracks?.[source]
      if(!old)return
      const track:Track=detachTrack(old)
      if(!old.mode&&old.pattern)track.pattern=old.pattern
      track.name=cloneLabel(old.name,used)
      if(!i||group[rows[i-1]!]!==group[source])delete track.grouped
      if(!selection.has(source+1)||!project.tracks?.[source+1]?.grouped)delete track.collapsed
      tracks[to]=track
    })
    for(const item of duplicateItems(inputs)) {
      if('pitch' in item)continue
      item.track=destination.get(item.track)!
      if('source' in item&&item.points)item.points=item.points.map(n=>({...n}))
      copies.push(item)
    }
  } else if(action==='insert'&&project.tracks?.[at]?.grouped) {
    for(const row of focus)tracks[row]={name:'Track '+(row+1),color:'#53616c',grouped:true}
  }
  return {
    rows:new Set(focus),clips:new Set(copies.map(c=>c.id)),
    apply(d:Project) {
      d.tracks=Object.keys(tracks).length?tracks:undefined
      d.mutedTracks=[...muted].sort((a,b)=>a-b)
      const partial=new Map<string,number>()
      const shift=<T extends {track:number}>(items:T[])=>{
        const result:T[]=[]
        for(const item of items) {
          const row=mapping.get(item.track)
          if(row!==undefined)result.push(row===item.track?item:{...item,track:row})
        }
        return result
      }
      d.clips=shift(d.clips)
      if(action==='delete') {
        for(const c of d.clips)if(c.take)partial.set(c.take,(partial.get(c.take)??0)|(c.takeLane?1:2))
        d.clips=d.clips.map(c=>c.take&&partial.get(c.take)!==3?ordinary(c):c)
      }
      for(const a of d.automation)if(a.clips)a.clips=shift(a.clips)
      if(copies.length)updatePlaylist(d,copies,()=>true)
    },
  }
}
