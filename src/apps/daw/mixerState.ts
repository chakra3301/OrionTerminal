import { LEGACY_EFFECT_SLOTS, MAX_EFFECT_SLOTS } from './slotCount'
import { effects } from './effectNames'
import { cloneEffect } from './fx'
import { importMixerTrack } from './formatsMixerTrack'
import { embeddedBytes } from './media'
import { emptyProject, makeChannel, makeInsert, uid, type Effect, type Insert, type Project } from './model'
import { parseProject } from './persistence'
import { clearReplacedNative } from './unitNative'

export type MixerPreset={format:'orion-mixer';version:1;name:string;state:Insert;warnings?:string[]}
export type MixerRequest={index:number;indices:number[];save?:boolean;source?:MixerPreset}
export type MixerOptions={strip:boolean;appearance:boolean}
export const presetLimit=128*1024*1024

// Only the sound and (optionally) appearance travel between projects.
// Pinning, arm/mute/solo, groups, routes, sends and internal controller
// links belong to the destination. Effects cannot carry plugin approvals.
function portableFx(effect:Effect){
  const fx=cloneEffect(effect)
  if(fx.native){
    delete fx.native.sidechain
    delete fx.native.outputs
    fx.native.instance=uid()
  }
  return fx
}
function channelStrip(t:Insert){
  const {volume,pan,separation,swap,invert,bypass,latency}=t
  return {volume,pan,separation,swap,invert,bypass,latency,eq:t.eq?.map(({width,frequency,gain})=>({width,frequency,gain}))}
}
export function makeMixerPreset(name:string,t:Insert):MixerPreset {
  return {format:'orion-mixer',version:1,name:name.trim().slice(0,160),state:{
    ...makeInsert(1),...channelStrip(t),name:t.name,color:t.color,icon:t.icon,
    effects:Array.from({length:Math.max(LEGACY_EFFECT_SLOTS,t.effects.length)},(_,i)=>t.effects[i]?portableFx(t.effects[i]!):null),
  }}
}
function validate(name:string,state:Insert) {
  if(!name||typeof name!=='string'||!name.trim()||name.length>160||!state||!Array.isArray(state.effects)||
    state.effects.length>MAX_EFFECT_SLOTS||state.effects.some(fx=>fx!==null&&(!fx||!Object.hasOwn(effects,fx.type)||
      fx.type==='native'&&!fx.native)))throw new Error('Invalid mixer preset.')
  const p=emptyProject()
  p.channels.push(makeChannel('kick','Check',1))
  p.inserts[1]=state
  parseProject(p)
  return makeMixerPreset(name,state)
}
export function parseMixerPreset(data:string):MixerPreset {
  if(data.length>presetLimit)throw new Error('Mixer preset exceeds 128 MiB.')
  let obj:MixerPreset
  try{obj=JSON.parse(data, (k,v)=>k==='__proto__'||k==='constructor'||k==='prototype'?undefined:v)}
  catch{throw new Error('Invalid Orion Mix file.')}
  if(obj?.format!=='orion-mixer'||obj.version!==1)throw new Error('Expected an Orion Mix v1 preset.')
  return validate(obj.name,obj.state)
}
export function readMixerPreset(data:Uint8Array,filename:string,bpm:number):MixerPreset|undefined {
  if(data.length>presetLimit)throw new Error('Mixer preset exceeds 128 MiB.')
  if(/\.orionmix$/i.test(filename))return parseMixerPreset(new TextDecoder().decode(data))
  const imported=importMixerTrack(data,bpm)
  if(!imported)return
  const name=filename.replace(/\.fst$/i,'').trim().slice(0,160)||'Mixer track'
  if(imported.state.name==='Insert 1')imported.state.name=name
  return {...validate(name,imported.state),warnings:imported.warnings}
}

export function planMixerLoad(p:Project,indices:readonly number[],source:MixerPreset,options:MixerOptions) {
  const selection=new Set(indices)
  if(!selection.size||Array.from(selection).some(i=>!p.inserts[i]))throw new Error('Choose a mixer track.')
  const next=source.state
  // Bound expansion when applying a large IR or state to hundreds of tracks.
  let size=embeddedBytes(p.channels)+p.channels.reduce((n,c)=>n+(c.native?.state?.length??0),0)+JSON.stringify(next).length*selection.size
  for(const [i,t] of p.inserts.entries())if(!selection.has(i))for(const f of t.effects)if(f)
    size+=(f.impulse?.pcm.length??0)+(f.native?.state?.length??0)+(f.nativeState?.length??0)
  if(size>240*1024*1024)throw new Error('This preset would exceed the portable project limit. Select fewer tracks.')
  return (draft:Project)=>{
    for(const i of selection){
      const row=draft.inserts[i]!
      if(options.appearance)Object.assign(row,{name:next.name,icon:next.icon,color:next.color})
      if(options.strip)Object.assign(row,channelStrip(next))
      row.effects=next.effects.map((effect,slot)=>{
        if(!effect)return null
        const fx=portableFx(effect),before=row.effects[slot]?.native
        if(before&&fx.native){
          clearReplacedNative(draft,before,fx.native,{insert:i,slot})
          if(before.id===fx.native.id&&before.classIndex===fx.native.classIndex){
            fx.native.sidechain=before.sidechain
            fx.native.output=before.output
            fx.native.outputs=before.outputs
          }
        }
        return fx
      })
    }
  }
}

// Read just the keys when opening the dialog. A library with thousands of
// embedded impulse responses should not deserialize them to show the list.
async function library<T>(write:boolean,run:(store:IDBObjectStore)=>IDBRequest<T>) {
  const db=await new Promise<IDBDatabase>((resolve,reject)=>{
    const open=indexedDB.open('orion-daw-mixer-presets',1)
    open.onupgradeneeded=()=>open.result.createObjectStore('presets')
    open.onerror=()=>reject(open.error)
    open.onsuccess=()=>resolve(open.result)
  })
  try{
    return await new Promise<T>((resolve,reject)=>{
      const tx=db.transaction('presets',write?'readwrite':'readonly')
      const req=run(tx.objectStore('presets'))
      tx.oncomplete=()=>resolve(req.result)
      tx.onabort=()=>reject(tx.error??new Error('Could not access local mixer presets.'))
    })
  }finally{db.close()}
}
export const mixerLibrary={
  async names(){return (await library(false,s=>s.getAllKeys())).map(String).sort((a,b)=>a.localeCompare(b,undefined,{numeric:true}))},
  async load(name:string){
    const data=await library(false,s=>s.get(name))
    if(typeof data!=='string')throw new Error('Mixer preset is unavailable.')
    return parseMixerPreset(data)
  },
  save(preset:MixerPreset,replace:boolean){
    const text=JSON.stringify(preset)
    if(text.length>presetLimit)throw new Error('Mixer preset exceeds 128 MiB.')
    return library(true,s=>replace?s.put(text,preset.name):s.add(text,preset.name))
  },
  remove(name:string){return library(true,s=>s.delete(name))},
}
