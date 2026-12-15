import { clamp, type Channel } from './model'
import { preRanges, sampleSeconds, type SamplerSettings, type SampleProcessing } from './samplerSettings'
import type { Field, FlChanges } from './formatsFlLayout'

// Width and mask are significant for copies of an original project. In
// particular E70 contains other switches and E131 packs two separate dials.
const controls=[
  ['prePan',70,0,1],['preClip',70,2,1],['preSwap',70,8,1],['preLoop',143,3,1],
  ['preBoost',74],['preFadeOut',75],['preFadeIn',76],['preDelay',85],['prePogo',86],
  ['preRing',131,0,65535],['preFrequency',131,16,65535],
] as const
const block=[
  ['preDc',9,1],['preInvert',81,1],['preEdge',83,1],['preCrossfade',84,4],
  ['preTrim',88,4],['preOffset',144,8],
] as const
type Key=keyof SampleProcessing
export const preFields:Key[]=[...controls.map(row=>row[0]),...block.map(row=>row[0])]
const flag=(k:Key):k is 'prePan'|'preClip'|'preSwap'|'preLoop'|'preDc'|'preInvert'=>
  k==='prePan'||k==='preClip'||k==='preSwap'||k==='preLoop'||k==='preDc'||k==='preInvert'
function bounds(k:Key,audio=false):readonly [number,number,number] {
  if(flag(k))return [0,1,0]
  if(k==='preEdge')return [0,5,audio?1:0]
  if(k==='preOffset')return [0,1,0]
  return preRanges[k]
}
function bias(k:Key) {return k==='preDelay'?2048:k==='prePogo'?256:0}
function raw(s:SamplerSettings|undefined,k:Key,audio=false) {
  if(k==='preLoop')return Number(s?.preLoop??!!s?.preCrossfade)
  return Number(s?.[k]??bounds(k,audio)[2])+bias(k)
}
function assign(c:Channel,k:Key,n:number) {
  const [lo,hi,neutral]=bounds(k)
  const value=n-bias(k)
  if(!(value>=lo&&value<=hi)||value===neutral&&k!=='preEdge'&&k!=='preLoop')return
  if(flag(k))(c.sampler??={})[k]=!!value
  else (c.sampler??={})[k]=value
}
export function readPre(c:Channel,id:number,value:number) {
  for(const [k,event,shift=0,mask=65535] of controls)if(event===id)
    assign(c,k,(value>>>shift)&mask)
}
export function writePre(out:{numeric:(id:number,n:number)=>void},c:Channel) {
  const values=new Map<number,number>([[70,c.reverse?2:0],[143,2]])
  for(const [k,id,shift=0] of controls)values.set(id,(values.get(id)??0)|(raw(c.sampler,k)<<shift))
  for(const [id,n] of values)out.numeric(id,n)
}

function get(d:DataView,off:number,size:number) {
  return size===1?d.getUint8(off):size===2?d.getUint16(off,true):size===8?d.getFloat64(off,true):d.getUint32(off,true)
}
function set(d:DataView,off:number,size:number,n:number) {
  if(size===1)d.setUint8(off,n)
  else if(size===2)d.setUint16(off,n,true)
  else if(size===8)d.setFloat64(off,n,true)
  else d.setUint32(off,n,true)
}
export function readPreBlock(c:Channel,d:DataView,audio:boolean) {
  for(const [key,at,size] of block)if((audio||key!=='preEdge')&&at+size<=d.byteLength)
    assign(c,key,get(d,at,size))
  if(d.byteLength<100)return
  // FL 24.1 and earlier wrote 192 ticks per quarter note as an integer.
  // FL 24.2 previews switched to float at the same offset. The supported
  // values have disjoint bit patterns in both encodings.
  const n=d.getUint32(96,true)
  const beats=(n<=65536*192?n:d.getFloat32(96,true))/192
  if(beats>=1/192&&beats<=65536)(c.sampler??={}).beats=beats
}
export function writePreBlock(c:Channel,d:DataView,audio:boolean,modern:boolean) {
  for(const [key,at,size] of block)set(d,at,size,raw(c.sampler,key,audio))
  const units=(c.sampler?.beats??(c.sampler?.sourceBpm??0)*sampleSeconds(c)/60)*192
  if(units>=1&&units<=65536*192){
    if(modern)d.setFloat32(96,units,true)
    else d.setUint32(96,Math.round(units),true)
    return true
  }
  return false
}

export function editPre(plan:FlChanges,a:Channel,b:Channel,field:(id:number)=>Field|undefined) {
  const sa=a.sampler,sb=b.sampler
  const audio=!!a.audioClip
  const changed=(k:Key)=>raw(sa,k,audio)!==raw(sb,k,audio)
  const time=(sa?.time??1)!==(sb?.time??1)
  const beats=sa?.beats!==sb?.beats||sa?.sourceBpm!==sb?.sourceBpm
  if(!time&&!beats&&!preFields.some(changed))return
  const type=field(21)
  if(!type||plan.data(type)[0]!==Number(audio)*4) {
    plan.block('These controls require an original Sampler channel or audio clip.')
    return
  }
  const unsafe=()=>plan.block('The original sample lacks an unambiguous matching precomputed or time control.')
  for(const [k,id,shift=0,mask=65535] of controls) {
    if(!changed(k))continue
    const f=field(id)
    if(!f){unsafe();continue}
    const d=plan.edit(f)
    const n=get(d,0,f.size)
    if(((n>>>shift)&mask)!==raw(sa,k)){unsafe();continue}
    set(d,0,f.size,(n&~(mask<<shift))|(raw(sb,k)<<shift))
  }
  const params=field(215)
  const d=params&&plan.edit(params)
  for(const [k,at,size] of block) {
    if(!changed(k))continue
    if(!d||at+size>d.byteLength||get(d,at,size)!==raw(sa,k,audio)){unsafe();continue}
    set(d,at,size,raw(sb,k,audio))
  }
  if(time) {
    if(!d||d.byteLength<108||Math.abs(d.getInt32(104,true)-10000*Math.log2(sa?.time??1))>1)unsafe()
    else d.setInt32(104,clamp(Math.round(10000*Math.log2(sb?.time??1)),-30000,30000),true)
  }
  if(beats) {
    const n=sb?.beats??(sb?.sourceBpm??0)*sampleSeconds(b)/60
    if(!d||d.byteLength<100||!sb?.beats&&sb?.sourceBpm&&!b.duration||n<0||n>65536||n>0&&n<1/192)unsafe()
    else {
      const prev=d.getUint32(96,true)
      const modern=prev?prev>65536*192:plan.layout.version>=24_002_099
      const before=(modern?d.getFloat32(96,true):prev)/192
      if(before!==(sa?.beats??0))unsafe()
      else if(modern)d.setFloat32(96,n*192,true)
      else d.setUint32(96,Math.round(n*192),true)
    }
  }
  if(time||beats)plan.support('Sample time and tempo fit')
  if(preFields.some(changed))plan.support('Precomputed sample effects and declick mode')
}
