import { clamp, type Channel } from './model'
import { Reader, safeName } from './formatsBinary'

export type SliceRegion={start:number;name:string;key:number;reverse:boolean}
export type SliceCues={rate:number;regions:SliceRegion[];beats:number;bpm:number}
export type SlicePatch=SliceCues & {
  plugin:'Slicex'|'Fruity Slicer'
  firstKey:number
  tune:number
  fit:number
  mode:number
  fadeIn:number
  fadeOut:number
  toEnd:boolean
}
const maxRegions=512
const num=(v:number,lo:number,hi:number)=>Number.isFinite(v)&&v>=lo&&v<=hi
const int=(v:number,lo:number,hi:number)=>Number.isInteger(v)&&num(v,lo,hi)
export function isSlicePatch(v:unknown):v is SlicePatch {
  if(!v||typeof v!=='object')return false
  const p=v as SlicePatch
  return (p.plugin==='Slicex'||p.plugin==='Fruity Slicer')&&int(p.rate,1000,768000)&&num(p.beats,0,999)
    &&num(p.bpm,10,999)&&num(p.tune,-120,120)&&num(p.fit,.25,4)&&int(p.mode,0,7)
    &&int(p.fadeIn,0,65536)&&int(p.fadeOut,0,65536)&&typeof p.toEnd==='boolean'&&int(p.firstKey,0,127)
    &&Array.isArray(p.regions)&&p.regions.length<=maxRegions
    &&p.regions.every((r,i)=>r&&int(r.start,0,0xffffffff)&&(!i||r.start>=p.regions[i-1]!.start)
      &&int(r.key,0,127+maxRegions)&&typeof r.name==='string'&&r.name.length<=160&&typeof r.reverse==='boolean')
}

export function cloneSlices(p:SlicePatch):SlicePatch {
  return {...p,regions:p.regions.map(r=>({...r}))}
}

function defaults(plugin:SlicePatch['plugin']):SlicePatch {
  return {plugin,rate:44100,beats:0,bpm:120,firstKey:60,tune:0,fit:1,mode:2,fadeIn:0,fadeOut:0,toEnd:false,regions:[]}
}

// Source positions stay in original frames. AudioBuffer lengths change with
// context sample rate, so convert to fractions at trigger time.
export function sliceVoice(c:Channel,pitch:number,duration:number):Channel|undefined {
  const patch=c.slices
  if(!patch||!(duration>0))return
  const index=patch.regions.findIndex(r=>r.key===Math.round(pitch))
  if(index<0)return
  const region=patch.regions[index]!
  const frames=duration*patch.rate
  const next=patch.toEnd?undefined:patch.regions[index+1]
  const end=next?Math.min(1,next.start/frames):1
  if(region.start/frames>=end)return
  return {...c,loopSample:false,tune:c.tune+patch.tune,
    sampler:{...c.sampler,root:region.key,mode:'stretch',time:patch.fit},
    sampleStart:region.start/frames,sampleEnd:end,reverse:region.reverse!==!!c.reverse}
}

export function resolveSlices(c:Channel,cues?:SliceCues) {
  const s=c.slices
  if(!s||s.regions.length||!cues?.regions.length)return
  Object.assign(s,cues,{regions:cues.regions.map((r,i)=>({...r,key:s.firstKey+i}))})
}

function chunks(bytes:Uint8Array,start:number,end:number,visit:(id:string,view:DataView)=>void) {
  const v=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength)
  for(let at=start,n=0;at+8<=end&&n<4096;n++) {
    const size=v.getUint32(at+4,true)
    if(size>end-at-8)break
    visit(String.fromCharCode(...bytes.subarray(at,at+4)),new DataView(bytes.buffer,bytes.byteOffset+at+8,size))
    at+=8+size+(size&1)
  }
}
const asBytes=(v:DataView)=>new Uint8Array(v.buffer,v.byteOffset,v.byteLength)

// Slicex uses the WAV's cue list for the first deck. Includes compressed
// RIFF containers whose marker positions refer to decoded PCM frames.
function waveInfo(bytes:Uint8Array) {
  if(bytes.length<12||String.fromCharCode(...bytes.subarray(0,4))!=='RIFF'
    ||String.fromCharCode(...bytes.subarray(8,12))!=='WAVE')return
  let rate=0,channels=0,bits=0,block=0,format=0,size=0,beats=0,bpm=120
  let loopStart=0,loopEnd=0
  const starts=new Map<number,number>()
  const labels=new Map<number,string>()
  const decoder=new TextDecoder()
  chunks(bytes,12,bytes.length,(id,d)=>{
    if(id==='fmt '&&d.byteLength>=16) {
      format=d.getUint16(0,true)
      channels=d.getUint16(2,true)
      rate=d.getUint32(4,true)
      block=d.getUint16(12,true)
      bits=d.getUint16(14,true)
    } else if(id==='data')size=d.byteLength
    else if(id==='smpl'&&d.byteLength>=60&&d.getUint32(28,true)>0&&d.getUint32(40,true)===0) {
      // An unbounded forward loop uses inclusive first and last frame indices.
      if(d.getUint32(56,true)===0){
        loopStart=d.getUint32(44,true)
        loopEnd=d.getUint32(48,true)+1
      }
    } else if(id==='acid'&&d.byteLength>=24) {
      const n=d.getUint32(12,true),t=d.getFloat32(20,true)
      if(n<=999)beats=n
      if(num(t,10,999))bpm=t
    } else if(id==='cue '&&d.byteLength>=4) {
      const count=d.getUint32(0,true)
      if(count>maxRegions||count*24+4>d.byteLength)return
      for(let at=4;at<4+count*24&&starts.size<maxRegions;at+=24) {
        if(d.getUint32(at+8,true)===0x61746164)starts.set(d.getUint32(at,true),d.getUint32(at+20,true))
      }
    } else if(id==='LIST'&&d.byteLength>=4&&d.getUint32(0,true)===0x6c746461) {
      chunks(asBytes(d),4,d.byteLength,(name,item)=>{
        if(name==='labl'&&item.byteLength>=5&&labels.size<maxRegions)
          labels.set(item.getUint32(0,true),safeName(decoder.decode(asBytes(item).subarray(4,644)),160))
      })
    }
  })
  if(!int(rate,1000,768000))return
  const regions=[...starts].sort((a,b)=>a[1]-b[1]).map(([id,start],i)=>({start,name:labels.get(id)??'',key:60+i,reverse:false}))
  const pcm=(format===1&&[8,16,24,32].includes(bits)||format===3&&bits===32)
    &&(channels===1||channels===2)&&block===channels*bits/8&&size%block===0
  const duration=pcm?size/block/rate:0
  const loop=loopEnd>loopStart+1&&(!duration||loopEnd<=size/block)?{start:loopStart/rate,end:loopEnd/rate}:undefined
  return {cues:{rate,beats,bpm,regions},duration,loop}
}

export function waveLoop(wav:Uint8Array) {return waveInfo(wav)?.loop}

export function waveRate(wav:Uint8Array) {
  return waveInfo(wav)?.cues.rate
}

export function waveTempo(wav:Uint8Array) {
  const cues=waveInfo(wav)?.cues
  return cues?.beats?{beats:cues.beats,bpm:cues.bpm}:undefined
}

export function sliceCues(wav:Uint8Array):SliceCues|undefined {
  const cues=waveInfo(wav)?.cues
  return cues?.regions.length?cues:undefined
}

type ParsedSlice={
  patch:SlicePatch
  file:string
  wave?:Uint8Array
  duration?:number
}
const leaf=(name:string)=>safeName(name.split(/[\\/]/).pop()??'',255)
function dataString(r:Reader,decoder:TextDecoder) {
  const len=r.byte()
  const size=len===255?r.dword(true):len
  if(size>8192)throw new Error('Oversized slice text.')
  return decoder.decode(r.take(size))
}

function readSlicex(r:Reader,v:number):ParsedSlice|undefined {
  if(v!==6&&v!==0x60003)return
  const patch=defaults('Slicex')
  r.take(20)
  patch.tune=clamp((r.dword(true)|0)/100,-120,120)
  r.take(67)
  const external=r.byte()
  const file=leaf(dataString(r,new TextDecoder()))
  // External states omit the length entirely. The next eight bytes can
  // already be a floating point value from the editor display state.
  if(external)return {patch,file}
  const wave=r.take(r.dword(true))
  const info=waveInfo(wave)
  if(!info)return {patch,file}
  const {duration,cues}=info
  Object.assign(patch,cues)
  if(!(duration>0&&duration<=86400))return {patch,file}
  return {patch,file,wave,duration}
}

function readFruity(r:Reader,v:number):ParsedSlice|undefined {
  if(v<1||v>16)return
  const patch=defaults('Fruity Slicer')
  const decoder=new TextDecoder(v>=14?'utf-8':'windows-1252')
  const integer=()=>r.dword(true)|0
  const float=()=>{
    const b=r.take(4)
    return new DataView(b.buffer,b.byteOffset,4).getFloat32(0,true)
  }
  const beats=v<12?integer()*(v<=6?4:1):float()
  const bpm=v<8?integer():float()
  if(num(beats,0,999))patch.beats=beats
  if(num(bpm,10,999))patch.bpm=bpm
  if(v>=9) {
    patch.tune=clamp(integer()/100,-12,12)
    patch.fit=2**(clamp(integer(),-20000,20000)/10000)
    const mode=integer()
    patch.mode=clamp(v<15&&mode>=2?mode+2:mode,0,7)
  }
  patch.fadeIn=clamp(integer(),0,65536)
  patch.fadeOut=clamp(integer(),0,65536)
  const file=leaf(dataString(r,decoder))
  const count=r.dword(true)
  if(count>maxRegions)return
  for(let i=0;i<count;i++) {
    const name=safeName(dataString(r,decoder),160)
    const start=r.dword(true)
    const key=v>=13?integer():-1
    if(v>=13)r.take(4)
    const reverse=v>=6&&!!r.byte()
    patch.regions.push({start,name,key,reverse})
  }
  r.byte()
  if(v>=2)patch.firstKey=clamp(r.dword(true),0,127)
  if(v>=3)patch.toEnd=!!r.byte()
  if(v>=4) {
    const rate=r.dword(true)
    if(int(rate,1000,768000))patch.rate=rate
  }
  if(v>=5)r.byte()
  if(v>=5&&v<=8&&r.byte())patch.fit=2
  if(v>=6&&v<=9) {
    const mode=r.byte()
    if(v<=8)patch.mode=clamp(mode>=2?mode+2:mode,0,7)
  }
  patch.regions.forEach((region,i)=>{if(region.key<0)region.key=patch.firstKey+i})
  if(!isSlicePatch(patch))return
  return {patch,file}
}

export function readSlices(name:string,bytes:Uint8Array) {
  try {
    const r=new Reader(bytes)
    const version=r.dword(true)
    return /^Slicex$/i.test(name)?readSlicex(r,version):readFruity(r,version)
  } catch {return}
}

export function attachSliceAudio(c:Channel,wav:Uint8Array,duration:number) {
  const parts=['data:audio/wav;base64,']
  for(let i=0;i<wav.length;i+=24576)parts.push(btoa(String.fromCharCode(...wav.subarray(i,i+24576))))
  c.sample=parts.join('')
  c.duration=duration
}

// Emit a fresh v15 Fruity Slicer state, including converted Slicex deck A.
// A preset references the external WAV, while a ZIP carries its own copy.
export function writeSlices(p:SlicePatch,filename:string,duration?:number) {
  if(!isSlicePatch(p))throw new Error('Invalid slice data.')
  const encoder=new TextEncoder()
  const out:number[]=[]
  const int=(n:number)=>out.push(n&255,n>>>8&255,n>>>16&255,n>>>24&255)
  const b=new DataView(new ArrayBuffer(4))
  const float=(n:number)=>{b.setFloat32(0,n,true);int(b.getUint32(0,true))}
  const text=(s:string)=>{
    const bytes=encoder.encode(s)
    if(bytes.length>=255){out.push(255);int(bytes.length)}
    else out.push(bytes.length)
    out.push(...bytes)
  }
  int(15)
  float(p.beats||clamp((duration??2)*p.bpm/60,1,999))
  float(p.bpm)
  int(Math.round(clamp(p.tune,-12,12)*100))
  int(Math.round(Math.log2(p.fit)*10000))
  int(p.mode)
  int(p.fadeIn)
  int(p.fadeOut)
  text(leaf(filename))
  int(p.regions.length)
  p.regions.forEach((region,i)=>{
    text(region.name)
    int(region.start)
    int(region.key===p.firstKey+i?-1:region.key)
    float(-1)
    out.push(+region.reverse)
  })
  out.push(1)
  int(p.firstKey)
  out.push(+p.toEnd)
  int(p.rate)
  out.push(0,1,0)
  int(0)
  return Uint8Array.from(out)
}
