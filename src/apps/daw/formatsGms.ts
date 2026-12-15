import { safeName } from './formatsBinary'
import { defaultGms, gmsWaves, isGmsPatch, type GmsPatch } from './gms'

// SSLF wraps the plain .gmsynth block. V3 omits the three words following
// the reserved area. Some older presets contain unrelated path fragments
// in unused words near the end. Decode known settings only into clean data.
const emptyWords=new Set([197])
function label(bytes:Uint8Array,at:number) {
  const part=bytes.subarray(at,at+512)
  const stop=part.indexOf(0)
  if(stop<0)return ''
  return safeName(new TextDecoder().decode(part.subarray(0,stop)).split(/[\\/]/).at(-1)??'')
}

export function readGms(bytes:Uint8Array,warnings?:Set<string>):GmsPatch|undefined {
  if(bytes.length<4948||bytes.length>4968)return
  const src=new DataView(bytes.buffer,bytes.byteOffset,bytes.length)
  if(src.getUint32(0,true)===0x464c5353) {
    if(bytes.length!==src.getUint32(4,true)+8)return
    bytes=bytes.subarray(8)
  }
  const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.length)
  const mark=view.getUint32(0,true)
  const old=mark===0x53796e33
  if(!old&&mark!==0x53796e34&&mark!==0x53344445||bytes.length!==(old?4948:4960))return
  const patch=defaultGms()
  patch.name=label(bytes,bytes.length-512)||'GMS'
  patch.waves=[4,516,1028].map((at,i)=>{
    const name=label(bytes,at).replace(/\.wav$/i,'').toLowerCase()
    const match=gmsWaves.find(w=>w.toLowerCase()===name)
    if(!match)warnings?.add('Unrecognized GMS oscillator waves use basic waveforms.')
    return match??(i===2?'Sine':'Saw')
  })
  if(!old) {
    const page=view.getUint32(3588,true)
    patch.page=page<10?page:0
    patch.syncEnv=view.getUint32(3592,true)===1
    patch.syncLfo=view.getUint32(3596,true)===1
  }
  const start=bytes.length-1360
  for(let i=0;i<212;i++){
    if(emptyWords.has(i))continue
    const n=view.getFloat32(start+i*4,true)/(i===51?2:1)
    if(n>=0&&n<=1)patch.values[i]=n
    else if(i<197)return
  }
  if(!isGmsPatch(patch))return
  warnings?.add('GMS uses Orion waveforms. Modulation, envelopes and built-in effects are approximate.')
  return patch
}

export function writeGms(p:GmsPatch=defaultGms(),wrapped=true) {
  if(!isGmsPatch(p))throw new Error('Invalid GMS settings.')
  const bytes=new Uint8Array(wrapped?4968:4960)
  const view=new DataView(bytes.buffer)
  const offset=wrapped?8:0
  if(wrapped) {
    view.setUint32(0,0x464c5353,true)
    view.setUint32(4,4960,true)
  }
  const text=new TextEncoder()
  view.setUint32(offset,0x53796e34,true)
  p.waves.forEach((name,i)=>bytes.set(text.encode('Synth Waves\\'+name+'.wav'),offset+4+512*i))
  view.setUint32(offset+3588,p.page??0,true)
  view.setUint32(offset+3592,Number(p.syncEnv),true)
  view.setUint32(offset+3596,Number(p.syncLfo),true)
  p.values.forEach((v,i)=>{
    if(!emptyWords.has(i))view.setFloat32(offset+3600+4*i,v*(i===51?2:1),true)
  })
  bytes.set(text.encode(p.name),offset+4448)
  return bytes
}
