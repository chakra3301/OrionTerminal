import { zipSync } from 'fflate'
import type { Project } from './model'
import { takeCapacity, type CapturePlan, type CaptureRoute } from './takePlan'

export const maxPins=16
// A normal click isolates one destination. Shift toggles membership while
// retaining the physical input order. Master can only be a single route.
export function nextArmed(armed:number[],bus:number,extend=false) {
  if(extend&&bus>0)return armed.includes(bus)?armed.filter(n=>n!==bus):[...armed.filter(n=>n>0),bus]
  return armed.length===1&&armed[0]===bus?[]:[bus]
}
export function channelPins(routes:CaptureRoute[],available=512) {
  const pins:number[]=[]
  if(routes.length<2||routes.length>maxPins)throw new Error('Choose between 2 and 16 input routes.')
  const buses=new Set<number>()
  for(const route of routes) {
    const {bus,first,channels}=route
    if(!Number.isInteger(bus)||bus<=0||bus>500||buses.has(bus))throw new Error('Choose a different mixer insert for each input.')
    buses.add(bus)
    if(!Number.isInteger(first)||first<0||![1,2].includes(channels)||first+channels>available)
      throw new Error('Choose inputs available on the selected device.')
    for(let i=0;i<channels;i++){
      const pin=first+i
      if(pins.includes(pin))throw new Error('Input '+(pin+1)+' is assigned twice. Select distinct inputs.')
      pins.push(pin)
    }
  }
  if(pins.length>maxPins)throw new Error('Select up to 16 physical input channels.')
  return pins
}
export const pinLabel=({first,channels}:CaptureRoute)=>String(first+1)+(channels===2?' + '+(first+2):'')
export function multiPlan(p:Project,plan:CapturePlan,routes:CaptureRoute[],available:number):CapturePlan {
  channelPins(routes,available)
  if(routes.some(r=>!p.inserts[r.bus]))throw new Error('Select available mixer inserts.')
  const limit=takeCapacity(p,routes.length)
  if(!limit)throw new Error('Not enough free channels, pattern slots or clips to place all inputs.')
  return {...plan,print:undefined,routes:routes.map(r=>({...r})),limit:plan.mode==='passes'?limit:plan.limit}
}

// One PCM stream per clock. The native and browser backends have already
// selected physical pins in route order, so the split never resamples.
export async function splitInputs(file:File,routes:CaptureRoute[],signal?:AbortSignal):Promise<File[]> {
  const pins=channelPins(routes)
  const header=await file.slice(0,44).arrayBuffer()
  const view=new DataView(header)
  if(view.byteLength!==44||view.getUint32(0)!==0x52494646||view.getUint32(8)!==0x57415645||
    view.getUint32(36)!==0x64617461||view.getUint16(20,true)!==1)throw new Error('Invalid capture header.')
  const rate=view.getUint32(24,true),stride=view.getUint16(32,true),size=view.getUint32(40,true)
  const width=view.getUint16(34,true)/8,channels=view.getUint16(22,true)
  if(![2,3].includes(width)||channels!==pins.length||rate<8000||rate>384000||!size||size>96*1024*1024||
    stride!==width*channels||size%stride||size>file.size-44)throw new Error('The captured PCM does not match the selected input channels.')
  const files=routes.map(route=>{
    const data=header.slice(0)
    const head=new DataView(data)
    const step=route.channels*width
    const bytes=size/stride*step
    head.setUint32(4,36+bytes+bytes%2,true)
    head.setUint16(22,route.channels,true)
    head.setUint32(28,rate*step,true)
    head.setUint16(32,step,true)
    head.setUint32(40,bytes,true)
    return {step,parts:[data] as BlobPart[],bytes}
  })
  const block=Math.floor(1024*1024/stride)*stride
  for(let i=0;i<size;i+=block){
    signal?.throwIfAborted()
    const data=new Uint8Array(await file.slice(44+i,44+Math.min(size,i+block)).arrayBuffer())
    let index=0
    for(const f of files) {
      const pcm=new Uint8Array(data.length/stride*f.step)
      let n=0
      for(let offset=index;offset<data.length;offset+=stride) {
        for(let j=0;j<f.step;j++)pcm[n++]=data[offset+j]!
      }
      index+=f.step
      f.parts.push(pcm)
    }
  }
  signal?.throwIfAborted()
  return files.map((f,i)=>{
    const r=routes[i]!
    const name=file.name.replace(/\.wav$/i,'')+' · Input '+pinLabel(r)+' · Insert '+r.bus+'.wav'
    if(f.bytes%2)f.parts.push(new Uint8Array(1))
    return new File(f.parts,name,{type:'audio/wav'})
  })
}

// The recovery export uses the uninterrupted original before punching,
// looping, effect processing or Playlist edits, including incomplete passes.
export async function inputArchive(file:File,routes:CaptureRoute[],signal?:AbortSignal){
  const files=await splitInputs(file,routes,signal)
  const data:Record<string,Uint8Array>={}
  for(const f of files){
    signal?.throwIfAborted()
    data[f.name]=new Uint8Array(await f.arrayBuffer())
  }
  signal?.throwIfAborted()
  return new Blob([new Uint8Array(zipSync(data,{level:0}))],{type:'application/zip'})
}

// Prefer already linked recording lanes, then unused inserts, then other
// destinations. Mapping remains visible and editable before arming a device.
export function suggestedBuses(p:Project,armed:number[]) {
  const all=p.inserts.map((_,i)=>i).slice(1)
  const linked=Object.values(p.tracks??{}).flatMap(t=>t.mode==='audio'&&t.insert?[t.insert]:[])
  const used=new Set(p.channels.map(c=>c.insert))
  const free=all.filter(i=>!used.has(i)&&!p.inserts[i]?.effects.some(Boolean))
  return [...new Set([...armed,...linked,...free,...all].filter(n=>n>0&&p.inserts[n]))]
}
export function suggestedRoutes(p:Project,armed:number[],width:1|2=1,count=Math.max(2,armed.length)) {
  return suggestedBuses(p,armed).slice(0,Math.min(count,maxPins/width))
    .map((bus,i)=>({bus,first:i*width,channels:width}))
}
