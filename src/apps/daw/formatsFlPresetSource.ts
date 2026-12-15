import type { Channel, Project } from './model'
import { Reader, safeName } from './formatsBinary'
import { FlChanges, FlLayout, type Field, type Fields } from './formatsFlLayout'
import { flEvents } from './formatsFlReader'
import { importAutomationPreset } from './formatsAutomationPreset'
import { presetBindings, type PresetBindings, type PresetControl } from './formatsFlPresetControls'

export type FlPresetSource=Readonly<{
  filename:string;plugin:string;size:number;channelId?:string;compressed:boolean;controls:readonly PresetControl[]
}>
type PresetData={
  readonly bytes:Uint8Array
  readonly binding:PresetBindings
  readonly state:Field
  readonly records?:Field[]
}

// An unforgeable session-local handle keeps all opaque bytes out of
// .oriondaw, undo history, playback and normal exchange exports.
const held=new WeakMap<FlPresetSource,PresetData>()
const maxSize=128*1024*1024
const malformed=()=>new Error('Choose an FL preset with a single plugin state.')
function get(source:FlPresetSource){
  const data=held.get(source)
  if(!data)throw new Error('Reopen the original FL preset.')
  return data
}
function body(bytes:Uint8Array,field:Field) {
  return bytes.subarray(field.body,field.body+field.size)
}
function pluginName(bytes:Uint8Array,fields:Fields,state=fields.get(213)){
  const label=fields.get(201)
  if(!label||!state||!label.size||label.size>1024||label.start>=state.start)return
  const data=body(bytes,label)
  const decoded=new TextDecoder(data[1]===0?'utf-16le':'windows-1252').decode(data).replace(/\0+$/,'')
  if(!decoded||decoded!==safeName(decoded,255))return
  return decoded
}
function source(bytes:Uint8Array,filename:string,plugin:string,state:Field,channelId?:string,records?:Field[],levelVersion?:number) {
  const binding=presetBindings(plugin,body(bytes,state),levelVersion)
  const size=records?records.reduce((n,r)=>n+r.body+r.size-r.start,22):bytes.length
  if(size>maxSize)throw new Error('This preset exceeds 128 MiB.')
  const handle=Object.freeze({filename,plugin,size,channelId,compressed:binding.compressed,controls:binding.controls})
  held.set(handle,{binding,bytes,state,records})
  return handle
}

// A standalone preset is kept verbatim, including channel settings, wrapper
// metadata, extension records and unknown chunks before or after FLdt.
export function openFlPresetSource(input:Uint8Array,filename:string):FlPresetSource {
  if(input.length>maxSize)throw new Error('This preset exceeds 128 MiB.')
  const bytes=new Uint8Array(input)
  const file=new Reader(bytes)
  if(file.tag()!=='FLhd')throw malformed()
  const header=new Reader(file.take(file.dword(true)))
  if(header.remaining<6)throw malformed()
  const mode=header.word(true)
  if(mode!==32&&mode!==48)throw malformed()
  const fields:Fields=new Map()
  let ambiguous=false
  for(const {id,start,payload,block} of flEvents(file)){
    if(id===64||id===21||id===219||id===227||id===234){
      if(fields.has(id))ambiguous=true
      fields.set(id,{id,start,body:payload.byteOffset,size:payload.length,block})
      continue
    }
    if(id!==199&&id!==201&&id!==212&&id!==213)continue
    if(fields.has(id))throw malformed()
    fields.set(id,{id,start,body:payload.byteOffset,size:payload.length,block})
  }
  const version=fields.get(199)
  if(!version?.size)throw malformed()
  if(!fields.has(213)){
    // These native single-channel presets do not use a plugin payload.
    // Only replace an unambiguous fixed-width levels record. Other fields,
    // including filenames, loop flags and complete LFO curves, remain opaque.
    const slot=fields.get(64),kind=fields.get(21),levels=fields.get(219)
    const label=fields.get(201)
    const plain=!label||label.size<=2&&!body(bytes,label).some(Boolean)
    if(mode===32&&!ambiguous&&slot&&kind&&levels&&slot.start<kind.start&&kind.start<levels.start&&
      plain&&!fields.has(212)&&!fields.has(227)&&[12,24].includes(levels.size)){
      const n=bytes[kind.body]!
      const title=n===0?'Sampler':n===4?'Audio Clip':n===5?'Automation Clip':undefined
      const v=/^(\d{1,2})\.(\d{1,3})\.(\d{1,3})(?:\.\d+)*$/.exec(new TextDecoder().decode(
        body(bytes,version).subarray(0,64)).replace(/\0+$/,''))
      if(!title||!v||Number(v[1])<3||Number(v[1])>26||fields.has(234)!==(n===5))throw malformed()
      if(n===5&&!importAutomationPreset(bytes,filename))throw malformed()
      const producer=Number(v[1])*1e6+Number(v[2])*1e3+Number(v[3])
      return source(bytes,filename,title,levels,undefined,undefined,producer)
    }
    // The dB meter is stateless. Its E212 wrapper can be copied unchanged.
    const wrapper=fields.get(212)
    if(mode===48&&wrapper?.size===52&&pluginName(bytes,fields,wrapper)?.toLowerCase()==='fruity db meter')
      return source(bytes,filename,'Fruity dB Meter',wrapper)
    throw malformed()
  }
  const plugin=pluginName(bytes,fields)
  if(!plugin)throw malformed()
  return source(bytes,filename,plugin,fields.get(213)!)
}

function generator(layout:FlLayout,channelId:string) {
  const fields=layout.generators.get(channelId)
  if(!fields||layout.ambiguous.has(channelId))return
  const plugin=pluginName(layout.bytes,fields)
  const version=layout.globals.get(199)
  const start=fields.get(201),wrapper=fields.get(212),state=fields.get(213)
  if(!plugin||!version||!start||!wrapper||!state||version.start>=start.start||
    wrapper.start<=start.start||wrapper.start>=state.start)return
  return {plugin,version,start,wrapper,state}
}

export function generatorEntries(layout:FlLayout,baseline:Project) {
  return baseline.channels.flatMap(c=>{
    const row=generator(layout,c.id)
    return row?[{id:c.id,name:c.name,plugin:row.plugin,muted:c.muted,bytes:row.state.size}]:[]
  })
}

export function generatorEntry(layout:FlLayout,baseline:Project,id:string,filename:string) {
  const row=generator(layout,id)
  if(!row||!baseline.channels.some(c=>c.id===id))throw new Error('Select a channel with a single original generator.')
  const {version,start,wrapper,state,plugin}=row
  // Build a plugin-only FST. Preserve the original producer/build, plugin
  // wrapper, display fields and state, excluding every project-only event.
  const records=[version,start,wrapper,state]
  const build=layout.globals.get(159)
  if(build&&build.start<start.start)records.push(build)
  const fields=layout.channels.get(id)
  for(const tag of [203,155,128,41]){
    const field=fields?.get(tag)
    if(field&&field.start>wrapper.start&&field.start<state.start)records.push(field)
  }
  records.sort((a,b)=>a.start-b.start)
  return source(layout.bytes,filename,plugin,state,id,records)
}

export function presetChannelValues(source:FlPresetSource,channel:Channel):number[]|undefined {
  const values=get(source).binding.channel?.(channel)
  if(values?.length&&values.every(x=>typeof x==='number'&&x>=0&&x<=1))return values
}

// FlChanges adjusts E213 and the enclosing FLdt size when recompressing.
// E219 channel levels are fixed width.
function patch(bytes:Uint8Array,state:Field,binding:PresetBindings,values?:readonly number[]){
  const payload=values&&binding.patch(values)
  if(!payload)return bytes.slice()
  const changes=new FlChanges(new FlLayout(bytes))
  changes.replace(state,payload)
  return changes.finish()
}
export function exportFlPreset(source:FlPresetSource,values?:readonly number[]) {
  const {bytes,records,binding,state}=get(source)
  if(!records)return patch(bytes,state,binding,values)
  let at=state.body
  const out=new Uint8Array(source.size)
  {
    out.set(new TextEncoder().encode('FLhd'))
    const v=new DataView(out.buffer)
    v.setUint32(4,6,true)
    v.setUint16(8,48,true)
    v.setUint16(10,1,true)
    out.set(bytes.subarray(12,14),12)
    out.set(new TextEncoder().encode('FLdt'),14)
    v.setUint32(18,source.size-22,true)
    let pos=22
    for(const field of records){
      const data=bytes.subarray(field.start,field.body+field.size)
      if(field===state)at=pos+field.body-field.start
      out.set(data,pos)
      pos+=data.length
    }
  }
  if(!values)return out
  const relative={...state,body:at,start:at-state.body+state.start,block:18}
  return patch(out,relative,binding,values)
}

export function exportFlGeneratorEdit(source:FlPresetSource,values:readonly number[]) {
  const {bytes,state,records,binding}=get(source)
  if(!records)throw new Error('Open a generator from the original FL project first.')
  return patch(bytes,state,binding,values)
}
