import { safeName } from './formatsBinary'
import { clamp, type Effect } from './model'

const noteKeys=(name:string,n=12)=>Array.from({length:n},(_,i)=>name+i)
const pitchKeys=['speed','stereo','gender','fine','bypassAll',...noteKeys('bypass'),...noteKeys('pan',4),'',
  'formant','hertz','reference','midi','octaves','harmonize','key','scale','amount','velocity','minimum']
const pitchLimit=(key:string)=>key==='key'?11:key==='scale'?3:key==='minimum'?4:1
const pitchDefaults:Record<string,number>={speed:1,stereo:1,gender:.5,fine:.5,hertz:.5,minimum:2}
const pitchValue=(key:string)=>key.startsWith('pan')?.5:(pitchDefaults[key]??0)
const range=(n:number,min=0,max=1)=>Number.isFinite(n)&&n>=min&&n<=max
const effect=(type:Effect['type'],params:Record<string,number>):Effect=>({type,params,enabled:true,mix:1,amount:.5})

// Pitcher's SSLF block has an explicit enabled-key mask separate from the
// scale selector and bypass array. Native FSTs can append four empty bytes.
export function readPitcher(d:DataView):Effect|undefined {
  if((d.byteLength!==160&&d.byteLength!==164)||d.getUint32(0,true)!==0x464c5353||
    d.getUint32(4,true)!==152||d.getUint32(8,true)!==0x50545231)return
  const params:Record<string,number>={}
  for(const [i,key] of pitchKeys.entries()){
    const value=d.getFloat32(12+i*4,true)
    if(!range(value,0,pitchLimit(key)))return
    if(key)params[key]=value
  }
  for(let i=0;i<12;i++){
    const enabled=d.getUint8(144+i)
    if(enabled>1)return
    params['key'+i]=enabled
  }
  const trailing=d.getFloat32(156,true)
  if(trailing&&range(trailing))params.trailing=trailing
  return effect('pitcher',params)
}

export function writePitcher(fx:Effect) {
  const params=fx.params??{}
  const out=new Uint8Array(160)
  const d=new DataView(out.buffer)
  out.set(new TextEncoder().encode('SSLF'))
  d.setUint32(4,152,true)
  out.set(new TextEncoder().encode('1RTP'),8)
  pitchKeys.forEach((key,i)=>{
    if(key)d.setFloat32(12+4*i,clamp(params[key]??pitchValue(key),0,pitchLimit(key)),true)
  })
  for(let i=0;i<12;i++)out[144+i]=(params['key'+i]??1)>=.5?1:0
  d.setFloat32(156,clamp(params.trailing??0,0,1),true)
  return out
}

export const grossKeys=['timeSlot','volumeSlot','timeMix','volumeMix','attack','release','tension']
const grossRanges=[[0,35,0],[0,35,0],[0,256,256],[0,256,256],[0,10000,1765],[0,10000,1674],[-256,256,0]] as const
const grossName=(i:number)=>(i<36?'time':'volume')+(i%36)
type Curve=NonNullable<Effect['curve']>
const neutral:Curve=[{x:0,y:1,shape:2,tension:0},{x:1,y:1,shape:2,tension:0}]

// Gross Beat stores two banks of 36 envelopes with offsets measured in
// quarter-pattern units. Each point defines the segment arriving at it.
export function readGrossBeat(d:DataView):Effect|undefined {
  if(d.byteLength<6960||d.byteLength>512*1024)return
  const version=d.getUint32(0,true)
  if(version!==4&&version!==8&&version!==0x80003)return
  const params:Record<string,number>={}
  const maps:NonNullable<Effect['maps']>={}
  const mapNames:Record<string,string>={}
  const grossSlots:NonNullable<Effect['grossSlots']>={}
  for(const [i,key] of grossKeys.entries()){
    const value=d.getInt32(4+4*i,true)
    const [low,high]=grossRanges[i]!
    if(!range(value,low,high))return
    params[key]=value
  }
  const decoder=new TextDecoder(version===4?'windows-1252':'utf8')
  params.uiOption0=d.getUint8(40)&1
  params.dc=d.getUint8(44)&1
  params.advance=d.getUint8(45)&1
  params.uiOption1=d.getUint8(46)&1
  params.uiOption2=d.getUint8(47)&1
  params.clicks=version===4?1:d.getUint8(48)&1
  let at=version===4?48:49
  for(let i=0;i<72;i++) {
    const key=grossName(i)
    if(at>=d.byteLength)return
    const len=d.getUint8(at++)
    if(at+len+27>d.byteLength)return
    const name=safeName(decoder.decode(new Uint8Array(d.buffer,d.byteOffset+at,len)),160)
    if(name)mapNames[key]=name
    at+=len
    const trigger=d.getUint32(at,true),position=d.getUint32(at+4,true),hold=d.getUint32(at+8,true)
    const linked=!!d.getUint8(at+12),keyHeld=!!d.getUint8(at+13),oneShot=!!d.getUint8(at+14)
    if(trigger<=5&&position<=5&&hold<=2&&(trigger!==5||position!==5||hold||linked||keyHeld||oneShot))
      grossSlots[key]={trigger,position,hold,linked,keyHeld,oneShot}
    at+=15
    if(d.getUint32(at,true)!==3||![2,3].includes(d.getUint32(at+4,true)))return
    const n=d.getUint32(at+8,true)
    at+=12
    if(n<2||n>2048||at+n*24+20>d.byteLength)return
    const curve:Curve=[]
    let x=0
    for(let point=0;point<n;point++,at+=24) {
      const delta=d.getFloat64(at,true),y=d.getFloat64(at+8,true)
      const tension=d.getFloat32(at+16,true),shape=d.getUint8(at+20)
      if(!range(delta,0,4)||!range(y)||!range(tension,-1,1)||shape>12)return
      x+=delta/4
      if(x>1+1e-7)return
      curve.push({x:point===0?0:point===n-1?1:Math.min(x,1),y,tension,shape})
    }
    if(Math.abs(x-1)>1e-7)return
    maps[key]=curve
    at+=20
  }
  if(at!==d.byteLength)return
  return {...effect('grossbeat',params),maps,mapNames,grossSlots:Object.keys(grossSlots).length?grossSlots:undefined}
}

export function writeGrossBeat(fx:Effect) {
  const encoder=new TextEncoder()
  let size=49
  const slots=Array.from({length:72},(_,i)=>{
    const key=grossName(i)
    const curve=fx.maps?.[key]??neutral
    const name=encoder.encode(safeName(fx.mapNames?.[key]??'',160)).subarray(0,254)
    size+=48+curve.length*24+name.length
    return {name,curve,config:fx.grossSlots?.[key]}
  })
  if(size>512*1024)throw new Error('Gross Beat exceeds 512 KiB.')
  const out=new Uint8Array(size)
  const d=new DataView(out.buffer)
  let at=0
  const int=(n:number)=>{d.setInt32(at,n,true);at+=4}
  int(8)
  grossKeys.forEach((key,i)=>{
    const [lo,hi,fallback]=grossRanges[i]!
    int(Math.round(clamp(fx.params?.[key]??fallback,lo,hi)))
  })
  int(0)
  int(65536)
  const bit=(key:string,fallback=0)=>Number((fx.params?.[key]??fallback)>=.5)
  int(bit('uiOption0'))
  out.set([bit('dc'),bit('advance'),bit('uiOption1',1),bit('uiOption2',1),bit('clicks',1)],at)
  at+=5
  for(const {curve,name,config} of slots) {
    out[at++]=name.length
    out.set(name,at)
    at+=name.length
    int(clamp(config?.trigger??5,0,5));int(clamp(config?.position??5,0,5));int(clamp(config?.hold??0,0,2))
    out[at++]=Number(!!config?.linked);out[at++]=Number(!!config?.keyHeld);out[at++]=Number(!!config?.oneShot)
    int(3);int(3);int(curve.length)
    let last=0
    for(const p of curve){
      if(!range(p.x,last,1)||!range(p.y)||!range(p.tension,-1,1)||!Number.isInteger(p.shape)||!range(p.shape,0,12))
        throw new Error('Invalid Gross Beat envelope.')
      d.setFloat64(at,(p.x-last)*4,true)
      d.setFloat64(at+8,p.y,true)
      d.setFloat32(at+16,p.tension,true)
      d.setUint8(at+20,p.shape)
      at+=24
      last=p.x
    }
    if(curve.length<2||curve.length>2048||curve[0]!.x!==0||last!==1)throw new Error('Incomplete Gross Beat envelope.')
    int(0);int(-1);int(-1);int(-1);int(-1)
  }
  return out
}
