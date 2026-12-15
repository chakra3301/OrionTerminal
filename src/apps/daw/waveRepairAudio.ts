import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import type { Wave } from './waveData'
import { cleanAudio, type Cleaned, type Cleanup, type Noise } from './waveRepairDsp'
import { runAudioJob } from './wavePitch'

type Audition={audio:Wave;settings:Cleanup;source:Wave;noise:Noise;result:Cleaned}
type Active={source:AudioBufferSourceNode;gain:GainNode;start:number;duration:number}

export function useRepairMonitor(source:Wave,noise:Noise,settings:Cleanup,cursor:RefObject<HTMLElement|null>,fail:(text:string)=>void) {
  const [preview,set]=useState<Audition>()
  const fresh=preview?.source===source&&preview.settings===settings&&preview.noise===noise
  useEffect(()=>{
    const task=new AbortController()
    const render=window.setTimeout(()=>{
      void runAudioJob(cleanAudio(source,noise,settings),task.signal,()=>{}).then(result=>{
        if(!task.signal.aborted)set({source,noise,settings,result,audio:result.audio})
      }).catch(e=>{if(!task.signal.aborted)fail(e instanceof Error?e.message:String(e))})
    },85)
    return ()=>{task.abort();clearTimeout(render)}
  },[source,settings,noise,fail])
  const monitor=useWaveMonitor(source,preview?.audio,cursor,fail,'top')
  return {...monitor,result:fresh?preview.result:undefined}
}

export function useWaveMonitor(source:Wave,processed:Wave|undefined,cursor:RefObject<HTMLElement|null>,
  fail:(text:string)=>void,axis:'top'|'left'='left') {
  const [original,bypass]=useState(false)
  const [playing,started]=useState(false)
  const [loop,repeat]=useState(true)
  const active=useRef<Active|null>(null)
  const ctx=useRef<AudioContext|null>(null)
  const sequence=useRef(0)
  const tick=useRef(0)
  const stop=useCallback(()=>{
    sequence.current++
    cancelAnimationFrame(tick.current)
    const old=active.current
    if(old) {
      old.source.onended=null
      old.source.stop()
      old.source.disconnect()
      old.gain.disconnect()
    }
    active.current=null
    if(cursor.current)cursor.current.hidden=true
    if(ctx.current?.state==='running')void ctx.current.suspend().catch(()=>{})
    started(false)
  },[cursor])
  useLayoutEffect(()=>()=>{stop();void ctx.current?.close().catch(()=>{});ctx.current=null},[stop])
  const audio=original?source:processed
  // A/B and parameter changes crossfade at the same playback position.
  useEffect(()=>{
    if(!playing||!audio||!ctx.current)return
    try {
      const context=ctx.current,old=active.current
      const now=context.currentTime
      const duration=audio.left.length/audio.rate
      const at=old?(now-old.start)%duration:0
      const buffer=context.createBuffer(2,audio.left.length,audio.rate)
      buffer.copyToChannel(audio.left,0)
      buffer.copyToChannel(audio.right,1)
      const voice=context.createBufferSource()
      voice.buffer=buffer
      voice.loop=loop
      const gain=context.createGain()
      voice.connect(gain).connect(context.destination)
      gain.gain.setValueAtTime(0,now)
      gain.gain.linearRampToValueAtTime(.8,now+.006)
      if(old) {
        old.source.onended=()=>{old.source.disconnect();old.gain.disconnect()}
        old.gain.gain.cancelScheduledValues(now)
        old.gain.gain.setValueAtTime(old.gain.gain.value,now)
        old.gain.gain.linearRampToValueAtTime(0,now+.006)
        old.source.stop(now+.007)
      }
      active.current={source:voice,gain,start:now-at,duration}
      voice.onended=stop
      voice.start(now,at)
      const draw=()=>{
        const state=active.current
        if(!state||!cursor.current)return
        const progress=((context.currentTime-state.start)%state.duration)/state.duration
        cursor.current.style[axis]=100*progress+'%'
        cursor.current.hidden=false
        tick.current=requestAnimationFrame(draw)
      }
      cancelAnimationFrame(tick.current)
      draw()
    } catch(e){stop();fail(e instanceof Error?e.message:String(e))}
  },[audio,loop,playing,stop,cursor,fail,axis])
  async function play() {
    if(playing)return stop()
    const id=++sequence.current
    try {
      const context=ctx.current??=new AudioContext()
      await context.resume()
      if(id===sequence.current)started(true)
    }catch(e){if(id===sequence.current)fail(e instanceof Error?e.message:String(e))}
  }
  return {play,stop,playing,original,bypass,loop,repeat}
}
