import { classicCount, classicKind, classicNames, classicScale, isClassicPatch, type ClassicPatch } from './classicSynth'
import { isLegacy } from './classicLegacy'
import { readLegacy, writeLegacy } from './formatsLegacySynth'
import { readBeep, writeBeep } from './formatsBeep'
import { safeName } from './formatsBinary'
import { analogCount, analogNames, analogScale, isAnalog, type AnalogVoice } from './classicAnalog'

const view=(b:Uint8Array)=>new DataView(b.buffer,b.byteOffset,b.length)
const text=new TextEncoder()
function label(b:Uint8Array){
  const end=b.indexOf(0)
  const raw=end<0?b:b.subarray(0,end)
  const utf=new TextDecoder().decode(raw)
  return safeName(utf.includes('\ufffd')?new TextDecoder('windows-1252').decode(raw):utf,127)
}
function validHeader(b:Uint8Array){
  const v=view(b)
  return v.getUint32(0,true)===0x464c5353&&v.getUint32(4,true)===b.length-8
}
function readAnalog(kind:AnalogVoice,b:Uint8Array):ClassicPatch|undefined {
  const v=view(b)
  if(kind==='kepler'){
    if(![178,181,189].includes(b.length)||v.getUint32(0,true)!==0||v.getUint32(4,true)!==b.length-12||
      v.getUint32(8,true)!==0||v.getUint32(12,true)!==9||label(b.subarray(16,25))!=='Kepler-1')return
    const version=v.getUint32(25,true),count=v.getUint32(29,true)
    if(![2,4].includes(version)||![34,36].includes(count)||b.length!==33+count*4+(version===2?9:12))return
    const values=Array.from({length:36},(_,i)=>i<count?v.getFloat32(33+4*i,true):0)
    const end=33+count*4
    values.push(v.getUint8(end),v.getFloat32(end+1,true),v.getFloat32(end+5,true))
    return {kind,name:'Kepler',values}
  }
  const poi=kind==='poizone'
  if(b.length!==(poi?700:620)||!validHeader(b))return
  const revision=label(b.subarray(8,12))
  if(poi?revision!=='3reV'&&revision!=='4reV':revision!=='1rwS')return
  // Earlier Sawer banks reserve the last three matrix destinations with
  // the same all-ones marker that follows the settings block.
  const short=!poi&&b.subarray(384,396).every(x=>x===255)
  const values=Array.from({length:analogCount[kind]},(_,i)=>short&&i>=93?0:v.getFloat32(12+i*4,true)/analogScale(kind,i))
  // One legacy PoiZone preset uses -1 instead of a mapped destination.
  const unassigned=poi&&v.getFloat32(316,true)===-1
  if(unassigned)values[76]=0
  return {kind,...(unassigned?{unassigned}:{}),name:label(b.subarray(poi?636:492))||analogNames[kind],values}
}
function writeAnalog(kind:AnalogVoice,p:ClassicPatch){
  if(kind==='kepler'){
    const count=p.values[34]||p.values[35]?36:34
    const b=new Uint8Array(45+4*count),v=view(b)
    v.setUint32(4,b.length-12,true)
    v.setUint32(12,9,true)
    b.set(text.encode('Kepler-1'),16)
    v.setUint32(25,4,true)
    v.setUint32(29,count,true)
    for(let i=0;i<count;i++)v.setFloat32(33+i*4,p.values[i]!,true)
    const end=33+count*4
    v.setUint8(end,Number(p.values[36]!>=.5))
    v.setFloat32(end+1,p.values[37]!,true)
    v.setFloat32(end+5,p.values[38]!,true)
    return b
  }
  const poi=kind==='poizone'
  const b=new Uint8Array(poi?700:620),v=view(b)
  b.set(text.encode('SSLF'))
  v.setUint32(4,b.length-8,true)
  b.set(text.encode(poi?'4reV':'1rwS'),8)
  p.values.forEach((x,i)=>v.setFloat32(12+4*i,x*analogScale(kind,i),true))
  if(poi&&p.unassigned&&!p.values[76])v.setFloat32(316,-1,true)
  if(poi)for(let i=336;i<632;i+=4)v.setFloat32(i,-1,true)
  else b.fill(255,396,492)
  text.encodeInto(safeName(p.name,127),b.subarray(poi?636:492,b.length-1))
  return b
}
// This is a numeric decoder. No resources are opened from a supplied bank.
// Wave coefficients and modulation rows are checked individually. Padding,
// old controller bindings and trailing data are deliberately not relayed.
export function readClassic(name:string,b:Uint8Array,warnings?:Set<string>):ClassicPatch|undefined {
  const kind=classicKind(name)
  if(!kind||b.length<12)return
  let p:ClassicPatch|undefined
  if(kind==='beepmap')p=readBeep(b)
  else if(isLegacy(kind))p=readLegacy(kind,b)
  else if(isAnalog(kind))p=readAnalog(kind,b)
  else if(kind==='boobass'){
    const v=view(b)
    if(b.length!==16||v.getUint32(0,true)!==1)return
    p={kind,name:'BooBass',values:[4,8,12].map(i=>v.getUint32(i,true)/65535)}
  }else{
    const toxic=kind==='toxic'
    if(!toxic&&(b.length!==596||!validHeader(b)))return
    if(toxic&&![10050,10042,9914].includes(b.length))return
    const data=validHeader(b)?b.subarray(8):b
    const mark=label(data.subarray(0,4))
    if(toxic?mark!=='2iBT'&&mark!=='oiBT':mark!=='1rkS')return
    if(toxic&&data.length!==10042&&data.length!==9914)return
    const v=view(data),first=toxic?8260:4,end=toxic?9914:460
    const values=Array.from({length:classicCount(kind)},(_,i)=>v.getFloat32(first+4*i,true)/classicScale(kind,i))
    p={kind,name:label(data.subarray(end,end+128))||classicNames[kind],values}
    if(toxic){
      p.spectra=Array.from({length:8},(_,k)=>Array.from({length:256},(_,i)=>v.getFloat32(68+k*1024+4*i,true)))
      p.matrix=Array.from({length:8},(_,i)=>[v.getInt16(4+2*i,true),v.getInt16(20+2*i,true),v.getFloat32(36+4*i,true)])
    }
  }
  if(!isClassicPatch(p))return
  warnings?.add(classicNames[kind]+' uses Orion synthesis with approximate timbre and dynamics.'+
    (kind==='boobass'?'':' Modulation and internal effects may differ.'))
  return p
}
export function writeClassic(p:ClassicPatch,wrapped=true){
  if(!isClassicPatch(p))throw new Error('Invalid instrument settings.')
  if(!wrapped&&p.kind!=='toxic')throw new Error('Select a Toxic Biohazard channel to save a .tbio preset.')
  if(p.kind==='beepmap')return writeBeep(p)
  if(isLegacy(p.kind))return writeLegacy(p.kind,p.values)
  if(isAnalog(p.kind))return writeAnalog(p.kind,p)
  if(p.kind==='boobass'){
    const bytes=new Uint8Array(16)
    bytes[0]=1
    p.values.forEach((x,i)=>view(bytes).setUint32(4+i*4,Math.round(x*65535),true))
    return bytes
  }
  const toxic=p.kind==='toxic'
  const bytes=new Uint8Array((wrapped?8:0)+(toxic?10042:588))
  if(wrapped){
    bytes.set(text.encode('SSLF'))
    view(bytes).setUint32(4,bytes.length-8,true)
  }
  const data=bytes.subarray(wrapped?8:0)
  data.set(text.encode(toxic?'2iBT':'1rkS'))
  const v=view(data),first=toxic?8260:4
  p.values.forEach((x,i)=>v.setFloat32(first+4*i,x*classicScale(p.kind,i),true))
  text.encodeInto(safeName(p.name,127),data.subarray(toxic?9914:460,data.length-1))
  if(toxic){
    data.fill(255,20,36)
    data.fill(255,9620,9914)
    p.spectra?.forEach((a,k)=>a.forEach((x,i)=>v.setFloat32(68+k*1024+4*i,x,true)))
    p.matrix?.forEach((m,i)=>{
      v.setInt16(4+2*i,m[0]!,true)
      v.setInt16(20+2*i,m[1]!,true)
      v.setFloat32(36+4*i,m[2]!,true)
    })
  }
  return bytes
}
