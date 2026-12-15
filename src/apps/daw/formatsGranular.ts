import { defaultGranular, isGranularPatch, type GranularPatch } from './granular'

// Version 7 appends native host articulation pages. The original stays in
// source-preserving edits. Exchange files use the tested v5 parameter set.
export function readGranular(v:DataView,warnings?:Set<string>):GranularPatch|undefined{
  if(v.byteLength<44)return
  const version=v.getInt32(0,true)
  if(([0,44,48,52,56,60,0,428][version]??0)!==v.byteLength)return
  const p=defaultGranular()
  for(let i=0;i<14&&(i+2)*4<=v.byteLength;i++)p.values[i]=v.getInt32(4+4*i,true)
  if(!isGranularPatch(p))return
  warnings?.add('Fruity Granulizer uses Orion grain playback. Modulation and transient detection are approximate.')
  if(version===7)warnings?.add('The extended Granulizer articulation pages are omitted.')
  return p
}
export function writeGranular(p:GranularPatch){
  if(!isGranularPatch(p))throw new Error('Invalid granular controls.')
  const bytes=new Uint8Array(60),v=new DataView(bytes.buffer)
  v.setUint32(0,5,true)
  p.values.forEach((n,i)=>v.setInt32(4+4*i,n,true))
  return bytes
}
