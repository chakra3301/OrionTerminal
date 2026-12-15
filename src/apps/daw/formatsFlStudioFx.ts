import { bankFields, bankSwitchFields, maxBands, studioNames, studioSpecs, studioKeys, studioValue } from './fxStudio'
import { oldFloatDials } from './formatsLegacyEffects'
import { readSpace,writeSpace } from './formatsFlSpace'
import { displayOffset, encodeStatic, maxData, maxKeysFor, restoreStatic } from './fxStudioState'
import type { Effect } from './model'
import { readConvolver, writeConvolver } from './formatsFlConvolver'
import { readVoice, writeVoice } from './formatsFlVoices'
import { settings } from './fx'
import { readChain,writeChain } from './fxStudioChain'
import { pedalData,phaserData,writePedals,writePhaser } from './fxStudioPedals'
import { readLoop,writeLoop } from './fxStudioLoop'
import { readScratch,writeScratch } from './formatsFlScratch'

type StudioEffect=Exclude<keyof typeof studioKeys,'filter'|'fastlp'>
type Value=(key:string)=>number
const entries=Object.keys(studioKeys).filter(k=>k!=='filter'&&k!=='fastlp') as StudioEffect[]
const ids=new Map(entries.map(type=>[studioNames[type].toLowerCase(),type]))
const switches=[0,4,8,12,16,17,20,25,29,30,31]
const isByte=(offset:number)=>offset>=16&&offset!==20&&offset!==25
const prefix=(type:StudioEffect)=>type==='flangus'?0:4

// The modern Blood Overdrive block uses 32-bit fields. Older projects
// used six normalized floats. The other processors mix 32-bit controls
// and byte switches, including an unaligned scroll speed in Transient.
const layout={
  center:{version:1,length:8,bytes:[]},
  emphasizer:{version:1,length:25,bytes:[24]},
  lowlifter:{version:6,length:82,bytes:[64,65]},
  emphasis:{version:null,length:67,bytes:[64,65,66]},
  squeeze:{version:0,length:52,bytes:[]},
  spectroman:{version:null,length:19,bytes:[16,17,18]},
  pitchshift:{version:7,length:75,bytes:[60,73,74]},
  delay1:{version:1,length:28,bytes:[]},
  flphaser:{version:1,length:40,bytes:[]},
  frequencys:{version:4,length:52,bytes:[]},
  flsend:{version:null,length:16,bytes:[]},
  bassboost:{version:1,length:12,bytes:[]},
  mute2:{version:1,length:12,bytes:[]},
  flanger:{version:1,length:52,bytes:[]},
  vintagechorus:{version:1,length:72,bytes:[]},
  hyperchorus:{version:2,length:52,bytes:[]},
  splitter:{version:4,length:113,bytes:[88]},
  transient:{version:1,length:49,bytes:[44]},
  blood:{version:3,length:36,bytes:[]},
  spreader:{version:65539,length:30,bytes:[28,29]},
  multicomp:{version:0,length:124,bytes:[116,117,118,119]},
} as const
function fixed(type:StudioEffect):type is keyof typeof layout{return Object.hasOwn(layout,type)}
function fields(type:keyof typeof layout,op:(key:string,at:number,byte:boolean)=>void){
  const bytes:readonly number[]=layout[type].bytes
  let at=layout[type].version===null?0:4
  for(const key of Object.keys(studioSpecs[type])){
    if(at>=layout[type].length)break
    const byte=bytes.includes(at)
    op(key,at,byte)
    at+=byte?1:4
  }
}

// The first Delay Bank table is eight records of 16 signed knobs.
// The second mixes word- and byte-sized fields, including an unaligned
// 32-bit grain shape. Preserve the unnamed flags of imported presets.
function bank(view:DataView,field:(key:string,at:number,byte?:boolean)=>void){
  if(view.byteLength!==792||![15,16].includes(view.getInt32(0,true)))return false
  ;['dry','wet','input','feedback'].forEach((key,i)=>field(key,4+i*4))
  field('oversample',532)
  for(let i=0;i<8;i++){
    const id='bank'+i
    bankFields.forEach((key,j)=>field(id+key,20+64*i+4*j))
    bankSwitchFields.forEach((key,j)=>{
      const offset=switches[j]!
      field(id+key,536+32*i+offset,isByte(offset))
    })
  }
  return true
}

// Layouts for Delay 3, Stereo Shaper, Flangus and Delay Bank are
// documented at fileformats.org/audio/music-project/flp/plugin/.
export function readEffect(name:string,view:DataView,_bpm:number):Effect|undefined{
  if(name.toLowerCase()==='fruity convolver')return readConvolver(view)
  const type=ids.get(name.toLowerCase())
  if(!type)return
  if(type==='distructor')return readChain(view)
  if(type==='vocoder'||type==='vocodex'||type==='effector')return readVoice(type,view)
  if(type==='equo'||type==='luxeverb')return readSpace(type,view)
  const fx:Effect={type,mix:1,enabled:true,amount:.5}
  if(type==='dbmeter')return view.byteLength===0?fx:undefined
  if(type==='scratcher')return readScratch(view)
  if(type==='transporter'){
    const params=readLoop(view)
    return params?{...fx,params}:undefined
  }
  if(type==='hardcore'||type==='vintagephaser'){
    const params=type==='hardcore'?pedalData(view):phaserData(view)
    if(!params)return
    return {...fx,params,nativeState:encodeStatic(view)}
  }
  if(type==='wavecandy'){
    const cursor=displayOffset(view)
    if(cursor===undefined)return
    return {...fx,nativeState:encodeStatic(view),params:{view:view.getUint32(cursor,true)}}
  }
  if(type==='maximus'){
    const data=maxData(view)
    if(!data)return
    return {...fx,params:data.params,maps:data.maps,nativeState:encodeStatic(view)}
  }
  const params:Record<string,number>={}
  let valid=true
  const read=(key:string,at:number,byte=false)=>{
    let v=byte?view.getUint8(at):view.getInt32(at,true)
    if(type==='frequencys'&&key==='link'&&v===5000){params.uiLegacy=1;v=0}
    if(type==='delaybank'&&key.endsWith('time')&&view.getInt32(0,true)===15)v*=10
    const c=studioSpecs[type][key]!
    if(v<c.min||v>c.max)valid=false
    params[key]=v
  }
  if(type==='flanger'&&view.byteLength===48) {
    const migrated=oldFloatDials(view,studioKeys.flanger.map(k=>studioSpecs.flanger[k]!.max))
    if(!migrated)return
    view=migrated
  }
  if(type==='spreader'&&view.byteLength===12){
    studioKeys.spreader.forEach((key,i)=>read(key,i*4))
  }else if(type==='blood'&&view.byteLength===24){
    for(const [i,key] of studioKeys.blood.entries()){
      const value=view.getFloat32(4*i,true)
      if(!(value>=0&&value<=1))return
      params[key]=Math.round(value*studioSpecs.blood[key]!.max)
    }
  }else if(type==='emphasizer'&&view.byteLength===29&&view.getUint32(0,true)===2){
    fields(type,(key,at,byte)=>read(key,byte?28:at,byte))
    read('uiExtra',24)
  }else if(type==='emphasis'){
    if(view.byteLength<4)return
    const version=view.getInt32(0,true)
    if(view.byteLength!==(version===6?60:version===7||version===8?64:version===10?67:-1))return
    fields(type,(key,at,byte)=>{if(at<view.byteLength)read(key,at,byte)})
  }else if(fixed(type)){
    const {version,length}=layout[type]
    if(view.byteLength!==length||(version!==null&&view.getInt32(0,true)!==version))return
    fields(type,read)
  }else if(type==='delaybank'){
    if(!bank(view,read))return
    fx.nativeState=encodeStatic(view)
  }else{
    if(view.byteLength!==prefix(type)+studioKeys[type].length*4)return
    if(type!=='flangus'&&view.getInt32(0,true)!==(type==='delay3'?1:0))return
    studioKeys[type].forEach((key,i)=>read(key,prefix(type)+i*4))
  }
  if(!valid)return
  return {...fx,params}
}

function maxCurve(points:Effect['curve']=[{x:0,y:0,tension:0,shape:0},
  {x:.5,y:.5,tension:0,shape:0},{x:1,y:.5,tension:0,shape:0}]){
  if(points.length<2||points.length>2048)throw new Error('Invalid dynamics map.')
  const bytes=new Uint8Array(32+points.length*24)
  const view=new DataView(bytes.buffer)
  view.setUint32(0,3,true)
  view.setUint32(4,3,true)
  view.setUint32(8,points.length,true)
  let previous=0
  points.forEach(({x,y,shape,tension},i)=>{
    const at=12+i*24
    view.setFloat64(at,x-previous,true)
    view.setFloat64(at+8,y,true)
    view.setFloat32(at+16,tension,true)
    bytes[at+20]=shape
    bytes[at+22]=2
    previous=x
  })
  bytes.fill(255,bytes.length-16)
  return bytes
}
function writeMaximus(fx:Effect,get:Value){
  const source=restoreStatic(fx.type,fx.nativeState)
  const metadata=source&&maxData(new DataView(source.buffer))
  const version=metadata?.version??10
  const keys=maxKeysFor(version)
  const head=source?.slice(0,metadata?.offset)??new Uint8Array(510)
  const view=new DataView(head.buffer)
  if(!metadata){
    view.setUint32(0,10,true)
    keys.forEach((key,i)=>view.setInt32(240+i*4,studioSpecs.maximus[key]!.initial,true))
    view.setInt32(476,50,true)
    view.setInt32(480,3,true)
    for(const i of [489,490,492,494,497])head[i]=1
  }
  keys.forEach((key,i)=>view.setInt32(4+i*4,get(key),true))
  if(source&&metadata&&maxBands.every(k=>JSON.stringify(metadata.maps[k])===JSON.stringify(fx.maps?.[k]))){
    source.set(head)
    return source
  }
  const maps=maxBands.flatMap((b,i)=>[maxCurve(fx.maps?.[b]),
    metadata&&source?source.subarray(...metadata.spare[i]!):maxCurve()])
  const chunks=[head,...maps]
  const length=chunks.reduce((n,b)=>n+b.length,0)
  if(length>65536)throw new Error('Simplify the dynamics curves to fit the preset.')
  const all=new Uint8Array(length)
  let cursor=0
  for(const chunk of chunks){all.set(chunk,cursor);cursor+=chunk.length}
  return all
}

export function writeEffect(fx:Effect,_bpm:number,_preset=false){
  if(fx.type==='convolver')return writeConvolver(fx,settings(fx))
  const type=entries.find(k=>k===fx.type)
  if(!type)return
  if(type==='vocoder'||type==='vocodex'||type==='effector')return writeVoice(type,fx)
  if(type==='equo'||type==='luxeverb')return writeSpace(type,fx)
  const name=studioNames[type]
  if(type==='dbmeter')return {name,state:new Uint8Array()}
  const get:Value=key=>Math.round(studioValue(type,fx.params,key))
  if(type==='distructor')return {name,state:writeChain(get)}
  if(type==='hardcore')return {name,state:writePedals(settings(fx),restoreStatic(type,fx.nativeState),_preset)}
  if(type==='vintagephaser')return {name,state:writePhaser(get,restoreStatic(type,fx.nativeState))}
  if(type==='scratcher')return {name,state:writeScratch(fx,settings(fx))}
  if(type==='transporter')return {name,state:writeLoop(get)}
  if(type==='emphasis'){
    const version=get('uiVersion')
    const state=new Uint8Array(version===6?60:version===7||version===8?64:67)
    const view=new DataView(state.buffer)
    fields(type,(key,at,byte)=>{
      if(at>=state.length)return
      if(byte)state[at]=get(key)
      else view.setInt32(at,key==='uiVersion'&&state.length===67?10:get(key),true)
    })
    return {name,state}
  }
  if(type==='wavecandy'){
    const state=restoreStatic(type,fx.nativeState)??newDisplay()
    const view=new DataView(state.buffer),cursor=displayOffset(view)
    if(cursor===undefined)return
    view.setUint32(cursor,get('view'),true)
    return {name,state}
  }
  if(type==='maximus')return {name,state:writeMaximus(fx,get)}
  if(type==='emphasizer'&&fx.params?.uiExtra!==undefined){
    const state=new Uint8Array(29)
    const v=new DataView(state.buffer)
    v.setUint32(0,2,true)
    fields(type,(key,at,byte)=>{if(byte)state[28]=get(key);else v.setInt32(at,get(key),true)})
    v.setInt32(24,get('uiExtra'),true)
    return {name,state}
  }
  if(fixed(type)){
    const {version,length}=layout[type]
    const state=new Uint8Array(length)
    const view=new DataView(state.buffer)
    if(version!==null)view.setInt32(0,version,true)
    fields(type,(key,at,byte)=>{
      if(byte)view.setUint8(at,get(key))
      else view.setInt32(at,type==='frequencys'&&key==='link'&&get('uiLegacy')&&!get(key)?5000:get(key),true)
    })
    return {name,state}
  }
  if(type==='delaybank'){
    const state=restoreStatic(type,fx.nativeState)??new Uint8Array(792)
    const view=new DataView(state.buffer)
    if(!view.getInt32(0,true))view.setInt32(0,16,true)
    if(studioKeys.delaybank.some(key=>key.endsWith('time')&&get(key)%10))view.setInt32(0,16,true)
    bank(view,(key,at,byte)=>{
      const scale=key.endsWith('time')&&view.getInt32(0,true)===15?.1:1
      if(byte)view.setUint8(at,get(key))
      else view.setInt32(at,Math.round(get(key)*scale),true)
    })
    return {name,state}
  }
  const state=new Uint8Array(prefix(type)+studioKeys[type].length*4)
  const view=new DataView(state.buffer)
  if(type==='delay3')view.setInt32(0,1,true)
  studioKeys[type].forEach((key,i)=>view.setInt32(prefix(type)+4*i,get(key),true))
  return {name,state}
}

function newDisplay(){
  const label='Orion',font='Arial'
  const state=new Uint8Array(680+2+label.length+font.length+8+122)
  const view=new DataView(state.buffer)
  const word=(at:number,value:number)=>view.setInt32(at,value,true)
  word(0,7)
  // 28 theme colors with opacity, hue, luminance, saturation and ARGB.
  for(let i=0;i<28;i++){
    const at=8+i*24
    const bg=i<4
    word(at,224);word(at+4,256);word(at+8,bg?148:i%2?107:145)
    word(at+12,bg?44:190);word(at+16,bg?60:118)
    word(at+20,bg?0xff1b2933:i%2?0xff97e9c7:0xff94bdf9)
  }
  let at=680
  for(const s of [label,font]){
    state[at++]=s.length
    for(const c of s)state[at++]=c.charCodeAt(0)
  }
  word(at,-14)
  view.setUint16(at+6,512,true)
  at+=8
  const controls=[0,0,5000,64,0,1000,2000,1500,4,0,96,128,750,2500]
  controls.forEach((v,i)=>word(at+4*i,v))
  state[at+56]=1;state[at+57]=1;state[at+60]=1;state[at+61]=128
  word(at+68,-1);word(at+72,1000);word(at+76,350);word(at+80,2)
  const rect=[80,80,520,320,96,216,516,476]
  rect.forEach((v,i)=>word(at+90+i*4,v))
  return state
}
