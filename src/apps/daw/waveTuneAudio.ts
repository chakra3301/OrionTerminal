import { useCallback, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { clamp } from './model'
import { type Span, type Wave } from './waveData'
import { runAudioJob } from './wavePitch'
import { renderTune } from './waveStretch'
import { outputLength, warpAt, type Tune } from './waveWarp'
import type { Guide } from './waveGuide'

type Play='original'|'preview'|'guide'
export function useTuneAudio(wave:Wave,tune:Tune,attacks:number[],cursor:RefObject<HTMLDivElement|null>,
  view:Span,fail:(text:string)=>void) {
  const ctx=useRef<AudioContext|null>(null)
  const cached=useRef<{tune:Tune;audio:Wave}|null>(null)
  const source=useRef<AudioBufferSourceNode|null>(null)
  const level=useRef<GainNode|null>(null)
  const task=useRef<AbortController|null>(null)
  const animation=useRef(0)
  const latest=useRef(view)
  const [loop,setLoop]=useState(false)
  const [playing,setPlaying]=useState<Play>()
  const [busy,setBusy]=useState('')
  useLayoutEffect(()=>{latest.current=view},[view])
  const stop=useCallback(()=>{
    task.current?.abort()
    task.current=null
    cancelAnimationFrame(animation.current)
    if(source.current) {
      source.current.onended=null
      source.current.stop()
      source.current.disconnect()
      source.current=null
      level.current?.disconnect()
      level.current=null
    }
    if(ctx.current?.state==='running')void ctx.current.suspend().catch(()=>{})
    if(cursor.current)cursor.current.hidden=true
    setBusy('')
    setPlaying(undefined)
  },[cursor])
  useLayoutEffect(()=>()=>{stop();void ctx.current?.close().catch(()=>{});ctx.current=null},[stop])

  async function process(callback:(audio:Wave)=>void|Promise<void>,mode?:Play) {
    stop()
    fail('')
    const controller=new AbortController()
    task.current=controller
    const {signal}=controller
    try {
      if(mode) {
        setPlaying(mode)
        const context=ctx.current??=new AudioContext()
        await context.resume()
      }
      if(signal.aborted)return
      let audio=wave
      if(mode!=='original'&&mode!=='guide') {
        if(cached.current?.tune===tune)audio=cached.current.audio
        else {
          cached.current=null
          setBusy('Rendering…')
          audio=await runAudioJob(renderTune(wave,tune,attacks),signal,
            n=>setBusy('Rendering '+Math.round(100*n)+'%'))
          if(signal.aborted)return
          cached.current={tune,audio}
        }
      }
      if(!signal.aborted) {
        setBusy('')
        await callback(audio)
      }
    } catch(e) {
      if(!signal.aborted) {
        stop()
        fail(e instanceof Error?e.message:String(e))
      }
    }
  }

  function play(mode:Play,bounds?:Span,guide?:Guide) {
    if(playing===mode)return stop()
    void process(audio=>{
      const context=ctx.current!
      if(mode==='guide'&&guide)audio=guide.wave
      const count=audio.left.length
      const map=(x:number)=>mode==='original'?Math.round(warpAt(tune.markers,x,true)):Math.round(x)
      const a=bounds?clamp(map(bounds[0]),0,count-1):0
      const b=bounds?clamp(map(bounds[1]),a+1,count):count
      const buffer=context.createBuffer(2,b-a,audio.rate)
      buffer.copyToChannel(audio.left.subarray(a,b),0)
      buffer.copyToChannel(audio.right.subarray(a,b),1)
      if(mode==='preview'&&guide?.mix) {
        // Add the independent reference only to the monitor buffer. Applying
        // or sending the edit uses the unmodified render in the cache.
        const length=Math.min(b,guide.wave.left.length)-a
        const left=buffer.getChannelData(0),right=buffer.getChannelData(1)
        for(let i=0;i<length;i++) {
          left[i]=.5*(left[i]!+guide.wave.left[a+i]!)
          right[i]=.5*(right[i]!+guide.wave.right[a+i]!)
        }
      }
      const voice=context.createBufferSource()
      source.current=voice
      voice.loop=loop
      voice.buffer=buffer
      const gain=level.current=context.createGain()
      gain.gain.value=.8
      voice.connect(gain).connect(context.destination)
      voice.onended=stop
      const start=context.currentTime
      voice.start(start)
      const total=outputLength(tune.markers)
      function tick() {
        if(!cursor.current||source.current!==voice)return
        const frame=a+Math.floor((context.currentTime-start)*wave.rate)%(b-a)
        const position=(mode==='original'?warpAt(tune.markers,frame):frame)/total
        const [first,last]=latest.current
        cursor.current.hidden=position<first||position>=last
        cursor.current.style.left=(position-first)/(last-first)*100+'%'
        animation.current=requestAnimationFrame(tick)
      }
      tick()
    },mode)
  }

  return {play,playing,process,stop,busy,loop,toggleLoop(){
    if(source.current)source.current.loop=!loop
    setLoop(!loop)
  }}
}
