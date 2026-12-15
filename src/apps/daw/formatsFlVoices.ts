import type { Effect } from './model'
import { voiceCarriers,voiceMaps,studioKeys,studioSpecs,studioNames,studioValue } from './fxStudio'
import { defaultMap } from './fxStudioAudio'
import { waveAt } from './fxShapeMath'

type Voice='effector'|'vocoder'|'vocodex'
type Points=NonNullable<Effect['curve']>
const patch=(name:string)=>{
  const index=voiceCarriers.findIndex(n=>n.toLowerCase()===name.toLowerCase())
  return index>=0?index:/pwm|pulse/i.test(name)?1:/noise/i.test(name)?2:/metal|growl/i.test(name)?3:0
}
const safeName=(name:string)=>/^[\w()+ .-]{0,90}$/.test(name)&&!name.includes('..')
const flags=Object.keys(studioSpecs.vocodex).slice(27,48)

export function readVoice(type:Voice,view:DataView):Effect|undefined {
  const n=view.byteLength
  const p:Record<string,number>={}
  const fx:Effect={type,params:p,mix:1,amount:.5,enabled:true}
  const word=(at:number)=>view.getInt32(at,true)
  const real=(at:number)=>view.getFloat64(at,true)
  const byte=(at:number)=>view.getUint8(at)
  if(n<12||n>1048576)return
  if(type==='effector'){
    if(n!==316||word(0)!==0x464c5353||word(4)!==308||word(8)!==0x46583031)return
    for(const [i,key] of studioKeys.effector.entries()){
      const value=view.getFloat32(268+i*4,true)
      if(!(value>=0&&value<=1))return
      const spec=studioSpecs.effector[key]!
      p[key]=spec.choices?Math.round(value*spec.max):value
    }
  }else if(type==='vocoder'){
    const count=word(4)
    if(word(0)!==2||count<4||count>128||n!==65+4*count)return
    p.bands=count
    p.analysis=word(8)
    p.synthesis=word(12)
    p.swap=byte(16)
    const points:Points=[]
    for(let i=0;i<count;i++){
      const v=view.getFloat32(17+4*i,true)
      if(!(v>=0&&v<=2))return
      points.push({x:(i+.5)/count,y:v/2,tension:0,shape:0})
    }
    if(points.some(v=>v.y!==.5))fx.maps={bandGain:points}
    p.uiScale=byte(n-48)
    p.scale=word(n-47)
    p.invert=byte(n-43)
    p.active=byte(n-42)
    p.uiMode=byte(n-41)
    studioKeys.vocoder.forEach((key,i)=>p[key]=word(n-40+4*i))
  }else{
    const version=word(0)
    if(![2,3,5,8,524291].includes(version))return
    let pos=4
    const maps:Record<string,Points>={}
    for(const key of voiceMaps){
      if(pos+12>n||word(pos)!==3||![2,3].includes(word(pos+4)))return
      const count=word(pos+8)
      if(count<2||count>2048||pos+32+24*count>n)return
      pos+=12
      const points:Points=[]
      let x=0
      for(let j=0;j<count;j++,pos+=24){
        const dx=real(pos),y=real(pos+8),tension=view.getFloat32(pos+16,true),shape=byte(pos+20)
        if(!(dx>=0&&x+dx<=1.00001&&y>=0&&y<=1&&Math.abs(tension)<=1&&shape<=12))return
        x+=dx
        points.push({x:Math.min(1,x),y,tension,shape})
      }
      maps[key]=points
      pos+=20
    }
    fx.maps=maps
    const fields=Object.keys(studioSpecs.vocodex).slice(0,27)
    const old=version<5
    if(pos+(version===2?117:old?121:130)>n)return
    for(const key of fields){
      if(version===2&&key==='noiseCut')continue
      p[key]=word(pos)
      pos+=4
    }
    for(const key of flags.slice(0,old?4:21))p[key]=byte(pos++)
    const len=byte(pos++)
    if(len>90||pos+len+4>n)return
    const name=new TextDecoder().decode(new Uint8Array(view.buffer,view.byteOffset+pos,len))
    if(!safeName(name))return
    if(name){
      fx.mapNames={carrier:name}
      p.wave=patch(name)
    }else if(p.carrierBus===-1)p.wave=voiceCarriers.indexOf('None')
    pos+=len
    const voices=word(pos)
    pos+=4
    if(voices<0||voices>8||pos+4*voices!==n)return
    p.voices=voices
    for(let i=0;i<voices;i++)p['note'+i]=word(pos+4*i)
  }
  for(const [k,v] of Object.entries(p)){
    const spec=studioSpecs[type][k]
    if(!spec||v<spec.min||v>spec.max)return
  }
  return fx
}

export function writeVoice(type:Voice,fx:Effect){
  const name=studioNames[type]
  const get=(key:string)=>studioValue(type,fx.params,key)
  const integer=(key:string)=>Math.round(get(key))
  if(type==='effector'){
    const state=new Uint8Array(316),view=new DataView(state.buffer)
    view.setInt32(0,0x464c5353,true)
    view.setInt32(4,308,true)
    view.setInt32(8,0x46583031,true)
    studioKeys.effector.forEach((key,i)=>view.setFloat32(268+4*i,get(key)/studioSpecs.effector[key]!.max,true))
    return {name,state}
  }
  if(type==='vocoder'){
    const bands=integer('bands')
    const state=new Uint8Array(65+4*bands),view=new DataView(state.buffer)
    const word=(pos:number,v:number)=>view.setInt32(pos,v,true)
    word(0,2);word(4,bands);word(8,integer('analysis'));word(12,integer('synthesis'))
    state[16]=integer('swap')
    const table=fx.maps?.bandGain
    for(let i=0;i<bands;i++)view.setFloat32(17+4*i,table?2*waveAt(table,(i+.5)/bands):1,true)
    const pos=state.length-48
    state[pos]=integer('uiScale')
    word(pos+1,integer('scale'))
    state[pos+5]=integer('invert')
    state[pos+6]=integer('active')
    state[pos+7]=integer('uiMode')
    studioKeys.vocoder.forEach((key,i)=>word(pos+8+4*i,integer(key)))
    return {name,state}
  }
  const maps=voiceMaps.map(key=>fx.maps?.[key]??defaultMap(type,key))
  const label=fx.mapNames?.carrier
  const wave=voiceCarriers[integer('wave')]
  const selection=label&&safeName(label)&&patch(label)===integer('wave')?label:
    integer('carrierBus')===-1&&wave&&wave!=='None'?wave:''
  const bytes=new TextEncoder().encode(selection)
  const voices=integer('voices')
  const state=new Uint8Array(138+4*voices+bytes.length+maps.reduce((total,map)=>total+32+24*map.length,0))
  const view=new DataView(state.buffer)
  let pos=0
  const word=(v:number)=>{view.setInt32(pos,v,true);pos+=4}
  const real=(v:number)=>{view.setFloat64(pos,v,true);pos+=8}
  word(5)
  for(const map of maps){
    word(3);word(3);word(map.length)
    let last=0
    for(const q of map){
      real(q.x-last);real(q.y)
      view.setFloat32(pos,q.tension,true)
      state[pos+4]=q.shape
      state[pos+7]=2
      pos+=8
      last=q.x
    }
    word(0);word(-1);word(-1);word(-1);word(-1)
  }
  for(const k of Object.keys(studioSpecs.vocodex).slice(0,27))word(integer(k))
  for(const k of flags)state[pos++]=integer(k)
  state[pos++]=bytes.length
  state.set(bytes,pos)
  pos+=bytes.length
  word(voices)
  for(let i=0;i<voices;i++)word(integer('note'+i))
  return {name,state}
}
