import { useCallback, useEffect, useRef, useState } from 'react'
import { clockFollower, clockMonitor, clockSender, stop } from './midiClock'
import { clockIn, listClockSources } from './midiClockInput'
import { listMidiDevices, openMidiDevice, type Device } from './midiOutDevices'
import { errorText, type Transport } from './session'
import type { Mode } from './model'

type Options={t:Transport;mode:Mode;focused:boolean;enabled:boolean;busy:boolean;report:(s:string)=>void}
type Direction='out'|'in'

export function useMidiClock(options:Options){
  const latest=useRef(options)
  latest.current=options
  const [direction,select]=useState<Direction>('out')
  const [devices,list]=useState<Device[]>([])
  const [port,choose]=useState('')
  const [connection,setConnection]=useState('')
  const [issue,warn]=useState('')
  const [pending,wait]=useState(false)
  const [status,display]=useState('')
  const [monitor]=useState(clockMonitor)
  const [bpm,measure]=useState<number>()
  const [offset,delay]=useState(0)
  const shift=useRef(0)
  function setOffset(value:number) {
    if(Number.isFinite(value))delay(shift.current=Math.max(-200,Math.min(200,Math.round(value))))
  }
  const release=useRef<(()=>void)|undefined>(undefined)
  const generation=useRef(0)
  const disconnect=useCallback(()=>{
    generation.current++
    const close=release.current
    release.current=undefined
    try{close?.()}catch{/* closed by the hardware */}
    setConnection('')
    measure(undefined)
    display('')
    wait(false)
  },[])
  function change(d:Direction){
    disconnect()
    warn('')
    monitor.clear()
    choose('')
    list([])
    select(d)
  }
  useEffect(()=>{
    function hidden(){if(document.hidden)disconnect()}
    window.addEventListener('blur',disconnect)
    window.addEventListener('pagehide',disconnect)
    document.addEventListener('visibilitychange',hidden)
    return ()=>{
      window.removeEventListener('blur',disconnect)
      window.removeEventListener('pagehide',disconnect)
      document.removeEventListener('visibilitychange',hidden)
      generation.current++
      try{release.current?.()}catch{/* port already lost */}
      release.current=undefined
    }
  },[disconnect])
  useEffect(()=>{
    if(!options.focused||options.busy&&direction==='in')disconnect()
  },[options.focused,options.busy,direction,disconnect])

  async function scan(){
    change(direction)
    const id=generation.current
    wait(true)
    try{
      const found=await (direction==='in'?listClockSources():listMidiDevices())
      if(id!==generation.current)return
      list(found)
      if(!found.length)warn('No connected MIDI '+(direction==='in'?'inputs':'outputs')+'.')
    }catch(e){if(id===generation.current)warn(errorText(e))}
    finally{if(id===generation.current)wait(false)}
  }

  async function connect(){
    const device=devices.find(d=>d.id===port)
    if(!device||pending||connection||options.busy||!options.focused||document.hidden)return
    disconnect()
    const id=generation.current
    wait(true)
    warn('')
    monitor.clear()
    const current=()=>id===generation.current&&!document.hidden&&latest.current.focused
    const failed=(e:unknown)=>{
      if(id!==generation.current)return
      disconnect()
      warn(errorText(e))
      latest.current.report(errorText(e))
    }
    try{
      if(direction==='out'){
        const sink=await openMidiDevice(device.id,failed,true)
        if(!current()){sink.close();return}
        const sender=clockSender({
          ...sink,send(events){
            sink.send(events)
            for(const e of events)monitor.observe(e.bytes[0]!<<16|(e.bytes[1]??0)<<8|(e.bytes[2]??0),e.at)
          },
          panic(){monitor.observe(stop<<16,performance.now());sink.panic()},
        })
        function refresh(){
          if(!current())return
          try{
            const frame=latest.current.t.audio.clockFrame()
            sender.pump(frame)
            display(frame?'Sending 24 PPQN':'Waiting for playback')
          }catch(e){failed(e)}
        }
        const timer=window.setInterval(refresh,18)
        release.current=()=>{window.clearInterval(timer);sender.close()}
        refresh()
      }else{
        const {audio}=options.t
        await audio.primeOutput()
        if(!current())return
        const follower=clockFollower({
          start(position,bpm){
            const {t,mode,enabled,busy}=latest.current
            if(!current()||!enabled||busy||t.pendingInput)return
            const range=t.range??{start:0,end:t.total}
            const step=position>=range.start&&position<range.end?position:range.start
            audio.followTempo(bpm)
            void t.play(step,mode)
            return step
          },
          tempo:value=>audio.followTempo(value),playing:()=>audio.playing(),frame:()=>audio.clockFrame(),
          pause:()=>{latest.current.t.stop(true);audio.followTempo()},
        },()=>shift.current)
        const close=await clockIn(device.id,(word,at)=>{
          if(!current()||latest.current.busy)return
          monitor.observe(word,at)
          try{follower.receive(word,at)}catch(e){failed(e)}
        },failed)
        if(!current()){close();return}
        const timer=window.setInterval(()=>{
          if(!current())return
          if(!follower.check(performance.now()))latest.current.report('MIDI clock lost · playback paused')
          if(!follower.running)audio.followTempo()
          measure(follower.running&&follower.bpm?Math.round(follower.bpm*10)/10:undefined)
          display((follower.running?'Following':'Waiting for Start')+(follower.bpm?' · '+follower.bpm.toFixed(1)+' BPM':''))
        },165)
        release.current=()=>{
          window.clearInterval(timer)
          close()
          if(!latest.current.busy)follower.halt()
          audio.followTempo()
        }
      }
      if(current())setConnection(device.name)
    }catch(e){failed(e)}
    finally{if(id===generation.current)wait(false)}
  }
  return {monitor,bpm,offset,setOffset,direction,change,devices,port,choose,scan,connect,disconnect,connection,status,issue,pending}
}
