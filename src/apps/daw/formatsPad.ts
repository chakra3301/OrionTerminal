import { newXY, newXYZ, padKeys, padSpecs, padUnits, validPad, type PadKind, type PadState } from './controllerPad'
import type { Effect } from './model'

// The original XY pad uses a single byte for the joystick switch. In
// revision 2 the same position stores a signed device number, -1 for off.
export function readPad(type:PadKind,v:DataView):Effect|undefined{
  if(v.byteLength<46||v.byteLength>256*1024)return
  try{
    let offset=0
    const int=()=>{const x=v.getInt32(offset,true);offset+=4;return x}
    const word=()=>v.getUint8(offset++)
    const float=()=>{const x=v.getFloat32(offset,true);offset+=4;return x}
    const double=()=>{const x=v.getFloat64(offset,true);offset+=8;return x}
    const version=int()
    const params:Record<string,number>={}
    for(const key of padKeys(type)){
      const x=int()/padUnits(type,key)
      const spec=padSpecs[type][key]!
      if(x<spec.min||x>spec.max)return
      params[key]=x
    }
    let pad:PadState
    if(type==='xyctrl'){
      if(version!==1&&version!==2)return
      const selected=word(),len=word()
      const background=String.fromCharCode(...Array.from({length:len},word))
      const device=version===1?word()-1:int()
      pad={kind:type,version,background,selected,device,axes:Array.from({length:5},int)}
    }else{
      if(version!==3)return
      pad={kind:type,mode:int(),size:int(),offsets:[],maps:[]}
      let budget=8192
      for(let i=0;i<6;i++){
        if(!(i%2))pad.offsets.push(int(),int())
        if(int()!==3||int()!==3)return
        const count=int()
        if(count<2||count>2048||(budget-=count)<0||offset+24*count>v.byteLength)return
        let x=0
        const points=Array.from({length:count},()=>({x:x+=double(),y:double(),tension:float(),flags:int()}))
        pad.maps.push({points,options:Array.from({length:5},int)})
      }
    }
    if(offset===v.byteLength&&validPad(pad))return {type,pad,params,amount:.5,mix:1,enabled:true}
  }catch{return}
}

export function writePad(fx:Effect) {
  const type=fx.type
  if(type!=='xyctrl'&&type!=='xyzctrl')throw new Error('Choose a controller pad.')
  const p=fx.pad??(type==='xyctrl'?newXY():newXYZ())
  if(type!==p.kind||!validPad(p))throw new Error('Invalid pad settings.')
  const version=p.kind==='xyzctrl'?3:p.device>0?2:p.version
  const count=p.kind==='xyctrl'?46+p.background.length+20+(version===1?1:4):
    56+24+p.maps.reduce((n,m)=>n+32+24*m.points.length,0)
  const bytes=new Uint8Array(count)
  const view=new DataView(bytes.buffer)
  let at=0
  const int=(n:number)=>{view.setInt32(at,n,true);at+=4}
  const float=(n:number)=>{view.setFloat32(at,n,true);at+=4}
  const double=(n:number)=>{view.setFloat64(at,n,true);at+=8}
  int(version)
  for(const key of padKeys(type)){
    const v=fx.params?.[key]??padSpecs[type][key]!.initial
    int(Math.round(v*padUnits(type,key)))
  }
  if(p.kind==='xyctrl'){
    bytes[at++]=p.selected
    bytes[at++]=p.background.length
    for(const c of p.background)bytes[at++]=c.charCodeAt(0)
    if(version===1)bytes[at++]=p.device+1
    else int(p.device)
    p.axes.forEach(int)
  }else{
    int(p.mode)
    int(p.size)
    p.maps.forEach((map,i)=>{
      if(!(i%2)){int(p.offsets[i]!);int(p.offsets[i+1]!)}
      int(3);int(3);int(map.points.length)
      let x=0
      for(const pt of map.points){
        double(pt.x-x);double(pt.y);float(pt.tension);int(pt.flags)
        x=pt.x
      }
      map.options.forEach(int)
    })
  }
  return bytes
}
