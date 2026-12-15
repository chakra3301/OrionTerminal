import { safeName } from './formatsBinary'
import { isPercussionPatch, normalizePercussion, percussionKind, percussionNames, rawPercussion, type PercussionPatch, type PercussionVoice } from './percussion'

const block=(b:Uint8Array)=>new DataView(b.buffer,b.byteOffset,b.length)
const text=new TextEncoder()
const decoder=new TextDecoder('windows-1252')
function label(b:Uint8Array,i:number,size:number){
  const part=b.subarray(i,i+size)
  const end=part.indexOf(0)
  const data=end<0?part:part.subarray(0,end)
  const utf=new TextDecoder().decode(data)
  return safeName(utf.includes('\ufffd')?decoder.decode(data):utf,254)
}
function put(b:Uint8Array,i:number,size:number,name:string){
  text.encodeInto(safeName(name,254),b.subarray(i,i+size-1))
}
function wrap(mark:string,size:number,name:string){
  const b=new Uint8Array(size)
  b.set(text.encode('SSLF'))
  block(b).setUint32(4,size-8,true)
  b.set(text.encode(mark),8)
  put(b,12,256,name)
  return b
}
function params(view:DataView,start:number,n:number) {
  return Array.from({length:n},(_,i)=>view.getFloat32(start+4*i,true))
}
function values(view:DataView,start:number,v:number[]) {
  v.forEach((n,i)=>view.setFloat32(start+4*i,n,true))
}
const normalize=(kind:PercussionVoice,v:number[])=>v.map((n,i)=>normalizePercussion(kind,i,n))
const raw=(kind:PercussionVoice,v:number[])=>v.map((n,i)=>rawPercussion(kind,i,n))

// Old .dmpatch blocks omit the membrane shape (revision 1) and the
// self-oscillator (1, 2). A later host appends one or two spare words.
function readPad(b:Uint8Array):PercussionPatch|undefined {
  const mark=label(b,0,4)
  if(!/^[1-3]PMD$/.test(mark))return
  const rev=Number(mark[0])
  const count=(b.length-132)/4
  const required=rev===1?34:rev===2?35:38
  if(!Number.isInteger(count)||count<required||count>required+2)return
  const v=params(block(b),132,required)
  if(rev===1)v.splice(12,0,1)
  if(rev<=2)v.splice(15,0,.5,.5,0)
  if(!v.every(Number.isFinite))return
  return {kind:'drumpad',name:label(b,4,128)||'Drumpad',values:normalize('drumpad',v)}
}

export function writeDmpatch(p:PercussionPatch) {
  if(!isPercussionPatch(p,'drumpad'))throw new Error('Select a single Drumpad first.')
  const bytes=new Uint8Array(288)
  bytes.set(text.encode('3PMD'))
  put(bytes,4,128,p.name)
  values(block(bytes),132,[...raw(p.kind,p.values),1])
  return bytes
}

// Only a recognized factory sample basename may be written in a new FL
// project. Never traverse or open paths embedded in a supplied preset.
const noiseNames=['Hard Clap','Soft Clap','Metallic','H-Freq Metal','Low Bit','Lo-Fi Crunch','Evolving 1','Evolving 2']
const knownNoise=(name:string)=>noiseNames.map(n=>n+'.wav').find(n=>n.toLowerCase()===name.toLowerCase())
function readBass(b:Uint8Array):PercussionPatch|undefined {
  if(b.length!==1384||!/^[12]kiK$/.test(label(b,8,4)))return
  const noise=knownNoise(label(b,268,256).split(/[\\/]/).at(-1)??'')
  const v=params(block(b),1292,23)
  if(!v.every(Number.isFinite))return
  return {kind:'bassdrum',name:label(b,12,256)||'BassDrum',values:normalize('bassdrum',v),noise}
}

// Newer maps keep the original 24 drum keys (48–71) in the first
// slots. Keys 0–47 follow, then the upper four octaves in key order.
// The selected key and morph destinations are MIDI notes.
export const liveSlot=(key:number)=>key<72?(key+24)%72:key
export const liveKey=(slot:number)=>slot<72?(slot+48)%72:slot
function readLive(b:Uint8Array):PercussionPatch|undefined {
  if(b.length<4232||b.length>50_000)return
  const v=block(b)
  const version=v.getUint32(0,true),old=version<2
  if(version>4)return
  const selected=v.getUint32(4,true)+(old?48:0)
  let at=8
  const count=old?24:120
  const names:string[]=[]
  for(let i=0;i<count;i++){
    if(at>=b.length)return
    const size=old?24:b[at++]!
    if(size>254)return
    names.push(label(b,at,size))
    at+=size
  }
  if(b.length!==at+count*152+(version>=3?4:0))return
  const pads=Array.from({length:120},(_,key)=>{
    const slot=old?key%count:liveSlot(key)
    const controls=Array.from({length:38},(_,i)=>v.getInt32(at+slot*152+4*i,true))
    if(old)controls[34]=controls[34]!+48
    if(version<4&&controls[36]===-1)controls[36]=0
    return {key,name:names[slot]!,values:normalize('drumsynth',controls)}
  })
  return {kind:'drumsynth',name:'DrumSynth Live',selected:selected<120?selected:60,pads,values:[],
    auto:version>=3&&!!(v.getUint32(b.length-4,true)&1)}
}
function writeLive(p:PercussionPatch) {
  const slots=Array.from({length:120},(_,i)=>p.pads![liveKey(i)]!)
  const labels=slots.map(a=>{
    const data=new Uint8Array(254)
    return data.subarray(0,text.encodeInto(safeName(a.name,254),data).written)
  })
  const b=new Uint8Array(8+120*153+labels.reduce((s,n)=>s+n.length,0)+4)
  const v=block(b)
  v.setUint32(0,4,true)
  v.setUint32(4,p.selected??60,true)
  let at=8
  for(const s of labels){b[at++]=s.length;b.set(s,at);at+=s.length}
  for(const a of slots)for(const n of raw('drumsynth',a.values)){v.setInt32(at,n,true);at+=4}
  v.setUint32(at,Number(!!p.auto),true)
  return b
}

function readKit(b:Uint8Array):PercussionPatch|undefined {
  if(b.length!==21644||!/^[345]SMD$/.test(label(b,8,4)))return
  const v=block(b)
  let bad=false
  const pads=Array.from({length:16},(_,i)=>{
    const start=268+i*176
    const d=params(v,start,44)
    const row=d.slice(5,43)
    // Some early Drumaxx saves leave arbitrary bytes in Shape.
    if(!Number.isFinite(row[12])||row[12]!<0||row[12]!>1)row[12]=1
    if(!d.slice(0,5).every(Number.isFinite)||!row.every(Number.isFinite))bad=true
    return {key:Math.round(d[4]!),name:label(b,19564+i*128,128),level:d[0]!,pan:d[1]!,
      mute:!!d[2],solo:!!d[3],group:b[21612+i]!,out:b[21628+i]!,values:normalize('drumaxx',row)}
  })
  if(bad)return
  const patterns=Array.from({length:16},(_,i)=>{
    const start=3148+i*1026
    const key=b[start+1]!,size=b[start]!
    const steps=size<64?size+1:0
    const data=steps?b.slice(start+2,start+1026):new Uint8Array(1024).fill(100)
    // Keep only the programmed cells. Ignore padding and stale editor text.
    for(let j=0;j<1024;j++)if((j%64)>=steps||!(data[j]!&128))data[j]=100
    return {key,steps,data:btoa(String.fromCharCode(...data))}
  })
  return {kind:'drumaxx',name:label(b,12,256)||'Drumaxx',values:params(v,3084,16),pads,patterns,selected:0}
}

function writeKit(p:PercussionPatch) {
  const b=wrap('4SMD',21644,p.name),v=block(b)
  values(v,3084,p.values)
  p.pads!.forEach((a,i)=>{
    const offset=268+176*i
    values(v,offset,[a.level??.5,a.pan??.5,Number(!!a.mute),Number(!!a.solo),a.key,...raw('drumaxx',a.values),0])
    put(b,19564+i*128,128,a.name)
    b[21612+i]=a.group??0
    b[21628+i]=a.out??0
    const pattern=p.patterns?.[i],start=3148+i*1026
    b[start]=pattern?.steps?pattern.steps-1:127
    b[start+1]=pattern?.key??127
    if(pattern?.steps)b.set(Uint8Array.from(atob(pattern.data),s=>s.charCodeAt(0)),start+2)
    else b.fill(100,start+2,start+1026)
  })
  return b
}

export function readPercussion(plugin:string,b:Uint8Array,warnings?:Set<string>):PercussionPatch|undefined {
  const kind=percussionKind(plugin)
  if(!kind||b.length<8||b.length>50_000)return
  const v=block(b)
  let p:PercussionPatch|undefined
  if(kind==='fruitkick'){
    if(b.length!==(v.getUint32(0,true)===0?32:400)||v.getUint32(0,true)>1)return
    p={kind,name:'Fruit Kick',values:normalize(kind,Array.from({length:6},(_,i)=>v.getInt32(i*4+4,true)))}
  } else if(kind==='drumsynth')p=readLive(b)
  else if(kind==='drumpad'&&label(b,1,3)==='PMD')p=readPad(b)
  else if(v.getUint32(0,true)===0x464c5353&&
    (v.getUint32(4,true)+8===b.length||kind==='drumpad'&&b.length===300&&v.getUint32(4,true)===288))
    p=kind==='drumpad'?readPad(b.subarray(8)):kind==='bassdrum'?readBass(b):readKit(b)
  if(!p||!isPercussionPatch(p))return
  warnings?.add(percussionNames[kind]+' uses Orion percussion synthesis. Pitch, envelopes and modulation are approximate.'+
    (kind==='drumaxx'?' Internal patterns can be sent to the Piano roll.':kind==='bassdrum'?' The noise layer is synthesized.':''))
  return p
}

export function writePercussion(p:PercussionPatch) {
  if(!isPercussionPatch(p))throw new Error('Invalid drum synthesizer settings.')
  if(p.kind==='drumsynth')return writeLive(p)
  if(p.kind==='drumaxx')return writeKit(p)
  const controls=raw(p.kind,p.values)
  if(p.kind==='fruitkick'){
    const b=new Uint8Array(32),v=block(b)
    controls.forEach((n,i)=>v.setInt32(4+i*4,n,true))
    return b
  }
  if(p.kind==='drumpad'){
    const b=wrap('3PMD',292,'')
    b.set(writeDmpatch(p).subarray(0,284),8)
    return b
  }
  const b=wrap('2kiK',1384,p.name)
  const noise=p.noise&&knownNoise(p.noise)
  if(noise)put(b,268,256,'%FLStudioFactoryData%/Plugins/Fruity/Generators/BassDrum/Noise Samples/'+noise)
  values(block(b),1292,controls)
  return b
}
