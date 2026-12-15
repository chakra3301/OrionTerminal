import type { CapturePlan } from './takePlan'
import { useEffect, useRef, useState } from 'react'
import type { Transport } from './session'
import { connectMidi, midiReceiver, type RemoteInput, type WheelInput } from './midiInput'
import { readout, startCapture, type Take, type CaptureSettings } from './capture'
import { errorText } from './session'
import { monitorSelector } from './unitLive'

export function useInput(t:Transport,focused:boolean,report:(s:string)=>void,onRecording:(file:File,step:number,plan:CapturePlan)=>void, control?:(channel:number,cc:number,value:number)=>void,live=false,wheel?:WheelInput,remote?:{current:RemoteInput|undefined}) {
  const [midi,setMidi]=useState(false)
  const [recording,setRecording]=useState(false)
  const [waiting,setWaiting]=useState(false)
  const unit=()=>!!document.querySelector(monitorSelector)
  const active=useRef({t,focused,report,onRecording,control,live,unit,wheel,remote})
  active.current={t,focused,report,onRecording,control,live,unit,wheel,remote}
  const [receiver]=useState(()=>midiReceiver(()=>active.current))
  const stopMidi=useRef<(()=>void)|null>(null)
  const opening=useRef(false)
  const preparing=useRef(false)
  const launching=useRef(false)
  function cancelPreparation(){
    if(!preparing.current)return
    generation.current++
    active.current.t.trigger.cancel()
    if(launching.current)active.current.t.stop()
  }
  const recorder=useRef<{take:Take;step:number;plan:CapturePlan;timer?:number}|null>(null)
  const [display]=useState(readout)
  const [lastTake,keepTake]=useState<File>()
  const [lastRoutes,keepRoutes]=useState<CapturePlan['routes']>()
  const busy=useRef(false)
  const generation=useRef(0)
  const mounted=useRef(true)
  const disconnect=()=>{
    stopMidi.current?.()
    stopMidi.current=null
    receiver.release()
  }
  async function toggleMidi() {
    if(opening.current)return false
    if(stopMidi.current) {disconnect();setMidi(false);return false}
    opening.current=true
    try {
      const disconnect=await connectMidi(receiver,count=>{
        if(mounted.current)report(count?'MIDI input enabled on '+count+(count===1?' port':' ports'):'MIDI input ready · connect a device')
      })
      if(!mounted.current){disconnect();return false}
      stopMidi.current=disconnect
      setMidi(true)
      return true
    } catch(e) {report(errorText(e));return false}
    finally {opening.current=false}
  }

  function finish(reason?:string) {
    const r=recorder.current
    if(!r)return
    recorder.current=null
    window.clearTimeout(r.timer)
    setRecording(false)
    busy.current=true
    setWaiting(true)
    void r.take.finish().then(file=>{
      if(!mounted.current||!file)return
      keepTake(file)
      keepRoutes(r.plan.routes)
      active.current.onRecording(file,r.step,r.plan)
      if(reason)report(reason+' Kept the captured audio.')
    }).catch(e=>{if(mounted.current)report(errorText(e))}).finally(()=>{
      busy.current=false
      if(mounted.current)setWaiting(false)
    })
  }

  async function record(settings?:CaptureSettings) {
    if(recorder.current){finish();t.stop();return}
    if(!settings||busy.current)return
    t.trigger.cancel()
    if(settings.waitForInput)void t.audio.primeOutput().catch(e=>report(errorText(e)))
    const current=++generation.current
    preparing.current=true
    busy.current=true
    setWaiting(true)
    let take:Take|undefined
    try {
      take=await startCapture(settings,display,reason=>{
        if(current!==generation.current||!mounted.current)return
        if(recorder.current){finish(reason);active.current.t.stop()}
        else {cancelPreparation();report(reason)}
      })
      if(!mounted.current||!active.current.focused||generation.current!==current){await take.finish(true);return}
      const transport=active.current.t
      const {plan}=settings
      const start=plan.region?.start??transport.step
      const launch=()=>{
        launching.current=true
        return active.current.t.play(start,'song',settings.beats,plan.region?
          {range:plan.region,loop:plan.mode==='passes'}:undefined)
      }
      if(settings.waitForInput){
        if(transport.audio.playing())transport.stop(true)
        transport.seek(start,'song')
      }
      const ready=await (settings.waitForInput?transport.trigger.arm('audio',launch):launch())
      if(!ready||!mounted.current||!active.current.focused||current!==generation.current) {
        await take.finish(true)
        if(ready)transport.stop()
        return
      }
      const {step,delay}=transport.audio.recordingPosition()
      await take.mark(delay)
      if(!mounted.current||!active.current.focused||current!==generation.current){
        await take.finish(true)
        transport.stop()
        return
      }
      const maxSeconds=(plan.seconds??0)*(plan.limit??1)
      const limitMs=Math.ceil(maxSeconds*1000+delay+Math.max(0,settings.offset)+120)
      const timer=maxSeconds&&limitMs<2147483647?window.setTimeout(()=>{
        if(recorder.current?.take!==take)return
        finish(plan.mode==='passes'?'Reached the project take limit.':undefined)
        active.current.t.stop()
      },limitMs):undefined
      recorder.current={take,step:plan.region?.start??step,plan,timer}
      setRecording(true)
    } catch(e) {
      if(launching.current)active.current.t.stop()
      await take?.finish(true).catch(()=>{})
      if(mounted.current&&generation.current===current)report('Could not start audio recording. '+errorText(e))
    } finally {
      launching.current=false
      preparing.current=false
      busy.current=false
      if(mounted.current)setWaiting(false)
    }
  }
  useEffect(()=>{
    mounted.current=true
    const hide=()=>{
      active.current.t.trigger.cancel()
      generation.current++
      if(recorder.current)finish()
    }
    const release=()=>receiver.release()
    window.addEventListener('blur',release)
    window.addEventListener('pagehide',hide)
    return ()=>{
      mounted.current=false
      active.current.t.trigger.cancel()
      generation.current++
      disconnect()
      window.removeEventListener('blur',release)
      window.removeEventListener('pagehide',hide)
      window.clearTimeout(recorder.current?.timer)
      void recorder.current?.take.finish(true).catch(()=>{})
      recorder.current=null
    }
  },[])
  useEffect(()=>{
    if(!focused) {
      active.current.t.trigger.cancel()
      generation.current++
      receiver.release()
      active.current.t.allUp()
      if(recorder.current){finish();active.current.t.stop()}
    }
  },[focused,receiver])
  return {midi,toggleMidi,releaseMidi:receiver.release,recording,record,finish,cancelPreparation,preparing:preparing.current,waiting,display,lastTake,lastRoutes}
}
