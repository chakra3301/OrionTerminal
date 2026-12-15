import { usesAutomation } from './patternEvents'
import { clipGainAt, visitWindow, valueAt, type Curve, type Score } from './audioPlan'
import { projectedPoints } from './automation'
import { clamp, type Channel, type Project } from './model'
import { layerSolo } from './routingLayers'
import { midiDevices, openMidiDevice, type Device } from './midiOutDevices'
import { MidiQueue } from './midiOutQueue'
import type { MidiControl } from './midiOutSettings'

type Route={device:Device;queue:MidiQueue}
const routes=new Map<number,Route>()
const requests=new Map<number,Device>()
const errors=new Map<number,string>()
const listeners=new Set<()=>void>()
let timer:number|undefined,version=0,master=0
function notify(){version++;listeners.forEach(fn=>fn())}
export function watchMidiOutputs(fn:()=>void){
  listeners.add(fn)
  return ()=>{listeners.delete(fn)}
}
export const midiOutVersion=()=>version
export const midiOutDevice=(port:number)=>routes.get(port)?.device
export const midiOutError=(port:number)=>errors.get(port)
export const midiOutPending=(port:number)=>requests.has(port)

export function disconnectMidiOut(port:number){
  requests.delete(port)
  errors.delete(port)
  const route=routes.get(port)
  routes.delete(port)
  try{route?.queue.close()}catch{/* Device was already disconnected. */}
  notify()
}

function failed(port:number,error:unknown){
  disconnectMidiOut(port)
  errors.set(port,error instanceof Error?error.message:String(error))
  notify()
}

function guarded(port:number,run:(queue:MidiQueue)=>void){
  const route=routes.get(port)
  if(!route)return
  try{run(route.queue)}catch(e){failed(port,e)}
}

let observing=false
function watchFocus(){
  if(observing)return
  observing=true
  window.addEventListener('blur',midiOutClose)
  window.addEventListener('pagehide',midiOutClose)
  document.addEventListener('visibilitychange',hidden)
}
function hidden(){if(document.hidden)midiOutClose()}

// Only an explicit click can bind a project's logical port to a physical
// device. Neither a project file nor an incoming MIDI event can do that.
export async function connectMidiOut(port:number,id:string){
  const device=midiDevices().find(d=>d.id===id)
  if(!device||!Number.isInteger(port)||port<0||port>255)throw new Error('Select a MIDI output.')
  if(requests.has(port)||[...requests.values()].some(d=>d.id===id)||
    [...routes].some(([n,r])=>n!==port&&r.device.id===id))throw new Error('This device is in use on another port.')
  if(document.hidden)throw new Error('Focus the DAW before connecting a MIDI output.')
  watchFocus()
  disconnectMidiOut(port)
  const request={...device}
  requests.set(port,request)
  notify()
  let queue:MidiQueue|undefined
  try{
    const sink=await openMidiDevice(id,e=>{
      if(queue&&routes.get(port)?.queue===queue)failed(port,e)
    })
    if(requests.get(port)!==request||document.hidden){sink.close();return}
    queue=new MidiQueue(sink)
    routes.set(port,{device,queue})
  }finally{
    if(requests.get(port)===request)requests.delete(port)
    notify()
  }
}

function drain(){
  let more=false
  const now=performance.now()
  for(const port of routes.keys())guarded(port,q=>{if(q.drain(now))more=true})
  if(more&&timer===undefined)timer=window.setTimeout(()=>{timer=undefined;drain()},10)
}

export function midiOutStop(){
  if(timer!==undefined){window.clearTimeout(timer);timer=undefined}
  for(const port of routes.keys())guarded(port,q=>q.panic())
}

export function midiOutClose(){
  if(timer!==undefined){window.clearTimeout(timer);timer=undefined}
  requests.clear()
  for(const port of routes.keys())disconnectMidiOut(port)
  if(observing){
    window.removeEventListener('blur',midiOutClose)
    window.removeEventListener('pagehide',midiOutClose)
    document.removeEventListener('visibilitychange',hidden)
    observing=false
  }
  notify()
}

export function midiOutPatch(channel:Channel){
  if(channel.voice!=='midiout')return
  guarded(channel.midiOut?.port??0,q=>q.sendPatch(channel,master,performance.now()))
}
export function midiOutDial(channel:Channel,control:MidiControl){
  if(channel.voice==='midiout')guarded(channel.midiOut?.port??0,q=>q.dial(channel,control,master,performance.now()))
}

export function midiOutUpdate(project:Project){
  master=project.masterPitch??0
  if(!routes.size)return
  const solo=layerSolo(project)
  const muted=new Set(project.channels.filter(c=>c.muted||solo.size&&!solo.has(c.id)).map(c=>c.id))
  const now=performance.now()
  for(const port of routes.keys()){
    const channels=project.channels.filter(c=>c.voice==='midiout'&&(c.midiOut?.port??0)===port)
    if(!channels.length){disconnectMidiOut(port);continue}
    guarded(port,q=>q.update(new Map(channels.map(c=>[c.id,c])),master,muted,now))
  }
  drain()
}

function wallTime(ctx:AudioContext,t:number){
  const stamp=ctx.getOutputTimestamp?.()
  if(stamp?.performanceTime&&stamp.contextTime!==undefined)
    return stamp.performanceTime+1000*(t-stamp.contextTime)
  return performance.now()+1000*(t-ctx.currentTime+(ctx.outputLatency||ctx.baseLatency||0))
}

type Motion={source:Channel;volume?:Curve;pan?:Curve;bend?:Curve;pitch?:Curve}
const curves=new WeakMap<Project,Motion[]>()

function moves(project:Project){
  const previous=curves.get(project)
  if(previous)return previous
  const lanes=new Map(project.automation.map(a=>[String(a.target),a]))
  const points=(key:string)=>{
    const lane=lanes.get(key)
    if(!lane)return
    const data=projectedPoints(project,lane)
    return data.length?data:undefined
  }
  const rows:Motion[]=[],master=points('masterPitch')
  for(const source of project.channels){
    if(source.voice!=='midiout'||!source.midiOut?.sendControls)continue
    const prefix='ch:'+source.id+':'
    const pitch=source.ignoreMasterPitch?undefined:master
    const volume=points(prefix+'volume'),pan=points(prefix+'pan'),bend=points(prefix+'bend')
    if(volume||pan||bend||pitch)rows.push({source,volume,pan,bend,pitch})
  }
  curves.set(project,rows)
  return rows
}

export function midiOutWindow(ctx:AudioContext,score:Score,start:number,end:number,time:number,chase:boolean,project:Project){
  if(!routes.size)return
  const solo=layerSolo(project)
  const timestamp=wallTime(ctx,time)
  const anchor=score.clock.time(start)
  let count=0
  // Controller lanes use project-time positions, including tempo edits,
  // pattern offsets and cropped automation clips. Limit to 50 Hz to leave
  // serial bandwidth for note messages on hardware DIN adapters.
  if(usesAutomation(project,score.clips[0]?.id===''?'pattern':'song')&&project.automation.length){
    const width=score.clock.time(end)-anchor
    for(const {source,volume,pan,bend,pitch} of moves(project)){
      if(source.muted||solo.size&&!solo.has(source.id))continue
      const port=source.midiOut!.port
      if(!routes.has(port))continue
      guarded(port,q=>{
        for(let delta=0;delta<width;delta+=.02){
          const step=score.clock.step(anchor+delta)
          const ch={...source}
          if(volume)ch.volume=valueAt(volume,step)*1.25
          if(pan)ch.pan=valueAt(pan,step)*2-1
          if(bend)ch.bend=(valueAt(bend,step)-.5)*96
          const master=pitch?(valueAt(pitch,step)-.5)*24:project.masterPitch??0
          q.automate(ch,master,timestamp+delta*1000)
        }
      })
    }
  }
  visitWindow(score,start,end,chase,(channel,note,step,_elapsed,duration,clipId)=>{
    if(channel.voice!=='midiout'||channel.muted||solo.size&&!solo.has(channel.id))return
    const port=channel.midiOut?.port??0
    if(!routes.has(port))return
    if(++count>1024)throw new Error('Too many simultaneous MIDI notes.')
    const clip=score.byId.get(clipId)
    const velocity=note.velocity*(clip?clipGainAt(clip,step):1)
    const at=timestamp+(score.clock.time(step)-anchor)*1000
    guarded(port,q=>q.note(channel,note.pitch,velocity,at,duration*1000,project.masterPitch??0,note.color,clipId))
  })
  drain()
}

export function midiOutCut(ctx:AudioContext,clip:string,at:number){
  if(!routes.size)return
  const time=wallTime(ctx,at)
  for(const port of routes.keys())guarded(port,q=>q.cut(clip,time))
  drain()
}

export async function previewMidiOut(channel:Channel,pitch:number,velocity:number,length:number,signal?:AbortSignal,
  masterPitch=0,color?:number){
  if(channel.muted||signal?.aborted||channel.voice!=='midiout')return
  const port=channel.midiOut?.port??0
  if(!routes.has(port))return
  guarded(port,q=>q.note(channel,pitch,velocity,performance.now(),1000*clamp(length,.01,180),
    masterPitch,color,undefined,signal))
  drain()
}
