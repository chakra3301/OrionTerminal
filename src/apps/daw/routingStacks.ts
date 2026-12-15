import { makeChannel, makeInsert, uid, type EffectType, type Project, type Voice } from './model'
import {
  branch, branchLimit, cloneLayers, emptyRack, removeBranch, setLayerMacro, validateLayers,
  type LayerBranch, type LayerField, type LayerRack,
} from './routingLayers'

export function sourceFor(p:Project,id?:string) {
  const parent=p.layers?.find(r=>r.branches.some(b=>b.target===id))
  return parent?.source??p.channels.find(c=>c.id===id)?.id??p.layers?.[0]?.source??p.channels[0]?.id
}
export function canJoin(p:Project,id:string,target:string) {
  if(target===id||p.layers?.some(r=>r.source===target||r.branches.some(b=>b.target===id)))return false
  const rack=p.layers?.find(r=>r.source===id)
  return !rack||rack.branches.length<branchLimit&&!rack.branches.some(b=>b.target===target)
}
export function join(p:Project,source:string,target:string) {
  if(!canJoin(p,source,target)||![source,target].every(id=>p.channels.some(c=>c.id===id)))return
  const layers=p.layers??=[]
  let rack=layers.find(r=>r.source===source)
  if(!rack)layers.push(rack=emptyRack(source))
  rack.branches.push(branch(target))
}
export function unplug(p:Project,source:string,target:string) {
  const rack=p.layers?.find(r=>r.source===source)
  if(!rack)return
  removeBranch(rack,target)
  if(!rack.branches.length)p.layers=p.layers?.filter(r=>r!==rack)
}
export function divide(rack:LayerRack,mode:'keys'|'levels'|'stack'|'colors'|'switches') {
  const count=rack.branches.length
  rack.branches.forEach((b,i)=>{
    b.trigger=mode==='switches'?24+i:undefined
    b.colors=mode==='colors'?1<<i:undefined
    b.low=mode==='keys'&&i?Math.round(36+i*48/count):0
    b.high=mode==='keys'&&i+1<count?Math.round(36+(i+1)*48/count)-1:127
    b.min=mode==='levels'?Math.floor(i*127/count)+1:1
    b.max=mode==='levels'?Math.floor((i+1)*127/count):127
  })
}

type Part={voice:Voice;name:string;notes?:Partial<Omit<LayerBranch,'target'>>;fx?:EffectType;mix?:number}
type Stack={name:string;parts:Part[];blend?:string}
export const stacks:Stack[]=[
  {name:'Glass keys',blend:'Glass',parts:[
    {voice:'keys',name:'Felt keys',fx:'chorus',mix:.24},
    {voice:'pluck',name:'Crystal',notes:{transpose:12},fx:'delay',mix:.25},
  ]},
  {name:'Bass / electric piano',parts:[
    {voice:'bass',name:'Left hand',notes:{high:59},fx:'compressor',mix:.75},
    {voice:'keys',name:'Right hand',notes:{low:60},fx:'reverb',mix:.22},
  ]},
  {name:'Velocity switch',parts:[
    {voice:'pad',name:'Soft',notes:{max:70},fx:'chorus',mix:.32},
    {voice:'fm',name:'Bright',notes:{min:71},fx:'delay',mix:.17},
  ]},
  {name:'Open fifths',blend:'Body',parts:[
    {voice:'saw',name:'Lead',fx:'delay',mix:.25},
    {voice:'pad',name:'Fifth',notes:{transpose:7},fx:'reverb',mix:.36},
    {voice:'bass',name:'Octave',notes:{transpose:-12,gain:.68}},
  ]},
  {name:'Articulation switch',parts:[
    {voice:'keys',name:'Tenuto',notes:{trigger:24}},
    {voice:'pluck',name:'Pizzicato',notes:{trigger:25},fx:'delay',mix:.2},
    {voice:'pad',name:'Sustain',notes:{trigger:26},fx:'reverb',mix:.32},
  ]},
  {name:'Color duet',parts:[
    {voice:'keys',name:'Piano',notes:{colors:1}},
    {voice:'bass',name:'Bass',notes:{colors:2,transpose:-12}},
  ]},
  {name:'Low end',blend:'Harmonics',parts:[
    {voice:'sine',name:'Fundamental',notes:{transpose:-12},fx:'compressor',mix:.85},
    {voice:'bass',name:'Upper bass',fx:'drive',mix:.28},
  ]},
]

// Factory sounds get fresh inserts. Never overwrite an existing bus, its
// processing or its automation just because no channel currently feeds it.
export function stackRoom(p:Project,stack:Stack) {
  return p.channels.length+stack.parts.length<=512&&p.inserts.length+stack.parts.length<=501
}
export function installStack(p:Project,source:string,stack:Stack,ids=stack.parts.map(()=>uid())) {
  if(!stackRoom(p,stack)||ids.length!==stack.parts.length||sourceFor(p,source)!==source)return
  const rack=emptyRack(source)
  rack.thru=false
  stack.parts.forEach((part,i)=>{
    const id=ids[i]!
    const c=makeChannel(part.voice,part.name,p.inserts.length)
    c.id=id
    c.volume=.65
    if(part.voice==='pad'){c.attack=.095;c.release=.7}
    if(part.voice==='bass'){c.cutoff=1050;c.release=.085}
    const bus=makeInsert(c.insert)
    bus.name=part.name
    if(part.fx)bus.effects[0]={type:part.fx,amount:.44,enabled:true,mix:part.mix??.3}
    p.channels.push(c)
    p.inserts.push(bus)
    rack.branches.push({...branch(id),...part.notes})
  })
  const add=(name:string,value:number,field:LayerField,pairs:number[][])=>{
    rack.macros.push({name,value,links:pairs.map(([i,from,to])=>({target:ids[i!]!,field,from:from!,to:to!}))})
  }
  if(stack.blend)add(stack.blend,.35,'gain',[[0,.56,.18],[1,.09,.54]])
  add('Width',.25,'pan',[[0,.5,.12],[1,.5,.88]])
  add('Tone',1,'cutoff',stack.parts.map((part,i)=>[i,.32,part.voice==='bass'?Math.log(1050/20)/Math.log(1000):1]))
  add('Effects',.5,'mix:0',stack.parts.flatMap((part,i)=>{
    const total=2*(part.mix??.3)
    return part.fx?[[i,Math.max(0,total-1),Math.min(1,total)]]:[]
  }))
  p.layers=[...p.layers?.filter(r=>r.source!==source)??[],rack]
  if(stack.blend)setLayerMacro(p,rack,0,.35)
  setLayerMacro(p,rack,stack.blend?1:0,.25)
}

// User presets are routing snapshots local to a project. They recall the
// same instrument IDs, leaving sample data and plugin state in the project.
export type LayerPreset={name:string;rack:LayerRack}
export const presetKey=(id:string)=>'orion.daw.layers.v1.'+id
export function readPresets(p:Project,projectId:string):LayerPreset[] {
  try {
    const entries=JSON.parse(localStorage.getItem(presetKey(projectId))??'[]')
    if(!Array.isArray(entries))return []
    return entries.slice(0,64).filter((a:LayerPreset)=>a&&typeof a.name==='string'&&a.name.length<=160&&
      validateLayers({...p,layers:[a.rack]}))
  } catch { return [] }
}
export function recall(p:Project,rack:LayerRack,source:string) {
  const rows=cloneLayers([rack])!
  const next=rows[0]!
  next.source=source
  const layers=[...p.layers?.filter(r=>r.source!==source)??[],next]
  if(!validateLayers({...p,layers}))return false
  p.layers=layers
  next.macros.forEach((m,i)=>setLayerMacro(p,next,i,m.value))
  return true
}
