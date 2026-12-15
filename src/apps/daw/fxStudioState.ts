import { maxBands, studioKeys, studioSpecs } from './fxStudio'
import { pedalData,phaserData } from './fxStudioPedals'
import type { Effect } from './model'

// Maximus has two banks of 58 or 59 control words followed by variable
// display settings, then four pairs of current and alternate maps.
// Match the envelope start of known layouts and reject unknown revisions.
const revisions=new Map([
  [2,490],[3,498],[4,501],[5,505],[6,509],[7,510],[8,510],[9,510],[10,510],
  [0xa0003,510],[0xb0003,514],[0xe0003,539],[0xf0003,543],
])
export const maxKeysFor=(version:number)=>studioKeys.maximus.filter(k=>version!==2||k!=='lowCut')
export function maxData(view:DataView){
  if(view.byteLength<490||view.byteLength>65536)return
  const version=view.getUint32(0,true),offset=revisions.get(version)
  if(!offset||view.byteLength<offset)return
  const keys=maxKeysFor(version),params:Record<string,number>={}
  for(let i=0;i<keys.length;i++){
    const value=view.getInt32(4+i*4,true)
    const key=keys[i]!,c=studioSpecs.maximus[key]!
    if(value<c.min||value>c.max)return
    params[key]=value
  }
  let cursor=offset
  const spare:Array<[number,number]>=[]
  const maps:NonNullable<Effect['maps']>={}
  for(let i=0;i<8;i++){
    const start=cursor
    if(cursor+12>view.byteLength||view.getUint32(cursor,true)!==3)return
    const kind=view.getUint32(cursor+4,true),count=view.getUint32(cursor+8,true)
    if((kind!==2&&kind!==3)||count<2||count>2048||cursor+32+count*24>view.byteLength)return
    cursor+=12
    const points=[]
    let x=0
    for(let j=0;j<count;j++,cursor+=24){
      const dx=view.getFloat64(cursor,true),y=view.getFloat64(cursor+8,true)
      const tension=view.getFloat32(cursor+16,true),shape=view.getUint8(cursor+20)
      x+=dx
      if(!Number.isFinite(x+y+tension)||dx<0||x>1.00001||y<0||y>1||Math.abs(tension)>1||shape>12)return
      if(!(i%2))points.push({x:Math.min(1,x),y,tension,shape})
    }
    if(!(i%2))maps[maxBands[i/2]!]=points
    cursor+=20
    if(i%2)spare.push([start,cursor])
  }
  if(cursor!==view.byteLength)return
  return {version,offset,spare,params,maps}
}

export function encodeStatic(view:DataView){
  let binary=''
  for(let i=0;i<view.byteLength;i+=8192)
    binary+=String.fromCharCode(...new Uint8Array(view.buffer,view.byteOffset+i,Math.min(8192,view.byteLength-i)))
  return btoa(binary)
}

export function restoreStatic(type:string,value?:string){
  if(!value||typeof value!=='string'||value.length>87384||value.length%4)return
  try{
    const bytes=Uint8Array.from(atob(value),c=>c.charCodeAt(0))
    const view=new DataView(bytes.buffer)
    if(type==='wavecandy'&&displayOffset(view)!==undefined)return bytes
    if(type==='maximus'&&maxData(view))return bytes
    if(type==='hardcore'&&pedalData(view))return bytes
    if(type==='vintagephaser'&&phaserData(view))return bytes
    if(type==='delaybank'&&bytes.length===792&&[15,16].includes(view.getInt32(0,true)))return bytes
  }catch{return}
}

// Wave Candy serializes two length-prefixed labels between its palette
// and display options. Only the view selector is shared with Orion.
export function displayOffset(view:DataView){
  if(view.byteLength<740||view.byteLength>1340)return
  const version=view.getUint32(0,true)
  const tail=[0,96,100,104,0,0,121,122,123,124][version]
  if(!tail)return
  let cursor=version<4?632:680
  for(let i=0;i<2;i++){
    if(cursor>=view.byteLength)return
    cursor+=1+view.getUint8(cursor)
  }
  cursor+=8
  if(cursor+tail!==view.byteLength||view.getUint32(cursor,true)>3)return
  return cursor
}
