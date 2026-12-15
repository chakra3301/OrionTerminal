import { useCallback, useEffect, useRef, useState } from 'react'
import { Play, Square, Repeat, Link2, Volume2, Piano } from 'lucide-react'
import { Wave } from './controls'
import { StretchCache } from './audioStretch'
import { errorText } from './session'
import { clamp } from './model'
import type { DawAudio } from './audio'
import type { FilePreview } from './filePreview'
import type { LibraryAction } from './LibraryTree'

type Props={preview:FilePreview;name:string;player:DawAudio;bpm:number;activate:(i:number,a:LibraryAction)=>void}
type Playback=Awaited<ReturnType<DawAudio['listen']>>
export function PreviewPlayer({preview,name,player,bpm,activate}:Props) {
  const [speed,speedTo]=useState(1)
  const [repeat,loop]=useState(false)
  const [sync,link]=useState(false)
  const [playing,status]=useState(false)
  const [error,report]=useState('')
  const [level,set]=useState(()=>{
    try{return clamp(Number(localStorage.getItem('orion.daw.audition')??.58)||0,0,1)}catch{return .58}
  })
  const [cache]=useState(()=>new StretchCache(new OfflineAudioContext(1,1,44100)))
  const gain=useRef(level)
  const progress=useRef<HTMLDivElement>(null)
  const live=useRef<Playback>(undefined)
  const job=useRef<AbortController|undefined>(undefined)
  const pos=useRef(0)
  const auto=useRef<FilePreview|undefined>(undefined)
  const timeout=useRef<number|undefined>(undefined)
  const restart=useRef(false)
  const ratio=sync&&preview.bpm?preview.bpm/bpm:1
  const stop=useCallback(()=>{
    job.current?.abort()
    live.current=undefined
    if(timeout.current)cancelAnimationFrame(timeout.current)
  },[])
  const start=useCallback(async(at:number,short=false)=>{
    stop()
    const cancel=new AbortController()
    job.current=cancel
    status(true)
    report('')
    try {
      let buffer=preview.audio
      if(ratio!==1) {
        await cache.prepare('audition',buffer,0,buffer.length,ratio)
        if(cancel.signal.aborted)return
        buffer=cache.current('audition')??buffer
      }
      const next=await player.listen(buffer,at,gain.current,speed,repeat,short,cancel.signal)
      if(cancel.signal.aborted)return
      live.current=next
      const paint=()=>{
        const position=next?.position()
        if(position===undefined)status(false)
        pos.current=position??0
        if(progress.current)progress.current.style.left=(100*pos.current)+'%'
        if(position!==undefined)timeout.current=requestAnimationFrame(paint)
      }
      paint()
    }catch(e){if(!cancel.signal.aborted){status(false);report(errorText(e))}}
  },[preview,ratio,speed,repeat,stop,cache,player])
  useEffect(()=>{
    const fresh=auto.current!==preview
    if(fresh||restart.current)void start(fresh?0:pos.current,fresh&&!preview.full)
    auto.current=preview
    restart.current=false
    const done=()=>{stop();status(false)}
    preview.signal.addEventListener('abort',done,{once:true})
    return ()=>{
      preview.signal.removeEventListener('abort',done)
      restart.current=restart.current||!!job.current&&!job.current.signal.aborted&&(!live.current||live.current.position()!==undefined)
      stop()
    }
  },[preview,start,stop])
  useEffect(()=>()=>cache.prune(new Set()),[cache])
  return <section className="dw-file-player" aria-label="Preview player">
    <button title="Play from here" className="dw-preview-wave" onClick={e=>{
      const r=e.currentTarget.getBoundingClientRect()
      void start(e.detail?clamp((e.clientX-r.left)/r.width,0,1):0)
    }}>
      <Wave peaks={preview.peaks}/><div ref={progress}/>
    </button>
    <div title={name} className="dw-preview-name"><span>{preview.tone?'Test tone · ':''}{name}</span><small>{(preview.audio.duration*ratio/speed).toFixed(2)}s</small></div>
    <div className="dw-preview-buttons">
      <button title="Play full preview" onClick={()=>void start(0)} aria-pressed={playing}><Play size={12} fill="currentColor"/></button>
      <button title="Stop preview" onClick={()=>{stop();pos.current=0;status(false);if(progress.current)progress.current.style.left='0'}}><Square size={10} fill="currentColor"/></button>
      <button title="Loop preview" aria-pressed={repeat} onClick={()=>{restart.current=true;loop(!repeat)}}><Repeat size={13}/></button>
      {preview.bpm&&<button title={'Sync '+preview.bpm+' BPM to project tempo'} aria-pressed={sync} onClick={()=>link(!sync)}><Link2 size={14}/></button>}
      {/\.(?:mid|midi|fsc)$/i.test(name)&&<button title="Preview score with selected channel" onClick={()=>activate(preview.index,'target')}><Piano size={12}/></button>}
      <select title="Preview speed" aria-label="Preview speed" value={speed} onChange={e=>speedTo(+e.target.value)}>
        {[.5,.75,1,1.25,1.5,2].map(n=><option key={n} value={n}>{n}×</option>)}
      </select>
    </div>
    <label><Volume2 size={13}/><input type="range" min={0} max={1} step={.01} value={level} aria-label="Preview volume"
      onChange={e=>{
        gain.current=+e.target.value
        set(gain.current)
        live.current?.gain(gain.current)
        try{localStorage.setItem('orion.daw.audition',e.target.value)}catch{/* session only */}
      }}/></label>
    {error&&<small role="alert">{error}</small>}
  </section>
}
