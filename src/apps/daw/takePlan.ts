import type { TimeRange } from './audioPlan'
import { songLength, stepsPerBar, type Project } from './model'
import { tempoMap } from './tempo'

export type TakeMode='linear'|'punch'|'passes'
export type CaptureRoute={first:number;channels:1|2;bus:number}
export interface CapturePlan {
  routes?:CaptureRoute[]
  mode:TakeMode
  region?:TimeRange
  seconds?:number
  print?:number
  limit?:number
}

// Each take needs a channel, pattern, note and clip. Two or more passes
// also need an extra clip for the comp on the active arrangement.
export function takeCapacity(p:Project,inputs=1) {
  const clips=(row:Pick<Project,'clips'|'automation'>)=>row.automation.reduce((n,a)=>n+(a.clips?.length??0),row.clips.length)
  const active=clips(p)
  if(!Number.isInteger(inputs)||inputs<1||inputs>16)return 0
  const available=Math.floor(Math.min(100000-active,500000-active-(p.alternates??[]).reduce((n,a)=>n+clips(a),0))/inputs)
  return Math.max(0,Math.min(Math.floor(Math.min(500,512-p.channels.length,1024-p.patterns.length,
    250000-p.patterns.reduce((n,a)=>n+a.notes.length,0))/inputs),available>1?available-1:available))
}

export function capturePlan(p:Project,mode:TakeMode,selection:TimeRange|undefined,start:number,bars:number,print?:number):CapturePlan {
  const capacity=takeCapacity(p)
  if(!capacity)throw new Error('Free up a channel, pattern, note and Playlist clip before recording.')
  if(print!==undefined&&(!Number.isInteger(print)||print<1||!p.inserts[print]))throw new Error('Choose a mixer insert for printing.')
  if(mode==='linear')return {mode,print}
  const end=songLength(p)
  const size=stepsPerBar(p)*bars
  const from=start+size>end+1e-6?Math.max(0,end-size):start
  const region=selection??{start:from,end:Math.min(end,from+size)}
  if(!(region.start>=0&&region.end>region.start&&region.end<=end+1e-6))throw new Error('Choose a recording region within the Playlist.')
  const clock=tempoMap(p,'song')
  const seconds=clock.time(region.end)-clock.time(region.start)
  if(!Number.isFinite(seconds)||seconds<.025)throw new Error('Select at least 25 milliseconds of the Playlist.')
  const limit=mode==='punch'?1:capacity
  return {mode,print,region,seconds,limit}
}

// Derive every boundary from the original frame clock. Incrementing by a
// rounded period would put later takes several samples out of alignment.
export function takeSlices(frames:number,rate:number,plan:CapturePlan){
  if(!Number.isInteger(frames)||frames<=0||!(rate>0))throw new Error('The recording is empty.')
  const period=(plan.seconds??0)*rate
  if(plan.mode==='linear')return [{first:0,stop:frames,complete:true}]
  if(!Number.isFinite(period)||period<1)throw new Error('Invalid recording range.')
  const rows:{first:number;stop:number;complete:boolean}[]=[]
  for(let i=0;i<(plan.mode==='punch'?1:plan.limit??500);i++) {
    const first=Math.round(i*period),end=Math.round((i+1)*period)
    const stop=Math.min(end,frames)
    if(first>=stop)break
    if(i>0&&stop-first<Math.min(.02*rate,period*.05))break
    rows.push({first,stop,complete:stop===end})
  }
  return rows
}

export async function splitTake(file:File,plan:CapturePlan) {
  if(plan.mode==='linear')return [{file,complete:false}]
  const header=await file.slice(0,44).arrayBuffer()
  const view=new DataView(header)
  if(view.byteLength!==44||view.getUint32(0)!==0x52494646||view.getUint32(8)!==0x57415645||
    view.getUint32(36)!==0x64617461||view.getUint16(20,true)!==1)throw new Error('Invalid capture header.')
  const rate=view.getUint32(24,true),stride=view.getUint16(32,true),size=view.getUint32(40,true)
  const bits=view.getUint16(34,true),channels=view.getUint16(22,true)
  if(![16,24].includes(bits)||![1,2].includes(channels)||rate<8000||rate>384000||
    stride!==bits*channels/8||size%stride||size>file.size-44)throw new Error('Invalid capture length.')
  const rows=takeSlices(size/stride,rate,plan)
  return rows.map(({first,stop,complete},index)=>{
    const bytes=(stop-first)*stride
    view.setUint32(4,36+bytes+bytes%2,true)
    view.setUint32(40,bytes,true)
    const name=file.name.replace(/\.wav$/i,'')+(plan.mode==='passes'?' · Take '+(index+1):'')+'.wav'
    const parts=[header,file.slice(44+first*stride,44+stop*stride),new Uint8Array(bytes%2)]
    return {file:new File(parts,name,{type:'audio/wav'}),complete}
  })
}
