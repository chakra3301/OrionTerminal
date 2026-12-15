import { flexLabel } from './formatsFlex'
import type { FlexPack } from './flex'

// A browser can import the directory from a user-selected pack. Its first
// data offset bounds the directory. Skip all preset and audio payloads.
export async function flexDirectory(file:Blob&{name:string}):Promise<FlexPack> {
  const pack=file.name.replace(/\.flexpack$/i,'')
  const invalid=()=>new Error('Choose a supported FLEX pack with a readable preset directory.')
  if(!pack||pack===file.name||!flexLabel(pack)||file.size<32)throw invalid()
  const head=new DataView(await file.slice(0,12).arrayBuffer())
  const count=head.getUint32(4),size=head.getUint32(8)
  if(head.getUint32(0)!==2||!count||count>65536||size<2||size>1024||28+size>file.size)throw invalid()
  const offset=new DataView(await file.slice(12+size,20+size).arrayBuffer())
  const first=Number(offset.getBigUint64(0))
  if(first<8+count*22||first>8*1024*1024||first>file.size)throw invalid()
  const bytes=await file.slice(0,first).arrayBuffer()
  const view=new DataView(bytes)
  const decoder=new TextDecoder()
  const presets=new Set<string>()
  let cursor=8
  for(let i=0;i<count;i++) {
    if(cursor>first-22)throw invalid()
    const n=view.getUint32(cursor)
    cursor+=4
    if(n<2||n>1024||cursor+n+16>first||view.getUint8(cursor+n-1)!==0)throw invalid()
    const name=decoder.decode(new Uint8Array(bytes,cursor,n-1))
    cursor+=n
    const start=Number(view.getBigUint64(cursor)),length=Number(view.getBigUint64(cursor+8))
    cursor+=16
    if(start<first||start>file.size||length>file.size-start)throw invalid()
    if(!name.endsWith('.flexpreset'))continue
    const label=name.slice(0,-11)
    if(label&&flexLabel(label)&&presets.size<8192)presets.add(label)
  }
  if(!presets.size)throw invalid()
  return {pack,presets:[...presets].sort()}
}
