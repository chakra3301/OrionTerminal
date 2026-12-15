import { rememberReference } from './formatsReference'
import { clamp } from './model'
import type { Channel } from './model'
import {
  createDrumKit, drumGenerators, drumLayer, drumLayerId, maxDrumLayers, type DrumGenerator, type DrumKit,
} from './drumKit'
import { inferVoice, percussionVoice, Reader, safeName } from './formatsBinary'

// FPC event 213 has its own little-endian blocks. Each carries a 32-bit
// identifier and 64-bit length. Only the data needed for the pads is decoded.
function* blocks(reader:Reader) {
  let count=0
  while(reader.remaining) {
    const tag=reader.dword(true)
    const size=reader.dword(true)
    if(reader.dword(true)||++count>256)throw new Error('Invalid drum kit block.')
    const bytes=reader.take(size)
    yield {tag,bytes,view:new DataView(bytes.buffer,bytes.byteOffset,size)}
  }
}
const integer=(v:DataView,at:number)=>v.getInt32(at*4,true)
// Measured by rendering isolated pad and layer sweeps in FL Studio.
const unitsPerSemitone=128/12
const text=new TextDecoder('utf-16le')
function fallback(name:string,pitch:number) {
  const guess=inferVoice(name)
  return (Object.hasOwn(drumGenerators,guess)?guess:percussionVoice(pitch)) as DrumGenerator
}
function readLayer(bytes:Uint8Array) {
  const layer=drumLayer('tom')
  for(const item of blocks(new Reader(bytes))) {
    if(item.tag===300) {
      const path=text.decode(item.bytes.subarray(0,8192)).split('\0',1)[0]!
      const name=safeName(path.split(/[\\/]/).pop()??'',255)
      rememberReference(layer,path)
      if(name)layer.source=name
    }
    if(item.tag===301&&item.bytes.length>=24) {
      const v=item.view
      layer.volume=clamp(integer(v,0)/127,0,1)
      layer.pan=clamp(integer(v,1)/64,-1,1)
      layer.min=clamp(integer(v,2),1,127)
      // FPC's upper threshold is exclusive except at full scale. In Orion
      // both endpoints are included, so adjacent layers never double-trigger.
      const upper=integer(v,3)
      layer.max=clamp(upper>=127?127:upper-1,layer.min,127)
      layer.tune=clamp(integer(v,5)/unitsPerSemitone,-48,48)
    }
  }
  return layer
}
export function readFpc(bytes:Uint8Array):DrumKit|undefined {
  if(bytes.length>4*1024*1024)return
  try {
    const file=new Reader(bytes)
    const version=file.dword(true)
    if(version!==0x1e84e403 && version!==0x1e848e)return
    const kit=createDrumKit()
    let index=0
    for(const item of blocks(file)) {
      if(item.tag!==2)continue
      const pad=kit.pads[index++]
      if(!pad)return
      pad.name=''
      pad.layers=[]
      pad.tune=0
      let fields=false
      for(const segment of blocks(new Reader(item.bytes))) {
        if(segment.tag===100) {
          const v=segment.view
          fields=true
          pad.volume=clamp(integer(v,0)/127,0,1)
          pad.pan=clamp(integer(v,1)/64,-1,1)
          pad.pitch=integer(v,3)
          pad.cut=clamp(integer(v,5)+1,0,99)
          pad.cutBy=clamp(integer(v,6)+1,0,99)
          pad.tune=clamp(integer(v,7)/unitsPerSemitone,-48,48)
          const color=integer(v,8)
          if(color)pad.color='#'+[0,8,16].map(s=>((color>>>s)&255).toString(16).padStart(2,'0')).join('')
        }
        if(segment.tag===101)pad.name=safeName(text.decode(segment.bytes.subarray(0,512)),160)
        if(segment.tag===105&&pad.layers.length<maxDrumLayers) {
          const layer=readLayer(segment.bytes)
          if(layer.source)pad.layers.push(layer)
        }
      }
      if(!fields)return
      for(const layer of pad.layers)layer.voice=fallback(pad.name+' '+layer.source,pad.pitch)
      if(!pad.name&&pad.layers.length)pad.name=pad.layers[0]!.source!.replace(/\.[^.]+$/,'').slice(0,160)
    }
    if(index!==32)return
    // Old kits occasionally have duplicate or disabled note assignments.
    // Give populated pads priority and use unassigned notes for spare slots.
    const used=new Set<number>()
    const spare=kit.pads.filter(p=>p.pitch<0||p.pitch>127)
    for(const pad of [...kit.pads].sort((a,b)=>Number(!a.layers.length)-Number(!b.layers.length))) {
      if(pad.pitch<0||pad.pitch>127)continue
      if(used.has(pad.pitch))spare.push(pad)
      else used.add(pad.pitch)
    }
    let free=0
    for(const pad of spare) {
      while(used.has(free))free++
      pad.pitch=free++
    }
    return kit
  } catch {return}
}

const concat=(...pieces:Uint8Array[])=>{
  const out=new Uint8Array(pieces.reduce((s,p)=>s+p.length,0))
  let offset=0
  for(const p of pieces){out.set(p,offset);offset+=p.length}
  return out
}
function words(...values:number[]) {
  const bytes=new Uint8Array(values.length*4)
  const view=new DataView(bytes.buffer)
  values.forEach((v,i)=>view.setInt32(i*4,Math.round(v),true))
  return bytes
}
function utf16(value:string) {
  const bytes=new Uint8Array(value.length*2)
  const view=new DataView(bytes.buffer)
  for(let i=0;i<value.length;i++)view.setUint16(i*2,value.charCodeAt(i),true)
  return bytes
}
function block(tag:number,...parts:Uint8Array[]) {
  return concat(words(tag,parts.reduce((s,p)=>s+p.length,0),0),...parts)
}
function fileLabel(name:string) {
  // Only local leaf names may appear in an exported instrument.
  return safeName(name.split(/[\\/]/).pop()??'',255).replace(/[<>:"|?*]/g,'_')
}
// Write independent pad, layer and filename records. No envelopes, effects,
// mixer offsets, sample data or opaque preset blocks are recycled here.
export function writeFpc(channel:Channel,samples?:ReadonlyMap<string,string>) {
  const pads=channel.drum!.pads
  const solo=pads.some(p=>p.solo)
  return concat(words(0x1e84e403),...pads.map((p,i)=>{
    const volume=p.muted||(solo&&!p.solo)?0:p.volume
    const color=parseInt(p.color.slice(5)+p.color.slice(3,5)+p.color.slice(1,3),16)
    const fields=words(127*volume,p.pan*64,0,p.pitch,0,p.cut-1,p.cutBy-1,p.tune*unitsPerSemitone,color,0,0,0,0,0,0,0)
    const layers=p.layers.length?p.layers:[drumLayer('sample')]
    return block(2,block(100,fields),block(101,utf16(p.name)),block(102,words(1,0,0,0,0,0,0,0)),...layers.map((l,j)=>{
      const generated=l.voice==='sample'?'':'Orion '+drumGenerators[l.voice]+'.wav'
      const file=samples?.get(drumLayerId(channel.id,i,j))??l.source??generated
      const levels=words(l.volume*127,l.pan*64,l.min===1?0:l.min,Math.min(127,l.max+1),1,l.tune*unitsPerSemitone,-1)
      return block(105,block(300,utf16(fileLabel(file))),block(301,levels),block(302))
    }),block(106))
  }),block(3,new Uint8Array([1])),block(4,new Uint8Array(32)))
}
