import { validImpulsePath, decodeImpulse, impulseData, impulseLength, impulseSide, impulseFrames } from './fxImpulse'
import { clamp, type Effect } from './model'
import { waveAt } from './fxShapeMath'

const names=['irPan','irLevel','irWidth','irAux','irEqualizer']
const rate=44100
function pathOf(bytes:Uint8Array){
  const raw=new TextDecoder().decode(bytes).replaceAll('\\','/').replaceAll('\0','')
  const leaf=raw.split('/').at(-1)??''
  const relative=raw.match(/^%(?:FLStudioData|FLStudioFactoryData)%\/(?:Data\/)?Patches\/(Impulses\/.*)$/i)?.[1]
  return validImpulsePath(relative)?relative:validImpulsePath(leaf)?leaf:undefined
}

// All offsets are relative to the plugin event, not to the project.
// IR payloads may be much larger than the controls. Never follow an
// imported path. Only the library relinker may supply the missing file.
export function readConvolver(view:DataView):Effect|undefined{
  if(view.byteLength<472||view.byteLength>33*1048576)return
  const u32=(i:number)=>view.getUint32(i,true),i32=(i:number)=>view.getInt32(i,true)
  const version=u32(0),modern=version===0x000f0003
  if(![11,14,0x000e0003,0x000f0003].includes(version)||view.getUint8(20)>1)return
  const ref=view.getUint8(20),long=view.getUint8(21)===255
  let pos=long?26:22
  const size=long?u32(22):view.getUint8(21)
  if(size>4096||pos+size+4>view.byteLength)return
  const bytes=(n:number)=>new Uint8Array(view.buffer,view.byteOffset+pos,n)
  const source=pathOf(bytes(size))
  pos+=size
  const params:Record<string,number>={irDry:i32(4)/1000,irWet:i32(8)/1000,irIn:i32(12)/1000,irOut:i32(16)/1000,irFlat:1}
  if(params.irDry!<0||params.irDry!>1||params.irWet!<0||params.irWet!>1||
     Math.abs(params.irIn!)>1||Math.abs(params.irOut!)>1)return
  const fx:Effect={type:'convolver',amount:.5,mix:1,enabled:true,params}
  if(ref){
    if(!source)return
    fx.impulsePath=source
  }else{
    const n=u32(pos)
    pos+=4
    if(n<32||n>32*1048576||pos+n>view.byteLength)return
    try{
      const {impulse,peak}=decodeImpulse(source?.split('/').at(-1)??'Embedded.wav',bytes(n).slice().buffer)
      fx.impulse=impulse
      params.irPeak=peak
    }catch{return}
    pos+=n
  }
  if(pos+36>view.byteLength)return
  const duration=view.getFloat64(pos+24,true)
  if(!(duration>0&&duration<=3600))return
  if(ref)params.irDuration=duration
  pos+=36
  const maps:NonNullable<Effect['maps']>={}
  for(const name of names){
    if(pos+12>view.byteLength||![3,6].includes(u32(pos))||![2,3].includes(u32(pos+4)))return
    const span=name==='irEqualizer'?1:duration,n=u32(pos+8)
    if(n<2||n>2048||pos+32+24*n>view.byteLength)return
    pos+=12
    let t=0
    const points:NonNullable<Effect['curve']>=[]
    for(let i=0;i<n;i++,pos+=24){
      const dx=view.getFloat64(pos,true),y=view.getFloat64(pos+8,true)
      const tension=view.getFloat32(pos+16,true),shape=view.getUint8(pos+20)
      if(!(dx>=0&&t+dx<=(name==='irEqualizer'?1:3600)+1e-5&&y>=0&&y<=1&&Math.abs(tension)<=1&&shape<=12))return
      t+=dx
      if(!Number.isFinite(t/span))return
      points.push({x:t/span,y,tension,shape})
    }
    // A shortened IR may keep its previous time envelope. Interpolate
    // the new endpoint and discard the part beyond the current sample.
    const end=points.findIndex(p=>p.x>1)
    if(end>=0){
      const y=clamp(waveAt(points,1),0,1)
      points.splice(end,points.length-end,{...points[end]!,x:1,y})
      if(points.length===1)points.unshift({x:0,y,tension:0,shape:0})
    }
    if(points.some(q=>q.y!==.5))maps[name]=points
    pos+=20
  }
  if(Object.keys(maps).length)fx.maps=maps
  if(pos+(modern?28:24)!==view.byteLength)return
  params.irNorm=view.getUint8(pos+3)?2:1
  if(modern&&u32(pos+4)){
    if(u32(pos+4)>impulseFrames)return
    params.irPdc=u32(pos+4)
  }
  pos+=modern?12:8
  const pre=u32(pos),self=u32(pos+4),stretch=i32(pos+8),mix=u32(pos+12)
  if(Math.max(pre,self,Math.abs(stretch),mix)>1000)return
  params.pre=500*(7**(pre/1000)-1)/6
  params.irSelf=self/1000
  params.time=2**(stretch/1000)
  params.irEq=mix/1000
  return fx
}

function wave(fx:Effect,get:(key:string)=>number){
  const space=get('space')
  const length=impulseLength(fx.impulse,space,1)
  const frames=fx.impulse?.frames??Math.round(rate*length)
  const channels=fx.impulse?impulseData(fx.impulse):[0,1].map(i=>{
    const data=impulseSide(rate,length,[.28,.5,.97,.1][space]!,[.7,1,.95,.2][space]!,i)
    if(space===3){
      for(let j=0;j<data.length;j++)data[j]=data[j]!* .24
      data[0]=.82
      data[Math.floor(rate*.0012)]=-.32
    }
    return data
  })
  const norm=get('irNorm')
  let level=fx.impulse?get('irPeak'):1
  if(!norm&&fx.impulse){
    let energy=0
    for(const channel of channels)energy=Math.max(energy,channel.reduce((s,x)=>s+x*x,0))
    level=.85/Math.sqrt(Math.max(1e-8,energy))
  }
  const data=new Uint8Array(44+frames*8)
  const view=new DataView(data.buffer)
  const put=(i:number,n:number)=>view.setUint32(i,n,true)
  put(0,0x46464952);put(4,data.length-8);put(8,0x45564157);put(12,0x20746d66)
  put(16,16);put(20,0x00020003);put(24,rate);put(28,8*rate);put(32,0x00200008)
  put(36,0x61746164);put(40,frames*8)
  const reverse=get('reverse')
  for(let i=0;i<frames;i++){
    const j=reverse?frames-1-i:i
    view.setFloat32(44+8*i,channels[0]![j]!*level,true)
    view.setFloat32(48+8*i,channels[1]![j]!*level,true)
  }
  return {data,length}
}

export function writeConvolver(fx:Effect,get:(key:string)=>number){
  const path=fx.impulsePath
  if(path&&(!validImpulsePath(path)||!/^Impulses\//i.test(path)))throw new Error('Locate the missing impulse or choose a replacement before exporting.')
  const {data,length}=path?{data:null,length:get('irDuration')}:wave(fx,get)
  const leaf=(fx.impulse?.name.split(/[\\/]/).at(-1)??'Orion').replace(/[^a-z0-9 _.-]/gi,'_').replace(/\.[^.]+$/,'')
  const label=new TextEncoder().encode(path?'%FLStudioData%\\Patches\\'+path.replaceAll('/','\\'):leaf.slice(0,170)+'.wav')
  if(label.length>=255)throw new Error('Locate the missing impulse to embed it before exporting this long file name.')
  const flat=[{x:0,y:.5,tension:0,shape:0},{x:1,y:.5,tension:0,shape:0}]
  const maps=names.map(name=>fx.maps?.[name]??flat)
  const pdc=get('irPdc')
  const size=22+label.length+(data?4+data.length:0)+36+(pdc?28:24)+maps.reduce((n,v)=>n+32+24*v.length,0)
  const state=new Uint8Array(size),view=new DataView(state.buffer)
  let pos=0
  const word=(n:number)=>{view.setInt32(pos,Math.round(n),true);pos+=4}
  const real=(n:number)=>{view.setFloat64(pos,n,true);pos+=8}
  word(pdc?0x000f0003:14)
  for(const name of ['irDry','irWet','irIn','irOut'])word(1000*get(name))
  state[pos++]=path?1:0
  state[pos++]=label.length
  state.set(label,pos)
  pos+=label.length
  if(data){
    word(data.length)
    state.set(data,pos)
    pos+=data.length
  }
  real(-1);real(-1);real(0);real(length)
  view.setFloat32(pos,.02,true)
  pos+=4
  for(const [i,map] of maps.entries()){
    word(i===4?3:6);word(3);word(map.length)
    let prev=0
    for(const q of map){
      real((q.x-prev)*(i===4?1:length));real(q.y)
      view.setFloat32(pos+0,q.tension,true)
      state[pos+4]=q.shape
      state[pos+7]=2
      pos+=8
      prev=q.x
    }
    word(0);word(-1);word(-1);word(-1);word(-1)
  }
  state[pos+2]=1
  state[pos+3]=get('irNorm')===2?1:0
  pos+=4
  if(pdc)word(pdc)
  word(pdc?1:0)
  word(1000*Math.log(1+6*get('pre')/500)/Math.log(7))
  word(1000*get('irSelf'))
  word(1000*clamp(Math.log2(get('time')),-1,1))
  word(1000*get('irEq'))
  return {name:'Fruity Convolver',state}
}
