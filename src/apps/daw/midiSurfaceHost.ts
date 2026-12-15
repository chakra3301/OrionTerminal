import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import type { EditorSession, Transport } from './session'
import type { Windows } from './Windows'
import type { useInput } from './input'
import type { RemoteInput } from './midiInput'
import type { useMixerControls } from './useMixerControls'
import type { useMixerTracks } from './mixerTracks'
import { errorText } from './session'
import { meterMap } from './editorsMeter'
import { addressText, bind, byAction, mixerBank, readLayouts, sameAddress, surfaceMotion, surfaceTarget,
  type Profile, type SurfaceMessage, type RemoteAction } from './midiSurface'
import { padIndex, type PerformanceControl } from './midiSurfaceGrid'
import { useMidiClock } from './midiClockHost'
import { surfaceLights, type Indicators } from './midiSurfaceOutput'
import { listMidiDevices, openMidiDevice, type Device } from './midiOutDevices'

export type SurfaceMixer=Pick<ReturnType<typeof useMixerTracks>,'mute'|'solo'>
type Props={
  session:EditorSession;transport:Transport;mapping:ReturnType<typeof useMixerControls>;input:ReturnType<typeof useInput>
  win:Windows;index:number;select:(index:number)=>void;focused:boolean;enabled:boolean;panel:boolean
  remote:RefObject<RemoteInput|undefined>;report:(text:string)=>void
}
const storage='orion-daw.midi.layouts.v1'
function read(){
  try{return readLayouts(JSON.parse(localStorage.getItem(storage)??'null'))}
  catch{return readLayouts(undefined)}
}
export function useMidiSurface({session:s,transport:t,mapping,input,win,index,select,focused,enabled,panel,remote,report}:Props) {
  const clock=useMidiClock({t,mode:s.mode,focused,enabled:enabled&&win.front!=='live',
    busy:input.recording||input.preparing||input.waiting,report})
  const [layouts,write]=useState(read)
  const [slot,show]=useState(0)
  const [active,setActive]=useState(false)
  const [anySource,setAny]=useState(false)
  const [capture,learn]=useState<{action:RemoteAction;row:boolean}>()
  const [monitor,display]=useState<SurfaceMessage>()
  const [issue,warn]=useState('')
  const [devices,list]=useState<Device[]>([])
  const [port,showPort]=useState('')
  const [output,connected]=useState<string>()
  const [pending,opening]=useState(false)
  const lights=useRef<ReturnType<typeof surfaceLights>|undefined>(undefined)
  const live=useRef<PerformanceControl|null>(null)
  const mixer=useRef<SurfaceMixer|undefined>(undefined)
  const [motion]=useState(surfaceMotion)
  const generation=useRef(0)
  const accepting=useRef(false)
  const lastRead=useRef(0)
  const notice=useRef(0)
  const bank=mixerBank(index)
  const project=s.project
  const profile=layouts[slot]!
  const disconnect=useCallback(()=>{
    generation.current++
    try{lights.current?.close()}catch{/* Device already gone. */}
    lights.current=undefined
    connected(undefined)
    opening(false)
  },[])
  function reset(){
    motion.reset()
    accepting.current=false
    learn(undefined)
  }
  function enable(b:boolean){
    reset()
    setActive(b)
    if(!b)disconnect()
  }
  function choose(i:number){
    enable(false)
    show(i)
    warn('')
  }
  function save(next:Profile){
    reset()
    disconnect()
    const updated=layouts.map((a,i)=>i===slot?next:a)
    write(updated)
    try{localStorage.setItem(storage,JSON.stringify(updated));warn('')}
    catch{warn('Storage unavailable. This layout will last until the window closes.')}
  }
  function listen(action?:RemoteAction,row=false){
    reset()
    warn('')
    if(action){
      disconnect()
      accepting.current=true
      learn({action,row})
    }
  }
  useEffect(()=>{
    if(!panel)listen()
  },[panel])
  useEffect(()=>{
    if(!input.midi)enable(false)
  },[input.midi])
  useEffect(()=>{
    function suspend(){reset();disconnect()}
    function hidden(){if(document.hidden)suspend()}
    window.addEventListener('blur',suspend)
    window.addEventListener('pagehide',suspend)
    document.addEventListener('visibilitychange',hidden)
    if(!focused)suspend()
    return ()=>{
      window.removeEventListener('blur',suspend)
      window.removeEventListener('pagehide',suspend)
      document.removeEventListener('visibilitychange',hidden)
      generation.current++
      lights.current?.close()
      lights.current=undefined
    }
  },[focused])
  async function scan(){
    disconnect()
    const id=generation.current
    showPort('')
    list([])
    warn('')
    opening(true)
    try{
      const destinations=await listMidiDevices()
      if(generation.current!==id)return
      list(destinations)
      if(!destinations.length)warn('No connected MIDI outputs.')
    }catch(e){if(generation.current===id)warn(errorText(e))}
    finally{if(generation.current===id)opening(false)}
  }
  async function connect(){
    const device=devices.find(d=>d.id===port)
    if(!active||!input.midi||!profile.links.some(b=>b.feedback)&&!profile.pads?.feedback||!device||!focused||document.hidden||pending)return
    disconnect()
    const id=generation.current
    opening(true)
    warn('')
    function failed(e:unknown){
      if(generation.current!==id)return
      disconnect()
      warn(errorText(e))
      report(errorText(e))
    }
    try{
      const sink=await openMidiDevice(device.id,failed)
      if(generation.current!==id||document.hidden){sink.close();return}
      lights.current=surfaceLights(sink)
      connected(device.name)
    }catch(e){failed(e)}
    finally{if(generation.current===id)opening(false)}
  }
  const state:Indicators={project,channel:s.channel,bank,index,last:mapping.last.current,playing:t.playing,
    armed:t.armed,loop:t.loop,metronome:t.metronome,song:s.mode==='song',front:win.front}
  const latest=useRef(state)
  latest.current=state
  useEffect(()=>{
    if(!output)return
    const refresh=()=>{
      try{lights.current?.update(profile.links,{...latest.current,live:live.current??undefined},performance.now(),profile.pads)}
      catch(e){disconnect();warn(errorText(e));report(errorText(e))}
    }
    refresh()
    const timer=window.setInterval(refresh,50)
    return ()=>window.clearInterval(timer)
  },[output,profile,disconnect])
  function press(action:RemoteAction){
    const key=action.column??action.id
    if(key==='stop'){
      live.current?.stop()
      if(input.recording)input.finish()
      if(input.preparing)input.cancelPreparation()
      t.stop()
      return
    }
    if(input.recording||input.preparing||input.waiting)return
    const n=action.row!==undefined?bank+action.row:index
    if(key==='live'){win.open('live');return}
    if(key.startsWith('live')){
      if(win.front==='live')live.current?.run(key)
      return
    }
    if(win.front==='live'&&key==='toggle'){live.current?.run('liveToggle');return}
    if(!project.inserts[n])return
    const delta=key.startsWith('prev')?-1:1
    switch(key){
      case 'toggle':t.toggle();break
      case 'play':if(!t.playing&&!t.pendingInput)t.toggle();break
      case 'arm':t.arm(!t.armed);break
      case 'mode':t.seek(0,s.mode==='song'?'pattern':'song');break
      case 'loop':t.setLoop(!t.loop);break
      case 'click':t.setMetronome(!t.metronome);break
      case 'undo':s.undo();break
      case 'redo':s.redo();break
      case 'back':case 'next':{
        const bars=meterMap(project,s.mode==='pattern'?s.pattern.id:undefined)
        const pos=bars.at(t.step)
        t.seek(key==='next'?Math.min(t.total,pos.next):bars.at(pos.start-.001).start,s.mode)
        break
      }
      case 'previousMarker':case 'nextMarker':{
        const cursor=t.step
        const pattern=s.mode==='pattern'?s.pattern.id:undefined
        const markers=project.markers?.filter(m=>m.pattern===pattern).map(m=>m.step).sort((a,b)=>(a-b)*delta)??[]
        const where=markers.find(step=>(step-cursor)*delta>.001)??markers[0]
        if(where!==undefined)t.seek(where,s.mode)
        break
      }
      case 'prevPattern':case 'nextPattern':{
        const i=project.patterns.indexOf(s.pattern)
        s.selectPattern(project.patterns[(i+delta+project.patterns.length)%project.patterns.length]!.id)
        break
      }
      case 'prevChannel':case 'nextChannel':{
        const i=project.channels.indexOf(s.channel)
        s.selectChannel(project.channels[(i+delta+project.channels.length)%project.channels.length]!.id)
        break
      }
      case 'playlist':case 'piano':case 'rack':case 'mixer':win.open(key);break
      case 'prevBus':case 'nextBus':if(project.inserts[n+delta])select(n+delta);break
      case 'bankLeft':case 'bankRight':{
        const next=bank+(key==='bankLeft'?-8:8)
        if(project.inserts[next]){
          select(next)
          report('MIDI bank · Inserts '+next+'–'+Math.min(project.inserts.length-1,next+7))
        }
        break
      }
      case 'select':select(n);break
      case 'mute':case 'solo':mixer.current?.[key](n);break
    }
  }
  function accept(msg:SurfaceMessage){
    if(lights.current?.echo(msg)){
      // A pad release can exactly match the lamp turning off. Always clear
      // its latch, even when dropping the echoed value.
      if(!msg.value)motion.trigger(msg)
      return true
    }
    if(panel){
      const now=performance.now()
      if(now-lastRead.current>45||accepting.current){display(msg);lastRead.current=now}
      if(capture&&accepting.current&&!(msg.kind==='note'&&!msg.value)){
        const next=bind(profile,capture.action,msg,anySource,capture.row)
        if(typeof next==='string')warn(next)
        else save(next)
      }
      return true
    }
    if(!active||mapping.learning)return false
    const override=msg.kind==='cc'?project.links?.find(b=>b.channel===msg.channel&&b.cc===msg.number):undefined
    const binding=override?undefined:profile.links.find(b=>sameAddress(b,msg))
    if(!binding&&!(override&&profile.pickup))return false
    if(!enabled)return true
    const action=binding&&byAction.get(binding.action)
    if(action&&!action.analog){
      if(motion.trigger(msg))press(action)
      return true
    }
    const target=override??(action&&surfaceTarget(action,state))
    if(!target)return true
    const now=performance.now()
    const {value,group,pickup}=motion.move(project,target,binding?.behavior??'pickup',msg,now)
    if(value!==undefined)mapping.hardware(target,value,group)
    else if(now-notice.current>180){
      notice.current=now
      report(addressText(msg)+' · Move '+(msg.value<pickup!?'up':'down')+' to '+pickup+' to pick up '+(action?.title??'project control'))
    }
    return true
  }
  useLayoutEffect(()=>{
    remote.current={accept,reset:motion.reset,echo:m=>!!lights.current?.echo(m),pad(channel,key){
      const map=active&&profile.pads
      if(!map)return key
      const i=padIndex(map,channel,key)
      return i<0?-1:36+i
    }}
    return ()=>{remote.current=undefined}
  })
  return {clock,mixer,performance:live,active,enable,profile,layouts,save,slot,choose,anySource,setAny,capture,listen,monitor,issue,devices,
    port,showPort,output,pending,scan,connect,disconnect,state}
}
