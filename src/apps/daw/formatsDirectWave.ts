import { clamp, type Channel } from './model'
import { rememberReference } from './formatsReference'
import { Reader, safeName } from './formatsBinary'
import type { SoundFontSample, SoundFontZone } from './font'

import { zoneEnvelope } from './directWaveControls'

export interface DirectWaveZone {
  filename:string
  root:number
  low:number
  high:number
  velMin:number
  velMax:number
  volume:number
  pan:number
  rate:number
  frames:number
  channels:number
  loopStart:number
  loopEnd:number
  envelope:number[]
  tune?:number
  scale?:number
  velocityAmount?:number
  fixedVelocity?:boolean
  linked?:number
}
export interface DirectWavePatch {
  name:string
  volume:number
  zones:DirectWaveZone[]
}
export function cloneDirectWave(d:DirectWavePatch):DirectWavePatch {
  return {...d,zones:d.zones.map(z=>({...z,envelope:z.envelope.slice()}))}
}
const range=(x:number,min=0,max=1)=>Number.isFinite(x)&&x>=min&&x<=max
const integer=(x:number,min=0,max=127)=>Number.isInteger(x)&&range(x,min,max)
const leaf=(s:string)=>typeof s==='string'&&s.length>4&&s.length<=255&&!/[<>:"/\\|?*%\u0000-\u001f]/.test(s)&&/\.(?:wav|wv|flac)$/i.test(s)
export function isDirectWavePatch(value:unknown):value is DirectWavePatch {
  const d=value as DirectWavePatch
  return !!d&&typeof d.name==='string'&&d.name.length<=128&&range(d.volume)&&Array.isArray(d.zones)&&
    d.zones.length>0&&d.zones.length<=128&&Array.from(d.zones).every(z=>
      !!z&&leaf(z.filename)&&integer(z.root)&&integer(z.low)&&integer(z.high,z.low)&&
      integer(z.velMin)&&integer(z.velMax,z.velMin)&&range(z.volume)&&range(z.pan,-1,1)&&
      integer(z.rate,400,192000)&&integer(z.frames,1,3600*z.rate)&&integer(z.channels,1,2)&&
      integer(z.loopStart,0,z.frames)&&integer(z.loopEnd,z.loopStart,z.frames)&&
      range(z.tune??0,-12,12)&&range(z.scale??1,0,1.2)&&range(z.velocityAmount??1)&&
      (z.fixedVelocity===undefined||typeof z.fixedVelocity==='boolean')&&
      Array.isArray(z.envelope)&&z.envelope.length===4&&Array.from(z.envelope).every(n=>range(n))&&
      (z.linked===undefined||integer(z.linked)))
}

export function waveId(channel:Channel,index:number) {
  return channel.id+'/wave/'+index
}
export function waveReferences(channel:Channel) {
  return channel.directWave?.zones.flatMap((zone,index)=>zone.linked!==undefined&&channel.font?.samples[zone.linked]
    ? [] : [{id:waveId(channel,index),source:zone.filename,index}])??[]
}

// Convert a decoded sample zone to the same multi-sample engine used by
// SoundFonts. Keep metadata as a separate, editable reference for relinking.
export function linkWave(c:Channel,index:number,audio:{sample:string;duration:number}) {
  const d=c.directWave,z=d?.zones[index]
  if(!d||!z||!range(audio.duration,1/192000,3600))return false
  const font=c.font??{bank:0,program:0,preset:d.name,samples:[],zones:[]}
  if(z.linked!==undefined&&font.samples[z.linked])return false
  if(font.samples.length>=128||font.samples.reduce((n,s)=>n+s.sample.length,audio.sample.length)>96*1024*1024)return false
  const mark=audio.sample.indexOf(';base64,')
  if(mark<0||mark>96||!audio.sample.startsWith('UklGR',mark+8))return false
  const sample:SoundFontSample={
    sample:'data:audio/wav;base64,'+audio.sample.slice(mark+8),duration:audio.duration,root:z.root,tune:0,
  }
  if(z.loopEnd>z.loopStart&&z.loopEnd/z.rate<=audio.duration+.0001) {
    sample.loopStart=z.loopStart/z.rate
    sample.loopEnd=Math.min(z.loopEnd/z.rate,audio.duration)
    if(sample.loopStart>=sample.loopEnd){delete sample.loopStart;delete sample.loopEnd}
  }
  const source=font.samples.length
  const {low,high,velMin,velMax,pan}=z
  // Keep the squared sustain in the common sample-zone model. Playback
  // restores the original modulation ramp and time constants.
  const zone:SoundFontZone={
    source,low,high,velMin,velMax,pan,tune:z.tune??0,scale:z.scale,volume:z.volume*d.volume,
    ...zoneEnvelope(z),
  }
  c.font={...font,samples:[...font.samples,sample],zones:[...font.zones,zone]}
  c.voice='sample'
  z.linked=source
  return true
}

const data=(p:Uint8Array)=>new DataView(p.buffer,p.byteOffset,p.byteLength)
function* blocks(bytes:Uint8Array,budget:{remaining:number}) {
  const r=new Reader(bytes)
  while(r.remaining) {
    const tag=r.dword(true),size=r.dword(true)
    if(r.dword(true)||--budget.remaining<0)throw new Error('Invalid DirectWave data')
    yield {tag,bytes:r.take(size)}
  }
}

const decoder=new TextDecoder()
function readZone(bytes:Uint8Array,budget:{remaining:number}) {
  const fields=new Map<number,Uint8Array>()
  let velocityAmount:number|undefined
  for(const item of blocks(bytes,budget)) {
    fields.set(item.tag,item.bytes)
    if(item.tag===516&&item.bytes.length===8) {
      const mapping=data(item.bytes)
      if(mapping.getUint32(0,true)===0x20002)velocityAmount=mapping.getFloat32(4,true)
    }
  }
  const params=fields.get(500),path=fields.get(502),audio=fields.get(503),envelope=fields.get(509)
  if(params?.length!==25||!path||path.length>4096||audio?.length!==40||envelope?.length!==16)return
  const filename=safeName(decoder.decode(path).split(/[\\/]/).at(-1)!,255)
  const p=data(params),s=data(audio)
  const loop=s.getUint32(20,true)
  const zone:DirectWaveZone={
    filename,velocityAmount:velocityAmount??.5,root:params[0]!,low:params[1]!,high:params[2]!,velMin:params[3]!,velMax:params[4]!,
    volume:p.getFloat32(9,true),pan:p.getFloat32(13,true)*2-1,
    rate:s.getFloat32(16,true),frames:s.getUint32(0,true),channels:s.getUint32(8,true),
    loopStart:loop?s.getUint32(24,true):0,loopEnd:loop?s.getUint32(28,true):0,
    envelope:Array.from({length:4},(_,i)=>data(envelope).getFloat32(i*4,true)),
  }
  if(velocityAmount===undefined)zone.fixedVelocity=true
  const tuning=fields.get(504)
  if(tuning?.length===8) {
    const a=data(tuning)
    const tune=(a.getFloat32(0,true)-.5)*24, scale=a.getUint16(6,true)
    if(tune&&range(tune,-12,12))zone.tune=tune
    if(scale!==100&&scale<=120)zone.scale=scale/100
  }
  rememberReference(zone,decoder.decode(path))
  return {zone,embedded:fields.get(517)}
}

// DirectWave v37/38 is a bank of length-delimited program and zone
// records. Read only program 1. Never open the paths saved inside an FLP.
export function readDirectWave(bytes:Uint8Array) {
  if(bytes.length<4||![37,38].includes(data(bytes).getUint32(0,true)))return
  const budget={remaining:24000}
  const d:DirectWavePatch={name:'DirectWave',volume:1,zones:[]}
  const embedded=new Map<number,Uint8Array>()
  try {
    for(const item of blocks(bytes.subarray(4),budget)) {
      if(item.tag!==1)continue
      let count=0
      for(const {tag,bytes:b} of blocks(item.bytes,budget)) {
        if(tag===100&&b.length===30) {
          count=data(b).getUint32(14,true)
          d.volume=data(b).getFloat32(6,true)
        }
        if(tag===102)d.name=safeName(decoder.decode(b.subarray(0,512)),128)||d.name
        if(tag===3) {
          if(d.zones.length>=128)return
          const parsed=readZone(b,budget)
          if(!parsed)return
          if(parsed.embedded)embedded.set(d.zones.length,parsed.embedded)
          d.zones.push(parsed.zone)
        }
      }
      if(count!==d.zones.length||!isDirectWavePatch(d))return
      return {patch:d,embedded}
    }
  } catch {return}
}

// A self-contained zone holds planar floats. Each channel has 256 guard
// frames before and after the audio. Pack it into a standard PCM16 WAVE.
export function embeddedWave(z:DirectWaveZone,body:Uint8Array) {
  const {frames,channels,rate}=z
  const stride=frames+512
  if(body.length!==stride*channels*4||body.length>64*1024*1024)return
  const raw=data(body)
  return wavePcm(channels,frames,rate,(j,i)=>raw.getFloat32((stride*j+256+i)*4,true))
}

// Embedded banks and decoded FLAC/WavPack files share the same byte limit,
// finite sample checks and interleaved PCM representation.
export function wavePcm(channels:number,frames:number,rate:number,read:(channel:number,index:number)=>number) {
  if(!integer(channels,1,2)||!integer(rate,400,192000)||!integer(frames,1,rate*3600)||
    frames*channels*2>64*1024*1024)return
  const block=channels*2
  const wav=new Uint8Array(44+frames*block)
  const d=data(wav)
  wav.set([82,73,70,70,0,0,0,0,87,65,86,69,102,109,116,32,16,0,0,0,1,0,channels,0])
  d.setUint32(4,wav.length-8,true)
  d.setUint32(24,rate,true)
  d.setUint32(28,rate*block,true)
  d.setUint16(32,block,true)
  d.setUint16(34,16,true)
  wav.set([100,97,116,97],36)
  d.setUint32(40,wav.length-44,true)
  for(let j=0;j<channels;j++)for(let i=0;i<frames;i++) {
    const x=read(j,i)
    if(!Number.isFinite(x))return
    d.setInt16(44+block*i+j*2,Math.round(clamp(x,-1,1)*32767),true)
  }
  const parts=['data:audio/wav;base64,']
  for(let i=0;i<wav.length;i+=24576)parts.push(btoa(String.fromCharCode(...wav.subarray(i,i+24576))))
  return {sample:parts.join(''),duration:frames/rate}
}
