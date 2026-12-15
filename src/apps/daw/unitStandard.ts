import type { Unit, UnitDetails } from './unit'
import { maxNativeState, validNativeState } from './unitNative'
import { maxPresetBytes, type StoredPatch } from './unitPresets'
import { unitCommand } from './unitTransport'

// Only the preset envelope belongs to the host. The opaque chunks are given
// to the plugin in a child process, after confirmation in the browser.
export function presetExtension(unit:Unit){
  if(unit.format==='VST3')return 'vstpreset'
  if(!unit.format)return 'aupreset'
}
const ascii=(a:Uint8Array,start:number,n:number)=>String.fromCharCode(...a.subarray(start,start+n))
export function encodeUnitState(key:string,bytes:Uint8Array){
  if(!bytes.length||bytes.length>maxNativeState)throw new Error('Choose a plugin state of 512 KiB or less.')
  let text=''
  for(let i=0;i<bytes.length;i+=8192)text+=ascii(bytes,i,8192)
  return key+':'+btoa(text)
}
function vstClass(details:UnitDetails){
  const {vstId,classKey}=details
  if(!vstId||!classKey||!/^[\da-f]{32}$/i.test(vstId)||!/^[\da-f]{64}$/.test(classKey))
    throw new Error('Reopen the selected VST3 plugin to check its class.')
  return {uid:vstId.toUpperCase(),hash:classKey}
}

// VST 3 preset format v1. Entries are 4-byte names followed by 64-bit
// little-endian offsets and sizes. Skip optional metadata without parsing XML.
function readVst(bytes:Uint8Array,details:UnitDetails){
  const {uid,hash}=vstClass(details)
  const v=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength)
  const malformed=()=>new Error('Invalid VST3 preset chunk table.')
  if(bytes.length<77||ascii(bytes,0,4)!=='VST3'||v.getUint32(4,true)!==1)
    throw new Error('Choose a VST3 preset file.')
  if(ascii(bytes,8,32).toUpperCase()!==uid)throw new Error('Choose the matching VST3 class before importing this preset.')
  const table=Number(v.getBigUint64(40,true))
  if(table<48||table>bytes.length-8||ascii(bytes,table,4)!=='List')throw malformed()
  const count=v.getUint32(table+4,true)
  if(count>128||table+8+20*count!==bytes.length)throw malformed()
  const intervals:[number,number][]=[]
  let component:Uint8Array|undefined,controller:Uint8Array|undefined
  for(let i=0;i<count;i++){
    const at=table+8+20*i
    const id=ascii(bytes,at,4)
    const start=Number(v.getBigUint64(at+4,true)),end=start+Number(v.getBigUint64(at+12,true))
    if(start<48||end>table)throw malformed()
    if(start<end){
      if(intervals.some(([a,b])=>a<end&&b>start))throw malformed()
      intervals.push([start,end])
    }
    if(id==='Comp'){
      if(component)throw malformed()
      component=bytes.subarray(start,end)
    }else if(id==='Cont'){
      if(controller)throw malformed()
      controller=bytes.subarray(start,end)
    }
  }
  if(!component?.length)throw new Error('This file has no component state. Select a complete VST3 preset.')
  const n=4+component.length+(controller?.length??0)
  if(n>maxNativeState)throw new Error('The VST3 state exceeds 512 KiB.')
  const payload=new Uint8Array(n)
  new DataView(payload.buffer).setUint32(0,component.length,true)
  payload.set(component,4)
  if(controller)payload.set(controller,4+component.length)
  return encodeUnitState(hash,payload)
}

function writeVst(bytes:Uint8Array,details:UnitDetails){
  const {uid}=vstClass(details)
  if(bytes.length<5)throw new Error('Incomplete VST3 state.')
  const n=new DataView(bytes.buffer,bytes.byteOffset,bytes.length).getUint32(0,true)
  if(n<1||n+4>bytes.length)throw new Error('The VST3 component state is incomplete.')
  const parts=[bytes.subarray(4,4+n)]
  if(bytes.length>4+n)parts.push(bytes.subarray(4+n))
  const table=48+bytes.length-4
  const out=new Uint8Array(table+8+20*parts.length)
  const v=new DataView(out.buffer)
  const text=(i:number,s:string)=>out.set(new TextEncoder().encode(s),i)
  text(0,'VST3')
  v.setUint32(4,1,true)
  text(8,uid)
  v.setBigUint64(40,BigInt(table),true)
  text(table,'List')
  v.setUint32(table+4,parts.length,true)
  let offset=48
  parts.forEach((chunk,i)=>{
    const at=table+8+i*20
    text(at,i?'Cont':'Comp')
    v.setBigUint64(at+4,BigInt(offset),true)
    v.setBigUint64(at+12,BigInt(chunk.length),true)
    out.set(chunk,offset)
    offset+=chunk.length
  })
  return out
}

export function standardPreset(unit:Unit,details:UnitDetails,bytes:Uint8Array,file:string):StoredPatch {
  const ext=presetExtension(unit)
  if(!ext||!file.toLowerCase().endsWith('.'+ext))throw new Error('Select the matching preset type for this plugin.')
  if(bytes.length>maxPresetBytes)throw new Error('Choose a plugin preset of 1 MiB or less.')
  const name=file.slice(0,-ext.length-1).trim().slice(0,80)||unit.name.slice(0,80)
  if(ext==='vstpreset')return {name,params:[],state:readVst(bytes,details)}
  // Property lists are parsed and checked against this component's three
  // identifiers by the native host, only after explicit approval.
  if(ascii(bytes,0,8)!=='bplist00'&&!['<?xml','<plis'].includes(ascii(bytes,0,5)))
    throw new Error('Select an XML or binary Audio Unit preset.')
  return {name,params:[],state:encodeUnitState(unit.id,bytes)}
}

export async function exportStandard(unit:Unit,details:UnitDetails,patch:StoredPatch){
  const ext=presetExtension(unit)
  if(!ext)throw new Error('Save an Orion preset for this plugin.')
  const result=await unitCommand({op:'inspect',exportPreset:true,id:unit.id,classIndex:unit.classIndex,
    presetName:patch.name,params:patch.params,preset:patch.preset,state:patch.state,fixedBlock:patch.fixedBlock})
  const captured=JSON.parse(new TextDecoder().decode(result)) as UnitDetails & {state?:string}
  if(!validNativeState(unit.id,captured.state))throw new Error('The plugin did not return a valid preset.')
  const bytes=Uint8Array.from(atob(captured.state.split(':')[1]!),c=>c.charCodeAt(0))
  if(ext==='aupreset'){
    if(ascii(bytes,0,8)!=='bplist00')throw new Error('Invalid Audio Unit preset.')
    return new Blob([bytes])
  }
  if(captured.vstId!==details.vstId||!captured.state.startsWith(vstClass(details).hash+':'))
    throw new Error('The selected VST3 class changed. Reopen the plugin.')
  return new Blob([writeVst(bytes,details)])
}
