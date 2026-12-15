import { Reader, safeName } from './formatsBinary'
import { rememberReference } from './formatsReference'
import { isTravellerPatch, scratchPhrase, type ScratchPoint, type TravellerPatch } from './traveller'

const utf8=new TextDecoder('utf-8',{fatal:true})
const legacy=new TextDecoder('windows-1252')
function decode(b:Uint8Array){
  try{return utf8.decode(b)}catch{return legacy.decode(b)}
}
export function readTraveller(bytes:Uint8Array,warnings?:Set<string>,owner?:object){
  if(bytes.length<20||bytes.length>2*1024*1024)return
  try{
    const r=new Reader(bytes)
    const word=()=>r.dword(true)
    const text=(limit:number)=>{
      const n=word()
      if(n>limit)throw new Error('Overlong scratch sample name')
      return decode(r.take(n)).split('\0',1)[0]!
    }
    const v=new DataView(bytes.buffer,bytes.byteOffset,bytes.length)
    const num=()=>{r.take(4);return v.getFloat32(bytes.length-r.remaining-4,true)}
    if(word()!==1000)return
    const header=word(),version=word()
    if(version<1000001||version>1000005)return
    const patch:TravellerPatch={selected:word(),keys:{}}
    const path=text(4096)
    if(bytes.length-r.remaining!==header+8)return
    const source=safeName(path.split(/[\\/]/).at(-1)!,255)
    const points=()=>{
      const count=word()
      if(count<2||count>512)throw new Error('Invalid scratch spline')
      return Array.from({length:count},():ScratchPoint=>{
        // Some legacy saves include opaque platform fields in each point.
        // Skip them without interpreting or retaining any of their values.
        r.take(8)
        const x=num(),y=num()
        r.take(4)
        const leftX=num(),leftY=num()
        r.take(4)
        const rightX=num(),rightY=num(),tension=num()
        r.take(4)
        const shape=word()
        r.take(8)
        return {x,y,leftX,leftY,rightX,rightY,tension,shape}
      })
    }
    let count=0
    while(r.remaining>8){
      if(word()!==2000||++count>120)return
      const declared=word(),startSize=r.remaining
      const key=word()
      if(key>119||patch.keys[key])return
      const steps=num(),speed=num(),attack=num(),release=num(),start=num(),end=num(),absolute=!!word()
      const name=safeName(text(512),96)
      const n=word()
      if(n<1||n>512)return
      const gates=Array.from({length:n},()=>({on:!!word(),x:num()}))
      const path=points(),level=points()
      // 64-bit builds use a short header count. The two curve lengths
      // frame each block independently of the older full payload count.
      if(declared!==startSize-r.remaining&&declared!==startSize-r.remaining-52*(path.length+level.length))return
      patch.keys[key]={name,steps,speed,attack,release,start,end,absolute,gates,path,level}
    }
    if(!count||word()!==3000||word()!==0||!isTravellerPatch(patch))return
    if(owner)rememberReference(owner,path)
    warnings?.add('Wave Traveller uses Orion scratch playback. Curves and fades are approximate. Link the source sample to hear the instrument.')
    return {patch,source}
  }catch{return}
}
export function writeTraveller(p:TravellerPatch,reference:string){
  if(!isTravellerPatch(p))throw new Error('Invalid Wave Traveller settings.')
  const encoder=new TextEncoder()
  const path=encoder.encode(safeName(reference.split(/[\\/]/).at(-1)!,255).replace(/[:%]/g,'_'))
  const fallback=scratchPhrase()
  const records=Array.from({length:120},(_,key)=>{
    const s=p.keys[key]??fallback
    const title=encoder.encode(s.name)
    const size=48+title.length+8*s.gates.length+60*(s.path.length+s.level.length)
    return {s,title,size,key}
  })
  const size=28+path.length+records.reduce((sum,k)=>sum+k.size+8,0)
  const out=new Uint8Array(size)
  const v=new DataView(out.buffer)
  let cursor=0
  const word=(x:number)=>{v.setUint32(cursor,x,true);cursor+=4}
  const num=(x:number)=>{v.setFloat32(cursor,x,true);cursor+=4}
  const text=(x:Uint8Array)=>{word(x.length);out.set(x,cursor);cursor+=x.length}
  const points=(curve:ScratchPoint[])=>{
    word(curve.length)
    for(const pt of curve){
      cursor+=8
      num(pt.x);num(pt.y);cursor+=4
      num(pt.leftX??-.042);num(pt.leftY??0);cursor+=4
      num(pt.rightX??.042);num(pt.rightY??0);num(pt.tension);cursor+=4
      word(pt.shape);cursor+=8
    }
  }
  word(1000);word(12+path.length);word(1000005);word(p.selected);text(path)
  for(const {s,title,size,key} of records){
    word(2000);word(size);word(key)
    ;[s.steps,s.speed,s.attack,s.release,s.start,s.end].forEach(num)
    word(+s.absolute);text(title)
    word(s.gates.length)
    for(const g of s.gates){word(+g.on);num(g.x)}
    points(s.path);points(s.level)
  }
  word(3000);word(0)
  return out
}
