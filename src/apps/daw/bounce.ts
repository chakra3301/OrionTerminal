import { Zip, ZipPassThrough } from 'fflate'
import { mixerTracks, stemBatchSize, stemName } from './stems'
import { tempoMap } from './tempo'
import { invoke } from '@tauri-apps/api/core'
import { renderMix } from './audio'
import type { TimeRange } from './audioPlan'
import { clamp, songEnd, type Project, type Mode } from './model'
import { maxFile, writeExport } from './persistence'

export type Encoding='wav'|'flac'|'mp3'|'ogg'|'opus'|'aac'
export type RenderSettings={
  split?:boolean; format:Encoding; bits:16|24|32; rate:number; channels:1|2; bitrate:number
  normalize:boolean; dither:boolean; tail:'cut'|'leave'|'wrap'; bypass:boolean
}
export const renderDefaults:RenderSettings={format:'wav',bits:24,rate:44100,channels:2,bitrate:256,
  normalize:false,dither:false,tail:'cut',bypass:false}
const codes:Record<Encoding,number>={wav:0,flac:1,mp3:2,ogg:3,opus:4,aac:5}
export function renderBits(s:RenderSettings) {
  return s.format==='wav'?s.bits:s.format==='flac'?Math.min(24,s.bits):32
}
export function renderLength(project:Project,mode:Mode,id:string,range?:TimeRange){
  const steps=range?range.end-range.start:mode==='song'?songEnd(project):project.patterns.find(x=>x.id===id)!.length
  const clock=tempoMap(project,mode,id)
  return clock.time((range?.start??0)+steps)-clock.time(range?.start??0)
}

export function encodePcm(left:Float32Array,right:Float32Array,s:RenderSettings) {
  const wave=s.format==='wav'
  const bits=renderBits(s)
  const header=wave?44:10
  const stride=s.channels*bits/8
  const size=left.length*stride
  const padding=wave?size%2:0
  if(right.length!==left.length||!size||size+header+padding>maxFile)
    throw new Error('Choose a shorter range, mono or a lower sample rate. The export limit is 256 MiB.')
  const frame=new ArrayBuffer(size+header+padding)
  const v=new DataView(frame)
  const u16=(at:number,n:number)=>v.setUint16(at,n,true)
  const u32=(at:number,n:number)=>v.setUint32(at,n,true)
  if(wave) {
    const ascii=(at:number,text:string)=>new Uint8Array(frame,at,text.length).set(new TextEncoder().encode(text))
    ascii(0,'RIFF');u32(4,size+36+padding);ascii(8,'WAVEfmt ')
    u32(16,16);u16(20,bits===32?3:1);u16(22,s.channels)
    u32(24,s.rate);u32(28,s.rate*stride);u16(32,stride);u16(34,bits)
    ascii(36,'data');u32(40,size)
  } else {
    v.setUint8(0,codes[s.format])
    v.setUint8(1,bits);v.setUint8(2,s.channels)
    u16(4,s.bitrate);u32(6,s.rate)
  }
  let peak=0
  if(s.normalize)for(let i=0;i<left.length;i++){
    const a=Number.isFinite(left[i])?left[i]!:0,b=Number.isFinite(right[i])?right[i]!:0
    peak=Math.max(peak,s.channels===1?Math.abs((a+b)/2):Math.max(Math.abs(a),Math.abs(b)))
  }
  const scale=peak>1e-7?10**(-1/20)/peak:1
  let seed=0x396ace11
  const uniform=()=>{
    seed=(Math.imul(1664525,seed)+1013904223)>>>0
    return seed/4294967296
  }
  let at=header
  const limit=2**(bits-1)
  const write=(sample:number)=>{
    const value=Number.isFinite(sample)?sample*scale:0
    if(bits===32)v.setFloat32(at,value,true)
    else {
      const noise=s.dither?uniform()-uniform():0
      const packed=clamp(Math.round(value*limit+noise),-limit,limit-1)
      v.setInt16(at,packed,true)
      if(bits===24)v.setInt8(at+2,packed>>16)
    }
    at+=bits/8
  }
  for(let i=0;i<left.length;++i) {
    const a=Number.isFinite(left[i])?left[i]!:0,b=Number.isFinite(right[i])?right[i]!:0
    if(s.channels===1)write((a+b)/2)
    else {write(a);write(b)}
  }
  return frame
}

// For seamless loops fold the decaying tail into the first bars, including
// multiple passes when the loop itself is shorter than the tail.
export function wrapTail(samples:Float32Array,frames:number) {
  if(frames<1||frames>samples.length)throw new Error('Invalid loop length.')
  for(let i=frames;i<samples.length;i++)samples[i%frames]=samples[i%frames]!+samples[i]!
  return samples.subarray(0,frames)
}
export function renderSize(seconds:number,s:RenderSettings,tracks=1) {
  // One UTF-8 filename, two directory records and a data descriptor per file.
  const bytes=Math.round(seconds*s.rate)*s.channels*renderBits(s)/8
  return (bytes+44+(s.format==='wav'?bytes%2:0)+(s.split?640:0))*tracks
}

export async function renderAudio(project:Project,mode:Mode,pattern:string,range:TimeRange|undefined,
  options:RenderSettings,signal:AbortSignal,status:(message:string)=>void,selected?:readonly number[]) {
  signal.throwIfAborted()
  const allowed=selected&&new Set(selected)
  const tracks=options.split||allowed?mixerTracks(project,mode,pattern,range).filter(i=>!allowed||allowed.has(i)):[0]
  if(!tracks.length)throw new Error('No active mixer tracks in this range. Check the selection and mute buttons.')
  const length=renderLength(project,mode,pattern,range)
  const frames=Math.round(length*options.rate)
  const duration=length+(options.tail==='leave'?5:0)
  const count=options.format==='wav'?tracks.length:1
  if(renderSize(duration,options,count)>maxFile)
    throw new Error('The render would exceed 256 MiB. Try a shorter range or a lower sample rate.')
  const p=options.bypass?{...project,inserts:project.inserts.map(row=>({...row,effects:[]}))}:project
  const ext=options.format
  const parts:Blob[]=[]
  let size=0
  let done=false
  const packaged=allowed?tracks.length>1:options.split
  const zip=packaged?new Zip((error,chunk,last)=>{
    if(error)throw error
    size+=chunk.length
    if(size>maxFile)throw new Error('The ZIP exceeds 256 MiB. Try a shorter range or a lower sample rate.')
    parts.push(new Blob([chunk as Uint8Array<ArrayBuffer>]))
    done=last
  }):undefined
  const batch=stemBatchSize(frames+(options.tail!=='cut'?5*options.rate:0))
  for(let i=0;i<tracks.length;i+=batch){
    const group=tracks.slice(i,i+batch)
    const mix=await renderMix(p,mode,pattern,options.tail!=='cut',range,options.rate,signal,
      part=>status('Rendering '+Math.round((i+part*group.length)/tracks.length*100)+'%'),zip||allowed?group:undefined)
    const channel=(n:number)=>{
      const data=mix.getChannelData(n)
      return options.tail==='wrap'?wrapTail(data,frames):data
    }
    for(const [k,track] of group.entries()) {
      signal.throwIfAborted()
      status('Encoding '+ext.toUpperCase()+(zip?' · '+(i+k+1)+' of '+tracks.length:'')+'…')
      const raw=encodePcm(channel(k*2),channel(k*2+1),options)
      const bytes=ext==='wav'?raw:await invoke<ArrayBuffer>('daw_encode_audio',raw)
      if(!bytes.byteLength)throw new Error('The encoder returned no audio.')
      signal.throwIfAborted()
      if(!zip)return new Blob([bytes],{type:'audio/'+(ext==='mp3'?'mpeg':ext)})
      const file=new ZipPassThrough(stemName(p,track,ext))
      zip.add(file)
      file.push(new Uint8Array(bytes),true)
    }
  }
  zip!.end()
  if(!done)throw new Error('The mixer archive could not be finalized.')
  return new Blob(parts,{type:'application/zip'})
}

export async function renderFile(project:Project,mode:Mode,pattern:string,range:TimeRange|undefined,
  options:RenderSettings,signal:AbortSignal,status:(message:string)=>void,selected?:readonly number[]) {
  const blob=await renderAudio(project,mode,pattern,range,options,signal,status,selected)
  const name=project.name+(mode==='pattern'?' - '+project.patterns.find(a=>a.id===pattern)!.name:'')+(range?' - selection':'')
  const zip=blob.type==='application/zip'
  const suffix=zip?' stems':selected?' - '+(selected.length===1?project.inserts[selected[0]!]!.name:'mixer selection'):''
  return writeExport(name+suffix,zip?'zip':options.format,blob)
}
