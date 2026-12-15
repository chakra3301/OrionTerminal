import { scratchControls,scratchWords } from './fxStudioLoop'
import type { ReadDial } from './fxStudioDsp'
import type { Effect } from './model'
import { impulseData, validImpulsePath } from './fxImpulse'

// The native bank stores a length-prefixed file reference, not a PCM
// payload. Only exchange a leaf name. The archive writer embeds our
// own stereo WAV and never reopens a project-specified file.
export function scratchLeaf(fx:Effect){
  if(fx.type!=='scratcher')return
  const sample=fx.impulse
  if(!sample)return validImpulsePath(fx.impulsePath)?fx.impulsePath.split('/').at(-1):undefined
  let hash=2166136261
  for(let i=0;i<sample.pcm.length;i++)hash=Math.imul(hash^sample.pcm.charCodeAt(i),16777619)
  hash=Math.imul(hash^Math.round((fx.params?.irPeak??1)*1e6),16777619)
  const title=sample.name.split(/[\\/]/).at(-1)!.replace(/\.[^.]*$/,'').replace(/[^a-zA-Z0-9_-]/g,'_').slice(0,64)
  return (title||'Record')+'-'+(hash>>>0).toString(16)+'.wav'
}
export function scratchWav(fx:Effect){
  if(fx.type!=='scratcher'||!fx.impulse)throw new Error('Choose a record before exporting.')
  const [left,right]=impulseData(fx.impulse)
  const bytes=new Uint8Array(44+left.length*4),view=new DataView(bytes.buffer)
  const word=(at:number,x:number)=>view.setUint32(at,x,true)
  const short=(at:number,x:number)=>view.setUint16(at,x,true)
  const label=(at:number,s:string)=>bytes.set(new TextEncoder().encode(s),at)
  label(0,'RIFF');word(4,bytes.length-8);label(8,'WAVEfmt ');word(16,16);short(20,1);short(22,2)
  word(24,44100);word(28,176400);short(32,4);short(34,16);label(36,'data');word(40,left.length*4)
  const gain=32768*(fx.params?.irPeak??1)
  const sample=(v:number)=>Math.max(-32768,Math.min(32767,Math.round(v*gain)))
  for(let i=0;i<left.length;i++){
    short(44+i*4,sample(left[i]!))
    short(46+i*4,sample(right[i]!))
  }
  return bytes
}

export function readScratch(view:DataView):Effect|undefined{
  if(view.byteLength<64||view.byteLength>4160||view.getUint32(0,true)!==1001000||
    view.getUint32(60,true)!==view.byteLength-64)return
  const params:Record<string,number>={}
  for(const [i,key] of scratchWords.entries()){
    const n=view.getFloat32(4+i*4,true),c=scratchControls[key]!
    if(!(n>=c.min&&n<=c.max)||c.choices&&!Number.isInteger(n))return
    params[key]=n
  }
  const fx:Effect={type:'scratcher',params,amount:.5,mix:1,enabled:true}
  if(view.byteLength>64){
    const body=new Uint8Array(view.buffer,view.byteOffset+64,view.byteLength-64)
    let raw:string
    try{raw=new TextDecoder('utf-8',{fatal:true}).decode(body)}
    catch{raw=new TextDecoder('windows-1252').decode(body)}
    const leaf=raw.split(/[\\/]/).at(-1)
    if(!validImpulsePath(leaf))return
    fx.impulsePath=leaf
  }
  return fx
}
export function writeScratch(fx:Effect,p:ReadDial){
  const name=new TextEncoder().encode(scratchLeaf(fx)??'')
  const bytes=new Uint8Array(64+name.length),view=new DataView(bytes.buffer)
  view.setUint32(0,1001000,true)
  scratchWords.forEach((key,i)=>view.setFloat32(4+i*4,p(key),true))
  view.setUint32(60,name.length,true)
  bytes.set(name,64)
  return bytes
}
