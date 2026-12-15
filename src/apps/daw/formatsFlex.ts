import type { Channel } from './model'

// FLEX presets reference an installed pack. Only short plain labels, 128
// normalized controls and known revision flags are retained. Neither pack
// contents nor opaque binary data are read, cached or embedded.
export type FlexSettings=NonNullable<Channel['flex']>
export const flexLabel=(value:unknown):value is string=>typeof value==='string'&&
  !value.startsWith('.')&&!value.includes('..')&&/^[\p{L}\p{N} _+()\-'.]{0,160}$/u.test(value)
export function isFlexSettings(value:unknown):value is FlexSettings {
  const s=value as FlexSettings
  return !!s&&flexLabel(s.pack)&&flexLabel(s.preset)&&[0,2,3].includes(s.variant)&&
    ((s.revision===1&&s.flags===0&&s.mode===0)||
     (s.revision===2&&[0,1,0x20000,0x20001].includes(s.flags)&&[0,1].includes(s.mode)))&&
    Array.isArray(s.values)&&s.values.length===128&&Array.from(s.values).every(n=>Number.isFinite(n)&&n>=0&&n<=1)
}

export function writeFlex(s:FlexSettings) {
  if(!isFlexSettings(s))throw new Error('Invalid FLEX preset reference or controls.')
  const bytes=new Uint8Array(s.revision===2?2707:2626)
  const data=new DataView(bytes.buffer)
  const word=(at:number,n:number)=>data.setUint32(at,n,true)
  const block=(at:number,key:number,size:number)=>{word(at,key);word(at+4,size)}
  const text=new TextEncoder()
  word(0,1)
  block(4,1,2066)
  bytes.set(text.encode(s.pack),16)
  bytes.set(text.encode(s.preset),1041)
  word(2066,0x10001)
  word(2078,s.variant)
  block(2082,2,532)
  block(2094,0,520)
  word(2106,s.revision)
  word(2110,s.values.length)
  s.values.forEach((value,i)=>data.setFloat32(2114+i*4,value,true))
  if(s.revision===2) {
    block(2626,3,56)
    word(2638,s.flags)
    block(2694,4,1)
    bytes[2706]=s.mode
  }
  return bytes
}

export function readFlex(bytes:Uint8Array):FlexSettings|undefined {
  const extended=bytes.length===2707
  if(!extended&&bytes.length!==2626)return
  const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.length)
  const word=(at:number)=>view.getUint32(at,true)
  const text=new TextDecoder()
  const string=(at:number)=>text.decode(bytes.subarray(at,at+1025)).split('\0',1)[0]!
  const s={
    pack:string(16),preset:string(1041),variant:word(2078),revision:word(2106),
    values:Array.from({length:128},(_,i)=>view.getFloat32(2114+4*i,true)),
    flags:extended?word(2638):0,mode:extended?bytes[2706]!:0,
  }
  if(!isFlexSettings(s))return
  // Decline files with extra fields, alternate structures, malformed
  // strings or data after a string terminator.
  const encoded=writeFlex(s)
  if(bytes.length===encoded.length&&bytes.every((b,i)=>b===encoded[i]))return s
}
