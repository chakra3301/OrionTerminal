import { clamp, type Channel } from './model'
import { cloneDirectWave, isDirectWavePatch, type DirectWavePatch, type DirectWaveZone } from './formatsDirectWave'
import type { SoundFontSample } from './font'

// DirectWave stores one planar float buffer per zone, including duplicates.
// Estimate the expanded stream before allocating any PCM. A large instrument
// may still be represented by one rendered key in a playable exchange ZIP.
const MiB=1024*1024
const maxAudio=48*MiB
const signature='data:audio/wav;base64,'
type Source={
  url:string
  offset:number
  channels:number
  frames:number
  rate:number
  bytes:number
  float:boolean
  size:number
}
export type WavePlan={patch:DirectWavePatch; sources?:Source[]}

function source(url:string):Source|undefined {
  if(!url.startsWith(signature)||url.length>96*MiB)return
  const base=signature.length
  const total=Math.floor((url.length-base)*3/4)-(url.endsWith('==')?2:url.endsWith('=')?1:0)
  const header=atob(url.slice(base,base+65536))
  if(header.slice(0,4)!=='RIFF'||header.slice(8,12)!=='WAVE')return
  const view=new DataView(Uint8Array.from(header,c=>c.charCodeAt(0)).buffer)
  const u16=(at:number)=>view.getUint16(at,true)
  const u32=(at:number)=>view.getUint32(at,true)
  if(u32(4)+8>total)return
  let channels=0,rate=0,bytes=0,float=false
  for(let pos=12;pos+8<=header.length;) {
    const tag=header.slice(pos,pos+4)
    const length=u32(pos+4)
    const offset=pos+8
    if(offset+length>total)return
    if(tag==='fmt ') {
      if(length<16||offset+length>header.length)return
      const code=u16(offset)===65534&&length>=40?u16(offset+24):u16(offset)
      channels=u16(offset+2)
      rate=u32(offset+4)
      bytes=u16(offset+14)/8
      if((channels!==1&&channels!==2)||u16(offset+12)!==bytes*channels||rate<400||rate>192000)return
      float=code===3
      if(float?bytes!==4&&bytes!==8:code!==1||![1,2,3,4].includes(bytes))return
    } else if(tag==='data'&&channels) {
      const frames=length/(channels*bytes)
      if(!Number.isSafeInteger(frames)||frames<1||frames>rate*3600||total-length>MiB)return
      return {url,offset,channels,frames,rate,bytes,float,size:(frames+512)*channels*4}
    }
    pos=offset+length+(length&1)
  }
}

function loop(sample:SoundFontSample,src:Source) {
  const loopEnd=clamp(Math.round((sample.loopEnd??0)*src.rate),0,src.frames)
  const loopStart=clamp(Math.round((sample.loopStart??0)*src.rate),0,loopEnd)
  return loopEnd>loopStart?{loopStart,loopEnd}:{loopStart:0,loopEnd:0}
}

function plan(c:Channel,limit:number) {
  const font=c.font!
  const zones=c.directWave?.zones??font.zones
  if(!zones.length||zones.length>128)return
  const patch:DirectWavePatch=c.directWave?cloneDirectWave(c.directWave):{
    name:font.preset||c.name.slice(0,128),volume:1,zones:[],
  }
  const sources:Source[]=[]
  const known=new Map<number,Source>()
  let size=0
  for(let i=0;i<zones.length;i++) {
    const index=c.directWave?c.directWave.zones[i]?.linked:font.zones[i]?.source
    if(index===undefined)return
    const sample=font.samples[index]
    if(!sample)return
    const src=known.get(index)??source(sample.sample)
    if(!src||size+src.size>limit)return
    known.set(index,src)
    size+=src.size
    sources.push(src)
    const {frames,rate,channels}=src
    const metadata={frames,rate,channels,...loop(sample,src)}
    if(c.directWave) {
      Object.assign(patch.zones[i]!,metadata)
      continue
    }
    const z=font.zones[i]!
    // Account for coarse transposition with the root key, leaving a
    // residual fine adjustment inside DirectWave's ±12 semitone range.
    const fine=sample.tune+z.tune
    const scale=z.scale??1
    const root=scale&&Math.abs(fine)>12?clamp(sample.root-Math.round(fine/scale),0,127):sample.root
    const tune=fine+(root-sample.root)*scale
    if(Math.abs(tune)>12)return
    const time=(seconds:number)=>Math.min(1,(seconds/10)**.25)
    const {low,high,velMin,velMax,volume,pan}=z
    patch.zones.push({
      ...metadata,filename:'Orion zone '+(i+1)+'.wav',low,high,velMin,velMax,volume,pan,root,tune,scale,
      envelope:[time(z.attack),time(z.decay),Math.sqrt(z.sustain),time(z.release)],
    })
  }
  if(!isDirectWavePatch(patch))return
  return {patch,sources,size}
}

export function wavePlans(channels:Channel[]) {
  const plans=new Map<string,WavePlan>()
  let remaining=maxAudio
  for(const c of channels) {
    if(c.font) {
      const prepared=plan(c,remaining)
      if(prepared) {
        plans.set(c.id,prepared)
        remaining-=prepared.size
        continue
      }
    }
    // A partially linked DirectWave bank still holds its key assignments.
    // Keep just the references for score exchange, without absolute paths.
    if(c.directWave&&isDirectWavePatch(c.directWave))plans.set(c.id,{patch:c.directWave})
  }
  return plans
}

function planar(s:Source) {
  const {frames,channels,bytes,float}=s
  const file=atob(s.url.slice(signature.length))
  const decoded=new Uint8Array(file.length)
  for(let i=0;i<file.length;i++)decoded[i]=file.charCodeAt(i)
  const raw=new DataView(decoded.buffer)
  const output=new Uint8Array(s.size)
  const data=new DataView(output.buffer)
  let at=s.offset
  for(let i=0;i<frames;i++)for(let ch=0;ch<channels;ch++,at+=bytes) {
    const sample=float?(bytes===4?raw.getFloat32(at,true):raw.getFloat64(at,true)):
      bytes===1?(raw.getUint8(at)-128)/128:
      bytes===2?raw.getInt16(at,true)/32768:
      bytes===3?(raw.getUint16(at,true)+raw.getInt8(at+2)*65536)/8388608:raw.getInt32(at,true)/2147483648
    if(!Number.isFinite(sample))throw new Error('Invalid PCM in a DirectWave sample.')
    data.setFloat32(((frames+512)*ch+256+i)*4,clamp(sample,-1,1),true)
  }
  return output
}
const zeros=(n:number)=>new Uint8Array(n)
const text=(name:string)=>new TextEncoder().encode(name)
function join(...records:Uint8Array[]) {
  const data=zeros(records.reduce((n,r)=>n+r.length,0))
  let pos=0
  for(const item of records){data.set(item,pos);pos+=item.length}
  return data
}
function numbers(float:boolean,values:number[]) {
  const out=zeros(4*values.length)
  const data=new DataView(out.buffer)
  values.forEach((n,i)=>float?data.setFloat32(i*4,n,true):data.setUint32(i*4,n,true))
  return out
}
const words=(...values:number[])=>numbers(false,values)
const floats=(...values:number[])=>numbers(true,values)
function block(tag:number,...items:Uint8Array[]) {
  return join(words(tag,items.reduce((n,it)=>n+it.length,0),0),...items)
}
function zone(z:DirectWaveZone,src?:Source) {
  const file=z.filename
  const keys=Uint8Array.of(z.root,z.low,z.high,z.velMin,z.velMax)
  const controls=block(500,keys,zeros(4),floats(z.volume,.5+.5*z.pan),words(src?1:0,512))
  const audio=block(503,words(z.frames,0,z.channels,src?4:16),floats(z.rate),words(z.loopEnd?2:0,z.loopStart,z.loopEnd,0,src?32:16))
  return block(3,
    controls,block(501,text(file.replace(/\.(?:wav|wv|flac)$/i,''))),block(502,text(file)),audio,
    block(504,floats(.5+(z.tune??0)/24),words(Math.round(100*(z.scale??1))<<16)),
    block(505,zeros(2),floats(.5,.5,1)),block(506,floats(.5,.5,.5,1),zeros(32)),
    ...Array(2).fill(block(507,words(0),floats(.5,.5,0,0))),block(508,zeros(2)),
    block(509,floats(...z.envelope)),
    ...[510,511,512,513].map(t=>block(t,zeros(1),floats(0,1))),
    ...Array(2).fill(block(514,floats(0,.5,.5,.25))),
    ...Array(2).fill(block(515,words(0),floats(.5,1,0,0))),
    // Matrix source 2 controls velocity and destination 2 is amplitude.
    block(516,words(z.fixedVelocity?0:0x20002),floats(z.fixedVelocity?.5:z.velocityAmount??1)),
    ...Array(15).fill(block(516,words(0),floats(.5))),...(src?[block(517,planar(src))]:[]),block(4),
  )
}

// Construct a single-program v38 bank, suppressing extra modulation,
// plugin effects and original system paths. Zone audio is converted from
// PCM into an independent float representation using 256 guard samples.
export function writeDirectWave({patch:d,sources}:WavePlan) {
  if(!isDirectWavePatch(d))throw new Error('Invalid DirectWave instrument')
  const tracks=Array.from({length:16},(_,i)=>{
    const data=zeros(628)
    const v=new DataView(data.buffer)
    v.setUint32(0,i,true)
    v.setUint32(4,60,true)
    v.setUint32(520,i,true)
    v.setUint32(532,200,true)
    data.set(floats(100/127,.5,1),572)
    return block(5,data)
  })
  const zones=d.zones.map((z,i)=>zone(z,sources?.[i]))
  const controls=join(
    block(104,zeros(10)),block(105,zeros(2),floats(.75,.75,.5,.75)),
    block(106,zeros(1),floats(.25,.5,.75,.25)),block(107,zeros(1),floats(.25,.5,.25,0)),
    ...Array(2).fill(block(108,words(0),floats(.1,1,0,0))),
    ...Array(4).fill(block(109,words(0))),
    ...Array.from({length:100},(_,i)=>block(110,words(i),Uint8Array.of(0),floats(1,0))),
  )
  const name=text(d.name.replace(/[\u0000-\u001f]/g,' ').trim().slice(0,128)||'DirectWave')
  const program=block(1,
    block(100,zeros(6),floats(d.volume,0),words(zones.length),zeros(12)),
    block(102,name),block(103),controls,...zones,block(2),
  )
  return join(words(38),block(6,words(sources?16:0),zeros(12)),block(518,Uint8Array.of(1),zeros(5),Uint8Array.of(sources?1:0)),...tracks,program)
}
