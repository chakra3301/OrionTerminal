import type { SlicePatch } from './formatsSlices'
import { waveFile } from './waveAudio'
import { modify, sliceWave, type Wave } from './waveData'
import { decodedRange } from './sliceTools'

export function extractRegion(wave:Wave,patch:SlicePatch,index:number,total:number,reverse:boolean) {
  const region=sliceWave({wave,selection:decodedRange(patch,index,total,wave)})
  return reverse?modify({wave:region,selection:[0,0]},'reverse').wave:region
}

// Add RIFF cue data and UTF-8 labels to a fresh stereo PCM recording. Positions
// refer to the exported rate. Tempo metadata is readable by other slice editors.
export async function cueWave(wave:Wave,patch:Pick<SlicePatch,'regions'|'bpm'|'beats'>,total:number,audio=waveFile(wave)) {
  const bytes=new Uint8Array(await audio.slice(0,44).arrayBuffer())
  const encoder=new TextEncoder()
  const data:number[]=[]
  const tag=(name:string)=>data.push(...encoder.encode(name))
  const int=(value:number)=>data.push(value&255,(value>>>8)&255,(value>>>16)&255,value>>>24)
  const rows=patch.regions.filter(r=>r.start<total)
  tag('cue ')
  int(4+24*rows.length)
  int(rows.length)
  for(const [i,r] of rows.entries()) {
    const frame=Math.min(wave.left.length-1,Math.round(r.start*wave.left.length/total))
    int(i+1)
    int(frame)
    tag('data')
    int(0)
    int(0)
    int(frame)
  }
  tag('LIST')
  const list=data.length
  int(0)
  tag('adtl')
  for(const [i,r] of rows.entries()) {
    if(!r.name)continue
    const label=encoder.encode(r.name)
    tag('labl')
    int(label.length+5)
    int(i+1)
    data.push(...label,0)
    if(data.length%2)data.push(0)
  }
  const end=data.length
  tag('acid')
  int(24)
  int(0)
  int(60)
  int(0)
  int(Math.round(patch.beats))
  int(4|(4<<16))
  int(0)
  const out=Uint8Array.from(data)
  const view=new DataView(out.buffer)
  view.setUint32(list,end-list-4,true)
  view.setFloat32(out.length-4,patch.bpm,true)
  new DataView(bytes.buffer).setUint32(4,audio.size-8+out.length,true)
  return new Blob([bytes,audio.slice(44),out],{type:'audio/wav'})
}
