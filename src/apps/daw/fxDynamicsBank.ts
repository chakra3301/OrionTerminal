import type { Effect } from './model'
import { readEffect as readChannel, writeEffect as writeChannel } from './formatsDynamics'
import { writeEffect as writeStudio } from './formatsFlStudioFx'
import { encodeStatic, maxData, maxKeysFor } from './fxStudioState'

// Both formats carry alternate settings in the same plugin state. Preserve
// display options, external key routing and reserved bytes across comparisons.
function copyParameters(bytes:Uint8Array,count:number,swap:boolean){
  const active=bytes.slice(4,4+count)
  if(swap)bytes.copyWithin(4,4+count,4+2*count)
  bytes.set(active,4+count)
}

export function dynamicsBank(fx:Effect,op:'copy'|'swap'):Partial<Effect>|undefined{
  if(fx.type==='limiter'&&fx.params?.native){
    const data=writeChannel(fx,120,false)!.state
    copyParameters(data,72,op==='swap')
    const edited=readChannel('Fruity Limiter',new DataView(data.buffer,data.byteOffset,data.byteLength),120)
    if(!edited)return
    return op==='swap'?{params:{...fx.params,...edited.params},nativeState:edited.nativeState}:{nativeState:edited.nativeState}
  }
  if(fx.type!=='maximus')return
  try{
    const source=writeStudio(fx,120,true)!.state
    const metadata=maxData(new DataView(source.buffer,source.byteOffset,source.byteLength))
    if(!metadata)return
    const head=source.slice(0,metadata.offset)
    copyParameters(head,maxKeysFor(metadata.version).length*4,op==='swap')
    const chunks=[head]
    let cursor=metadata.offset
    for(const [start,end] of metadata.spare){
      const current=source.slice(cursor,start)
      chunks.push(op==='swap'?source.slice(start,end):current,current)
      cursor=end
    }
    const length=chunks.reduce((n,c)=>n+c.length,0)
    if(length>65536)return
    const next=new Uint8Array(length)
    cursor=0
    for(const part of chunks){next.set(part,cursor);cursor+=part.length}
    const view=new DataView(next.buffer),edited=maxData(view)
    if(!edited)return
    const nativeState=encodeStatic(view)
    return op==='swap'?{params:{...fx.params,...edited.params},maps:edited.maps,nativeState}:{nativeState}
  }catch{return}
}
