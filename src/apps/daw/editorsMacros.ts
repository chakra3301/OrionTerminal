import { decodeTarget } from './automation'
import type { MenuItem } from './controls'
import { refreshAudioBatch } from './editorsAudio'
import { resetTrackSize, setTrack } from './editorsTracks'
import type { Automation, Channel, Pattern, Project } from './model'
import type { Edit } from './project'
import type { RackCommands } from './rackCommands'
import { edgeNames, type SamplerSettings } from './samplerSettings'

// An instrument can be silent in the current Playlist and still be essential
// to a layer, automation lane or another arrangement. Select candidates only.
export function unusedChannels(p:Project){
  const used=new Set<string>()
  function controller({target}:Pick<Automation,'target'>) {
    const decoded=decodeTarget(target)
    if(decoded?.kind==='channel')used.add(decoded.id)
  }
  for(const pattern of p.patterns) {
    for(const note of pattern.notes)used.add(note.channel)
    pattern.events?.forEach(controller)
  }
  for(const rack of p.layers??[]){
    used.add(rack.source)
    for(const branch of rack.branches)used.add(branch.target)
  }
  for(const row of [p,...p.alternates??[]]) {
    for(const t of Object.values(row.tracks??{}))if(t.channel)used.add(t.channel)
    row.automation.forEach(controller)
  }
  p.links?.forEach(controller)
  for(const link of p.controllers??[]){
    if(link.channel)used.add(link.channel)
    controller(link)
  }
  return p.channels.filter(c=>!used.has(c.id)).map(c=>c.id)
}

type TrackAction='lock'|'blocks'|'unlock'|'names'|'reset'|'height'
export function trackSummary(p:Project) {
  const counts=new Map<number,Map<string,{count:number;first:number}>>()
  const occupied=new Set<number>(),reserved=new Set<number>()
  for(const a of p.automation)for(const c of a.clips??[]){
    occupied.add(c.track)
    reserved.add(c.track)
  }
  for(const c of p.clips) {
    occupied.add(c.track)
    if(c.take||c.takeLane!==undefined)reserved.add(c.track)
    const row=counts.get(c.track)??new Map<string,{count:number;first:number}>()
    const stat=row.get(c.pattern)??{count:0,first:c.start}
    stat.count++
    stat.first=Math.min(stat.first,c.start)
    row.set(c.pattern,stat)
    counts.set(c.track,row)
  }
  const patterns=new Map(p.patterns.map(a=>[a.id,a]))
  const sources=new Map<number,Pattern>()
  const empty:number[]=[],locked:number[]=[],sized:number[]=[]
  for(let row=0;row<500;row++){
    const t=p.tracks?.[row]
    if(t?.mode||t?.channel||t?.insert!==undefined)continue
    if(t?.pattern)locked.push(row)
    if(reserved.has(row))continue
    if(t?.height!==undefined)sized.push(row)
    if(!occupied.has(row)){
      if(t&&!t.pattern&&!t.grouped&&!t.collapsed&&!p.tracks?.[row+1]?.grouped&&
        (t.icon!==undefined||t.name!=='Track '+(row+1)||t.color!=='#53616c'))empty.push(row)
      continue
    }
    // Count occurrences, breaking ties by leftmost placement, even if erasing
    // and redrawing a clip changed its index in the array.
    let count=0,first=Infinity
    for(const [id,item] of counts.get(row)??[]) {
      if(item.count<count||item.count===count&&item.first>=first)continue
      const source=patterns.get(id)
      if(!source)continue
      count=item.count
      first=item.first
      sources.set(row,source)
    }
  }
  return {sources,empty,locked,sized}
}

export function organizeTracks(d:Project,op:TrackAction,rows=trackSummary(d)) {
  if(op==='unlock')for(const i of rows.locked)setTrack(d,i,{pattern:undefined})
  else if(op==='reset')for(const i of rows.empty)setTrack(d,i,{name:'Track '+(i+1),color:'#53616c',icon:undefined})
  else if(op==='height')for(const i of rows.sized)resetTrackSize(d,i)
  else for(const [i,source] of rows.sources) {
    if(op==='names')setTrack(d,i,{name:source.name,color:source.color})
    else setTrack(d,i,{pattern:source.id,...op==='blocks'&&{height:24,heightLock:true}})
  }
}

type AudioAction='stretch'|'resample'|number
const eligible=(c:Channel)=>c.voice==='sample'&&!!c.audioClip&&!c.slices
const current=(s:SamplerSettings|undefined,op:AudioAction)=>typeof op==='number'
  ?s?.declick===undefined&&s?.preEdge===op:(s?.mode??'resample')===op

// Audio source settings belong to the shared channel, like the Channel
// Settings controls. Only full-length triggers should follow a rate change.
export function audioMacro(d:Project,ids:Set<string>,op:AudioAction) {
  const changes=new Map<string,{source:Channel;next:Channel}>()
  for(const c of d.channels){
    if(!eligible(c)||!ids.has(c.id)||current(c.sampler,op))continue
    const source={...c}
    if(typeof op==='number'){
      c.sampler={...c.sampler,preEdge:op}
      delete c.sampler.declick
    }else{
      c.sampler={...c.sampler,mode:op}
      changes.set(c.id,{source,next:c})
    }
  }
  if(changes.size)refreshAudioBatch(d,changes)
}

type Actions={project:Project;edit:Edit;rack:RackCommands|null;showRack:()=>void;report:(text:string)=>void;busy:boolean}
export function projectMacros({project:p,edit,rack,showRack,report,busy}:Actions):MenuItem[] {
  const audio=p.channels.filter(eligible)
  const selected=new Set(rack?.selected?.()??[])
  const rows=trackSummary(p)
  const tracks=(text:string,op:TrackAction,n=rows.sources.size):MenuItem=>({
    text,disabled:busy||!n,hint:String(n),run:()=>edit(d=>organizeTracks(d,op,rows)),
  })
  const batch=(text:string,list:Channel[]):MenuItem=>{
    const ids=new Set(list.map(c=>c.id))
    function action(text:string,op:AudioAction):MenuItem {
      const checked=!!list.length&&list.every(c=>current(c.sampler,op))
      return {text,checked,disabled:busy||checked,run:()=>edit(d=>audioMacro(d,ids,op))}
    }
    return {text,disabled:busy||!ids.size,hint:String(ids.size),children:[
      action('Resample','resample'),action('Stretch','stretch'),null,
      {text:'Declicking',children:edgeNames.map((label,i)=>action(label,i))},
    ]}
  }
  return [
    {text:'Select unused channels',disabled:busy||!rack?.select,run:()=>{
      const ids=unusedChannels(p)
      if(!ids.length){report('All channels contain notes or are linked.');return}
      showRack()
      rack?.select?.(ids)
      report('Selected '+ids.length+' unused '+(ids.length===1?'channel':'channels'))
    }},null,
    tracks('Lock Playlist tracks to content','lock'),
    tracks('Lock and fit to 24 px blocks','blocks'),
    tracks('Unlock tracks from content','unlock',rows.locked.length),
    tracks('Name and color by most common clip','names'),
    tracks('Reset empty Playlist tracks','reset',rows.empty.length),
    tracks('Reset track heights','height',rows.sized.length),null,
    batch('Switch all audio clips to',audio),
    batch('Switch selected audio clips to',audio.filter(c=>selected.has(c.id))),
  ]
}
