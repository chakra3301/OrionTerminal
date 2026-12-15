import { validNativeBlock, validNativeMidi, validNativeState } from './unitNative'
import type { Parameter, Unit, UnitPatch } from './unit'

export type StoredPatch=UnitPatch & {name:string}
export type UnitPage='controls'|'setup'|'presets'
export const maxPresetBytes=1024*1024
const schema='orion.unit.v1'
const int=(n:number,max:number)=>Number.isInteger(n)&&n>=0&&n<=max

// Only transfer a sound for the selected class. Project routes, assignments,
// file paths and any previous permission to execute the plugin stay local.
export function isStoredPatch(unit:Unit,value:unknown):value is StoredPatch {
  if(!value||typeof value!=='object'||Array.isArray(value))return false
  const p=value as StoredPatch
  if(Object.keys(p).some(k=>!['name','program','preset','midi','params','state','fixedBlock'].includes(k))||
    typeof p.name!=='string'||!p.name.trim()||p.name.length>80||
    p.program!==undefined&&!int(p.program,127)||
    p.fixedBlock!==undefined&&!validNativeBlock(unit.id,p.fixedBlock)||
    p.midi!==undefined&&(unit.kind!=='instrument'||!validNativeMidi(p.midi))||
    p.preset!==undefined&&(unit.format==='CLAP'||!int(p.preset,unit.format==='VST3'?255:0x7fffffff))||
    p.state!==undefined&&!validNativeState(unit.id,p.state)||!Array.isArray(p.params)||p.params.length>1024)return false
  const seen=new Set<number>()
  for(const row of p.params){
    if(!Array.isArray(row)||row.length!==2||!int(row[0],0xffffffff)||!Number.isFinite(row[1])||seen.has(row[0]))return false
    seen.add(row[0])
  }
  return true
}

export function serializePreset(unit:Unit,patch:StoredPatch){
  if(!isStoredPatch(unit,patch))throw new Error('Invalid native preset.')
  const text=JSON.stringify({schema,id:unit.id,plugin:unit.name,classIndex:unit.classIndex??0,patch})
  const blob=new Blob([text],{type:'application/json'})
  if(blob.size>maxPresetBytes)throw new Error('The preset exceeds 1 MiB.')
  return blob
}
export function readPreset(unit:Unit,text:string):StoredPatch{
  if(text.length>maxPresetBytes)throw new Error('The preset exceeds 1 MiB.')
  let data
  try{data=JSON.parse(text)}catch{throw new Error('This is not an Orion native preset.')}
  if(!data||data.schema!==schema)throw new Error('Unsupported native preset format.')
  if(data.id!==unit.id||data.classIndex!==(unit.classIndex??0))throw new Error('Select the matching plugin and class first.')
  if(!isStoredPatch(unit,data.patch))throw new Error('Invalid preset controls or state.')
  return data.patch
}
export function presetValues(patch:StoredPatch,parameters:Parameter[]){
  const available=new Map(parameters.map(p=>[p.id,p]))
  const result:Record<number,number>={}
  for(const [id,x] of patch.params){
    const row=available.get(id)
    if(row&&Number.isFinite(x))result[id]=Math.max(row.min,Math.min(row.max,row.integer?Math.round(x):x))
  }
  return result
}
