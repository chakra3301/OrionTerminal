import { zlibSync } from 'fflate'
import { inflatePatch, patchLimit } from './formatsInflate'
import { readSytrus } from './formatsSytrus'
import { readOgun } from './formatsOgun'

// Only opt into recompression after the matching native decoder accepted
// the complete state. A bad stream is still available for an opaque copy.
export function compressedPreset(name:string,source:Uint8Array) {
  const sytrus=/^Sytrus$/i.test(name)
  if(!sytrus&&!/^(?:Ogun|Autogun)$/i.test(name))return
  const valid=(b:Uint8Array)=>sytrus?readSytrus(b,120):readOgun(b,120,/^Autogun$/i.test(name))
  if(!valid(source))return
  const unpack=(b:Uint8Array)=>sytrus?inflatePatch(b):inflatePatch(b,2*1024*1024,1024)
  const data=unpack(source)
  if(!data)return
  // A zlib reader can stop at the first member and ignore trailing bytes.
  // Decline edits if dropping the byte before Adler-32 still decodes.
  const shorter=Uint8Array.from(source.subarray(1))
  shorter.set(source.subarray(0,source.length-5))
  try {if(unpack(shorter))return} catch { /* Expected: truncated member. */ }
  const encode=(edited:Uint8Array)=>{
    const payload=zlibSync(edited,{level:6})
    if(payload.length+4>(sytrus?patchLimit:1024*1024))
      throw new Error('The compressed preset exceeds its original format limit.')
    const out=new Uint8Array(payload.length+4)
    out.set(source.subarray(0,4))
    out.set(payload,4)
    const check=unpack(out)
    if(!check||check.byteLength!==edited.length||edited.some((value,i)=>value!==check.getUint8(i))||!valid(out))
      throw new Error('The edited preset did not pass decompression checks.')
    return out
  }
  return {sytrus,data:new Uint8Array(data.buffer,data.byteOffset,data.byteLength),encode}
}
