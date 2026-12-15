import { legacyNames, legacyUnits, type LegacyVoice } from './classicLegacy'
import type { ClassicPatch } from './classicSynth'

const view=(b:Uint8Array)=>new DataView(b.buffer,b.byteOffset,b.length)

// Only finite numeric patch data is translated. In particular the second
// chunk of Kepler Exo is a host-specific trailer, unrelated to its timbre.
export function readLegacy(kind:LegacyVoice,b:Uint8Array):ClassicPatch|undefined{
  const v=view(b),word=(i:number)=>v.getInt32(i,true)
  const name=legacyNames[kind]
  if(kind==='keplerexo'){
    if(b.length!==793||word(0)!==1||word(4)!==1||word(8)!==709||word(12)!==0||
      word(16)!==0||word(20)!==697||word(24)!==0||word(28)!==9||
      new TextDecoder().decode(b.subarray(32,41))!=='Kepler-2\0'||
      ![1,2].includes(word(41))||word(45)!==151||word(653)!==1||word(657)!==8||
      word(725)!==2||word(729)!==56||word(733)!==0)return
    const values=Array.from({length:151},(_,i)=>v.getFloat32(49+4*i,true))
    for(let i=0;i<16;i++)values.push((word(661+4*i)+1)/(i%2?258:24))
    return {kind,name,values}
  }
  if(kind==='simsynth'){
    if(b.length!==564)return
    const values=Array.from({length:45},(_,i)=>v.getFloat64(8*i,true)/legacyUnits(kind,i))
    for(let i=59;i<=77;i++)values[i]=word(400+4*(i-50))
    values.fill(0,45,59)
    values.push(word(560)/15)
    return {kind,name,values}
  }
  if(kind==='plucked'&&b.length===20){
    const values=Array.from({length:5},(_,i)=>word(4*i)/legacyUnits(kind,i))
    return {kind,name,values}
  }
}
export function writeLegacy(kind:LegacyVoice,values:number[]){
  if(kind==='keplerexo'){
    const b=new Uint8Array(793),v=view(b)
    ;[1,1,709,0,0,697,0,9].forEach((n,i)=>v.setUint32(i*4,n,true))
    b.set(new TextEncoder().encode('Kepler-2'),32)
    v.setUint32(41,2,true)
    v.setUint32(45,151,true)
    for(let i=0;i<151;i++)v.setFloat32(49+i*4,values[i]!,true)
    v.setUint32(653,1,true)
    v.setUint32(657,8,true)
    for(let i=0;i<16;i++)v.setInt32(661+4*i,Math.round(values[151+i]!*(i%2?258:24))-1,true)
    v.setUint32(725,2,true)
    v.setUint32(729,56,true)
    return b
  }
  if(kind==='simsynth'){
    const b=new Uint8Array(564),v=view(b)
    for(let i=0;i<45;i++)v.setFloat64(8*i,values[i]!*legacyUnits(kind,i),true)
    for(let i=59;i<=77;i++)v.setInt32(400+4*(i-50),Math.round(values[i]!),true)
    v.setInt32(560,Math.round(values[78]!*15),true)
    return b
  }
  const b=new Uint8Array(20),v=view(b)
  values.forEach((x,i)=>v.setInt32(i*4,Math.round(x*legacyUnits(kind,i)),true))
  return b
}
