import { invoke, isTauri } from '@tauri-apps/api/core'
import { keyBanks, keysBank } from './keysSettings'

export interface KeysZone {
  root:number; high:number; velocity:number
  audio:AudioBuffer; start:number; end:number
}
export interface KeySamples {
  name:string; zones:KeysZone[]; layers:number; rate:number; factor:number; releaseHigh:boolean
}
type SampleInfo={root:number;high:number;velocity:number;first:number;last:number;loop:number;file:string;looping:boolean}
type SetInfo=Omit<KeySamples,'zones'>&{raw:boolean;zones:SampleInfo[]}

function requireInfo(ok:unknown):asserts ok {
  if(!ok)throw new Error('Incomplete or invalid piano sample set.')
}
const enabled=(value:string|undefined)=>!['false','0','no'].includes(value?.toLowerCase()??'')
const field=(s:string|undefined,min:number,max:number)=>{
  const x=Number(s)
  requireInfo(s?.trim()&&Number.isInteger(x)&&x>=min&&x<=max)
  return x
}

export function parseWti(text:string):SetInfo {
  requireInfo(text.length<=65536)
  const parts=new Map<string,Map<string,string>>()
  let section:Map<string,string>|undefined
  for(const line of text.split(/\r?\n/)) {
    const header=/^\s*\[(\w+)\]\s*$/.exec(line)
    if(header){section=new Map();parts.set(header[1]!.toLowerCase(),section);continue}
    const value=/^\s*(\w+)\s*=(.*)$/.exec(line)
    if(value&&section)section.set(value[1]!.toLowerCase(),value[2]!.trim())
  }
  const info=parts.get('info'),velocity=parts.get('velocitylayers')
  requireInfo(info&&velocity)
  const name=info.get('name')
  const raw=info.get('filetype')==='raw'
  requireInfo(name&&name.length<=255&&(raw||info.get('filetype')==='riff'))
  const rate=field(info.get('samplerate'),8000,96000)
  const layers=field(velocity.get('count'),1,16)
  const n=field(info.get('samples'),1,128)
  requireInfo(n%layers===0)
  const zones:SampleInfo[]=[]
  let root=-1,high=-1,previous=info.get('samplefile')??''
  for(let i=0;i<n;i++) {
    const data=parts.get('sample'+i)
    requireInfo(data)
    if(!(i%layers)) {
      root=field(data.get('root'),0,127)
      high=field(data.get('high'),high+1,999)
    }
    const lower=field(velocity.get(String(i%layers)),i%layers?zones[i-1]!.velocity+1:0,127)
    const first=raw?field(data.get('pos'),0,4e6):0
    const last=raw?field(data.get('end'),first+1,4e6)+1:0
    const loop=raw?field(data.get('loop')||'0',0,last-first):0
    previous=data.get('name')||previous
    requireInfo(previous&&previous.length<=255&&!/[\\/\0]/.test(previous))
    zones.push({root,high,velocity:lower,first,last,loop,file:previous.toLowerCase(),
      looping:enabled(info.get('canloop'))&&enabled(data.get('canloop'))})
  }
  return {name,rate,layers,zones,raw,factor:field(info.get('velocityfactor')||'1',1,16),
    releaseHigh:enabled(info.get('releasehighnotes')??'false')}
}

const limit=24*1024*1024
export function keysRecords(buffer:ArrayBuffer){
  requireInfo(buffer.byteLength<=limit)
  const data=new DataView(buffer),decode=new TextDecoder('utf8',{fatal:true})
  const records=new Map<string,Uint8Array>()
  for(let i=0;i<data.byteLength;){
    requireInfo(i+6<=data.byteLength&&records.size<129)
    const n=data.getUint16(i,true),len=data.getUint32(i+2,true)
    i+=6
    requireInfo(n>0&&n<=255&&len>0&&i+n+len<=data.byteLength)
    const name=decode.decode(new Uint8Array(buffer,i,n)).toLowerCase()
    requireInfo(!records.has(name))
    records.set(name,new Uint8Array(buffer,i+n,len))
    i+=n+len
  }
  return records
}

function riffData(bytes:Uint8Array){
  const data=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength)
  const id=(i:number)=>String.fromCharCode(...bytes.subarray(i,i+4))
  requireInfo(id(0)==='RIFF'&&id(8)==='WAVE')
  let start=0,end=0,rate=0,payload=bytes
  for(let i=12;i+8<=bytes.byteLength;){
    const len=data.getUint32(i+4,true),n=i+8
    requireInfo(n+len<=bytes.byteLength)
    if(id(i)==='fmt '&&len>=16)rate=data.getUint32(n+4,true)
    if(id(i)==='smpl'&&len>=60&&data.getUint32(n+28,true)>0){
      start=data.getUint32(n+44,true)
      end=data.getUint32(n+48,true)+1
    }
    // FL Keys uses a Vorbis bitstream inside the Grand Piano RIFF data chunk.
    if(id(i)==='data'&&id(n)==='OggS')payload=bytes.subarray(n,n+len)
    i=n+len+(len&1)
  }
  requireInfo(rate>0)
  return {start:start/rate,end:end/rate,payload}
}

async function unpack(name:string,files:Map<string,Uint8Array>):Promise<KeySamples>{
  const header=[...files].find(([key])=>key.endsWith('.wti'))?.[1]
  requireInfo(header)
  const info=parseWti(new TextDecoder().decode(header))
  requireInfo(keysBank(info.name)===keysBank(name))
  const ctx=new OfflineAudioContext(1,1,info.rate)
  const zones:KeysZone[]=[]
  let samples=0
  for(const zone of info.zones) {
    const src=files.get(zone.file)
    requireInfo(src)
    let audio:AudioBuffer,start=0,end=0
    if(info.raw) {
      requireInfo(zone.last*2<=src.byteLength)
      const count=zone.last-zone.first
      requireInfo(count+samples<=16e6)
      audio=ctx.createBuffer(1,count,info.rate)
      const pcm=audio.getChannelData(0)
      const raw=new DataView(src.buffer,src.byteOffset+zone.first*2,count*2)
      for(let i=0;i<count;i++)pcm[i]=raw.getInt16(i*2,true)/32768
      if(zone.loop&&zone.looping){start=(count-zone.loop)/info.rate;end=count/info.rate}
    }else{
      const riff=riffData(src)
      try{audio=await ctx.decodeAudioData(riff.payload.slice().buffer)}
      catch(err){
        if(!isTauri())throw err
        const wave=await invoke<ArrayBuffer>('daw_decode_audio',riff.payload.slice())
        audio=await ctx.decodeAudioData(wave)
      }
      if(zone.looping&&riff.start<riff.end&&riff.end<=audio.duration+.0001) {
        start=riff.start
        end=Math.min(audio.duration,riff.end)
      }
    }
    samples+=audio.numberOfChannels*audio.length
    requireInfo(samples<=32e6)
    zones.push({root:zone.root,high:zone.high,velocity:zone.velocity,audio,start,end})
  }
  return {...info,zones}
}

export function selectKeysZone(bank:KeySamples,key:number,velocity:number) {
  const i=bank.zones.findIndex(zone=>key<=zone.high)
  let index=i<0?bank.zones.length-bank.layers:i
  for(let n=1;n<bank.layers;n++)if(velocity>=bank.zones[index+1]!.velocity)index++
  return bank.zones[index]!
}

// Cache only the four known banks, across live and offline audio contexts.
const sets=new Map<string,KeySamples>()
const tasks=new Map<string,Promise<KeySamples|undefined>>()
export const currentKeys=(name:string)=>sets.get(keysBank(name))
export async function loadKeys(name:string):Promise<KeySamples|undefined>{
  const id=keysBank(name)
  if(sets.has(id))return sets.get(id)
  if(!keyBanks.includes(id)||typeof window==='undefined'||!isTauri())return
  if(!tasks.has(id))tasks.set(id,invoke<ArrayBuffer>('daw_keys_bank',{name:id})
    .then(bytes=>unpack(id,keysRecords(bytes)))
    .then(bank=>{if(!sets.has(id))sets.set(id,bank);return sets.get(id)})
    .catch(()=>undefined))
  return tasks.get(id)
}

export async function loadKeysFolder(files:File[],name:string){
  const id=keysBank(name)
  requireInfo(keyBanks.includes(id))
  const index=new Map(files.map(f=>[f.name.toLowerCase(),f]))
  const descriptor=index.get((id===keyBanks[2]?'rhodes':id.toLowerCase())+'.wti')
  if(!descriptor||descriptor.size>65536)throw new Error('Select the Wavtables folder containing '+id+' and its .wti file.')
  const info=parseWti(await descriptor.text())
  requireInfo(keysBank(info.name)===id)
  let size=descriptor.size
  const raw=new Map([[descriptor.name.toLowerCase(),new Uint8Array(await descriptor.arrayBuffer())]])
  for(const {file} of info.zones) {
    if(raw.has(file))continue
    const source=index.get(file)
    if(!source)throw new Error('The selected folder is missing '+file+'.')
    size+=source.size
    requireInfo(size<=limit)
    raw.set(file,new Uint8Array(await source.arrayBuffer()))
  }
  const result=await unpack(id,raw)
  sets.set(id,result)
  return result
}
