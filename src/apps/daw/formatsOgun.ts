import { zlibSync } from 'fflate'
import { defaultOgun, isOgunPatch, ogunNames, ogunPosition, ogunUnits, type OgunPatch } from './ogun'
import { clamp } from './model'
import { inflatePatch } from './formatsInflate'

// Event 213. Earlier revisions include an RTF annotation before the
// articulators. Its byte count is sufficient, and the text is never parsed.
// The final four curves are forced harmonics, impulse, decay and release EQ.
const starts=new Map([[0,242],[1,243],[4,246],[7,247],[8,251],[9,267],[11,268],[12,269],[13,275],[14,275],[17,275]])
const modern=new Set([18,0x120003,0x130003])
type Table={offset:number;count:number;meta:number}
type Stage={attack:number;decay:number;sustain:number;release:number;level:number}

function points(data:DataView,table:Table,fn:(i:number,x:number,y:number,t:number,s:number)=>void){
  let x=0
  for(let i=0;i<table.count;i++){
    const at=table.offset+24*i
    const delta=data.getFloat64(at,true),value=data.getFloat64(at+8,true),t=data.getFloat32(at+16,true)
    if(!Number.isFinite(delta)||delta<0||delta>1e6||!Number.isFinite(value)||!Number.isFinite(t))
      throw new Error('Invalid harmonic map.')
    x+=delta
    fn(i,x,clamp(value,0,1),clamp(t,-1,1),data.getUint8(at+20))
  }
}

function volume(data:DataView,table:Table,bpm:number):Stage|undefined{
  const read=(i:number)=>data.getInt32(table.meta+4*i,true)
  if(read(1)!==-1||!table.count)return
  const unit=(read(0)&1)?60/bpm:.5
  const hold=read(4)<0?table.count-1:Math.min(table.count-1,read(4))
  let time=0,peakTime=0,level=0,held=0,sustain=0
  points(data,table,(i,x,y)=>{
    time=x*unit
    if(i<=hold&&y>level){level=y;peakTime=time}
    if(i===hold){held=time;sustain=y}
  })
  const scale=(n:number)=>clamp(read(n)/128,0,2)
  return {attack:clamp(peakTime*scale(5),0,8),decay:clamp((held-peakTime)*scale(6),.001,12),
    sustain:level?sustain/level:0,release:clamp((time-held)*scale(8),.002,8),level}
}

function decode(data:DataView,rev:number,offset:number,bpm:number) {
  const old=rev<8
  const get=(i:number)=>old&&i===2?0:data.getInt32(4*(old&&i>2?i-1:i),true)
  let pos=offset
  const read=()=>{const n=data.getUint32(pos,true);pos+=4;return n}
  const table=(expected:number)=>{
    const kind=read(),r=read(),count=read()
    if(kind!==expected||r<2||r>3||count>(kind===3?32768:4096))throw new Error('Invalid articulation.')
    const offset=pos,meta=pos+24*count
    pos=meta+(kind===3?20:kind===2&&r===3?40:36)
    if(pos>data.byteLength)throw new Error('Incomplete articulation.')
    return {offset,count,meta}
  }
  const targets=rev<=1?9:rev<=9?11:13
  let env:Stage|undefined
  for(let i=0;i<targets;i++) {
    const header=read()
    if(header!==2&&header!==3)return
    pos+=12
    const adsr=table(1)
    if(i===0)env=volume(data,adsr,bpm)
    table(2)
    for(let j=0;j<4;j++)table(3)
  }
  const forced=rev>=7?table(3):undefined
  const initial=table(3),later=table(3),released=table(3)
  if(pos!==data.byteLength)return
  const maps=[forced,initial,later,released].map((tab,i)=>{
    const values:number[]=[]
    if(tab?.count)points(data,tab,(_,x,y,t,s)=>{
      values.push(Math.min(1,x),y,t,s<=12?s:0)
    })
    if(!values.length)values.push(0,i?.5:0,0,0)
    if(values.length===4)values.push(1,values[1]!,0,0)
    return values
  })
  const patch:OgunPatch={
    values:ogunNames.map((_,i)=>ogunPosition(i,get(i))),richness:get(52),
    log:old||!!data.getUint8(231),maps,envelope:env,
  }
  if(isOgunPatch(patch))return patch
}

export function readOgun(payload:Uint8Array,bpm:number,auto=false) {
  if(payload.length<12||payload.length>1024*1024)return
  const revision=new DataView(payload.buffer,payload.byteOffset,4).getUint32(0,true)
  const start=starts.get(revision)
  if(!start&&!modern.has(revision))return
  try {
    const data=inflatePatch(payload,2*1024*1024,1024)
    if(!data)return
    let pos=start?start+data.getUint32(start-4,true):272+2*data.getUint8(271)
    // Revision 19 Autogun adds a tag after the UTF-16 patch annotation.
    if(revision===0x130003&&data.getUint32(pos,true)===0xb79de98b)pos+=4
    const patch=decode(data,revision,pos,bpm)
    if(auto&&patch){
      // Imported states carry a complete tone. Index it locally for
      // browsing without inventing a native preset number.
      let seed=2166136261
      for(const v of patch.values)seed=Math.imul(seed^Math.round(v*65536),16777619)
      for(const m of patch.maps)for(const v of m)seed=Math.imul(seed^Math.round(v*65536),16777619)
      patch.auto={seed:seed>>>0,magic:0,imported:true}
    }
    return patch
  } catch { return }
}

// Generate a clean revision 12 patch. No RTF, external references or opaque
// plugin data. The other twelve articulators and built-in effects are neutral.
export function writeOgun(p:OgunPatch=defaultOgun()) {
  if(!isOgunPatch(p))throw new Error('Invalid Ogun settings.')
  const size=16384+p.maps.reduce((total,m)=>total+6*m.length,0)
  const bytes=new Uint8Array(size)
  const view=new DataView(bytes.buffer)
  let at=0
  function ints(...values:number[]) {
    for(const value of values) { view.setInt32(at,value,true);at+=4 }
  }
  ints(...p.values.map((x,i)=>ogunUnits(i,x)))
  at=80;ints(512,1024)
  at=120;ints(1)
  at=140;ints(80)
  at=172;ints(8192,32768,49152,16384,16384,16384,0,0,-1,p.richness,0,1)
  for(const i of [220,221,222,223,226,229,249,250,257])bytes[i]=1
  bytes[231]=Number(p.log)
  at=261;ints(2,0)
  const flat=(n:number)=>[0,n,0,0,1,n,0,0]
  const graph=(kind:number,points:number[],meta:number[])=>{
    ints(kind,2,points.length/4)
    let prev=0
    for(let j=0;j<points.length;j+=4) {
      const x=points[j]!
      view.setFloat64(at,x-prev,true)
      view.setFloat64(at+8,points[j+1]!,true)
      view.setFloat32(at+16,points[j+2]!,true)
      view.setUint8(at+20,points[j+3]!)
      at+=24
      prev=x
    }
    ints(...meta)
  }
  const eq=(points:number[])=>graph(3,points,[0,-1,-1,-1,-1])
  for(let i=0;i<13;i++){
    ints(2,0,0x3f800000,0x3f800000)
    const env=!i?p.envelope:undefined
    const a=(env?.attack??.01)*2,d=a+(env?.decay??.1)*2,r=d+(env?.release??.06)*2
    const peak=env?.level??1
    graph(1,[0,0,0,0,a,peak,0,0,d,peak*(env?.sustain??.7),0,0,r,0,0,0],[0,env?-1:0,1,-1,2,128,128,0,128])
    graph(2,flat(.5),[0,0,-1,-1,1,40000,0,0,0])
    for(let k=0;k<4;k++)eq(flat([0,4,5,6,7,8,10].includes(i)?1:.5))
  }
  for(const line of p.maps)eq(line)
  const payload=zlibSync(bytes.subarray(0,at))
  if(payload.length>1024*1024-4)throw new Error('Ogun preset exceeds 1 MiB compressed.')
  const out=new Uint8Array(payload.length+4)
  out[0]=12
  out.set(payload,4)
  return out
}
