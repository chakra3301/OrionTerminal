// ISO BMFF with one AVC picture or one AAC-LC packet per chunk. Sample
// offsets point into a single interleaved mdat. The movie is indexed
// before that data so players can seek without reading the whole file.
export type Packet={data:Uint8Array<ArrayBuffer>;timestamp:number;key:boolean}
export type Movie={
  video:Packet[];audio:Packet[];avc:Uint8Array<ArrayBuffer>
  width:number;height:number;frames:number;priming:number;bitrate:number
}
export const movieRate=48000
const pad=(n:number)=>new Uint8Array(n)
const ascii=(s:string)=>new TextEncoder().encode(s)
const bytes=(...n:number[])=>Uint8Array.from(n)
const u16=(n:number)=>bytes(n>>>8,n)
const u32=(n:number)=>bytes(n>>>24,n>>>16,n>>>8,n)
function block(...chunks:Uint8Array[]){
  const b=pad(chunks.reduce((n,x)=>n+x.length,0))
  let off=0
  for(const c of chunks){b.set(c,off);off+=c.length}
  return b
}
function atom(type:string,...data:Uint8Array[]){
  const n=data.reduce((sum,item)=>sum+item.length,8)
  return block(u32(n),ascii(type),...data)
}
function full(type:string,flags:number,...data:Uint8Array[]){return atom(type,u32(flags),...data)}
function numbers(values:number[]){
  const result=pad(4*values.length),v=new DataView(result.buffer)
  for(let i=0;i<values.length;i++)v.setUint32(i*4,values[i]!)
  return result
}
function counted(values:number[]){return block(u32(values.length),numbers(values))}
const identity=numbers([65536,0,0,0,65536,0,0,0,0x40000000])
const entry=block(pad(6),u16(1))
function avcDescription(m:Movie){
  return atom('avc1',entry,pad(16),u16(m.width),u16(m.height),u32(72<<16),u32(72<<16),
    pad(4),u16(1),pad(32),u16(24),u16(0xffff),atom('avcC',m.avc),atom('pasp',u32(1),u32(1)))
}
const descriptor=(tag:number,data:Uint8Array)=>block(bytes(tag,data.length),data)
function aacDescription(m:Movie){
  // AAC-LC, frequency index 3 (48 kHz), 2 channels. Browsers return
  // either a decoder-specific payload or a full ES descriptor. Derive
  // this from the explicit encoder contract so both write the same track.
  const config=descriptor(5,bytes(0x11,0x90))
  const audio=descriptor(4,block(bytes(0x40,0x15,0,0x20,0),u32(m.bitrate),u32(m.bitrate),config))
  const es=descriptor(3,block(u16(2),bytes(0),audio,descriptor(6,bytes(2))))
  return atom('mp4a',entry,pad(8),u16(2),u16(16),pad(4),u32(movieRate*65536),full('esds',0,es))
}
function sampleTimes(units:number[]){
  const pairs:number[]=[]
  for(const n of units){
    if(n<=0||!Number.isInteger(n))throw Error('Invalid video frame timing.')
    if(pairs.length&&pairs[pairs.length-1]===n)pairs[pairs.length-2]=pairs[pairs.length-2]!+1
    else pairs.push(1,n)
  }
  return full('stts',0,u32(pairs.length/2),numbers(pairs))
}
function track(m:Movie,video:boolean,offset:Map<Packet,number>){
  const packets=video?m.video:m.audio
  const duration=video?m.frames:packets.length*1024
  const samples=video?packets.map(p=>Math.round(p.timestamp*movieRate/1e6)):[]
  const times=video?samples.map((n,i)=>(samples[i+1]??m.frames)-n):packets.map(()=>1024)
  const indices=video?packets.flatMap((p,i)=>p.key?[i+1]:[]):[]
  const tkhd=full('tkhd',7,pad(8),u32(video?1:2),pad(4),u32(m.frames),pad(8),
    pad(4),u16(video?0:256),pad(2),identity,u32(video?m.width*65536:0),u32(video?m.height*65536:0))
  const edit=video?pad(0):atom('edts',full('elst',0,u32(1),u32(m.frames),u32(m.priming),u32(65536)))
  const mdhd=full('mdhd',0,pad(8),u32(movieRate),u32(duration),u16(0x55c4),pad(2))
  const hdlr=full('hdlr',0,pad(4),ascii(video?'vide':'soun'),pad(12),ascii(video?'Orion Visualizer':'Orion Stereo'),pad(1))
  const info=video?full('vmhd',1,pad(8)):full('smhd',0,pad(4))
  const dinf=atom('dinf',full('dref',0,u32(1),full('url ',1)))
  const stbl=atom('stbl',
    full('stsd',0,u32(1),video?avcDescription(m):aacDescription(m)),
    sampleTimes(times),video?full('stss',0,counted(indices)):pad(0),
    full('stsc',0,numbers([1,1,1,1])),
    full('stsz',0,pad(4),counted(packets.map(p=>p.data.length))),
    full('stco',0,counted(packets.map(p=>offset.get(p)??0))))
  return atom('trak',tkhd,edit,atom('mdia',mdhd,hdlr,atom('minf',info,dinf,stbl)))
}
export function videoFile(m:Movie){
  if(m.avc[0]!==1||!m.video[0]?.key||m.video[0].timestamp!==0||m.frames<1||
    m.audio.length*1024<m.priming+m.frames)throw Error('The encoders returned an incomplete movie.')
  const head=atom('ftyp',ascii('isom'),u32(512),ascii('isomiso2avc1mp41'))
  const header=full('mvhd',0,pad(8),u32(movieRate),u32(m.frames),u32(65536),u16(256),pad(10),identity,pad(24),u32(3))
  const offset=new Map<Packet,number>()
  const moov=()=>atom('moov',header,track(m,true,offset),track(m,false,offset))
  const streams=[...m.video,...m.audio].sort((a,b)=>a.timestamp-b.timestamp)
  const start=head.length+moov().length+8
  let i=start
  for(const p of streams){offset.set(p,i);i+=p.data.length}
  if(i>256*1024*1024)throw Error('Movie exceeds 256 MiB. Choose a shorter selection or lower bitrate.')
  return new Blob([head,moov(),u32(i-start+8),ascii('mdat'),...streams.map(p=>p.data)],{type:'video/mp4'})
}
