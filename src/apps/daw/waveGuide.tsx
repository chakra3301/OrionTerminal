import { useEffect, useMemo, useRef, useState } from 'react'
import { FolderOpen, Play, X } from 'lucide-react'
import { decodeWave, loadWave } from './waveAudio'
import { runAudioJob } from './wavePitch'
import { alignGuide, blendGuide } from './waveAlign'
import type { Marker, Tune } from './waveWarp'
import type { Wave } from './waveData'
import type { Channel } from './model'

type Reference={name:string;wave:Wave;channel?:string}
type Source={channels?:Channel[];channel:string;wave:Wave;maxLength:number;tune:Tune;apply:(markers:Marker[],more?:boolean)=>void;
  fail:(msg:string)=>void;stop:()=>void;play:(wave:Wave)=>void;hearing:boolean}
export type Guide={wave:Wave;mix:boolean}

export function useGuide({channels,channel,wave,maxLength,tune,apply,fail,stop,play,hearing}:Source) {
  const candidates=useMemo(()=>channels?.filter(c=>c.sample&&c.id!==channel&&!c.drum)??[],[channels,channel])
  const [ref,set]=useState<Reference>()
  const [mix,blend]=useState(false)
  const [open,show]=useState(false)
  const [status,report]=useState('')
  const [windowMs,windowSize]=useState(350)
  const [strength,amount]=useState(100)
  const task=useRef<AbortController|null>(null)
  const file=useRef<HTMLInputElement>(null)
  const last=useRef<{markers:Marker[];full:Marker[]}|null>(null)
  const dragging=useRef(false)
  function cancel(){
    task.current?.abort()
    task.current=null
    report('')
  }
  useEffect(()=>()=>task.current?.abort(),[])
  useEffect(()=>{cancel()},[tune])
  function clear(){
    cancel()
    stop()
    fail('')
    set(undefined)
    last.current=null
  }
  async function attach(input:File|Channel) {
    clear()
    const controller=task.current=new AbortController()
    report('Decoding…')
    try {
      if(input instanceof File&&input.size>96*1024*1024)throw Error('Choose a guide smaller than 96 MiB.')
      const guide=input instanceof File?await decodeWave(await input.arrayBuffer(),wave.rate):await loadWave(input)
      if(controller.signal.aborted)return
      if(guide.left.length>maxLength)throw Error('Align a shorter passage to stay within the sample limit.')
      set({name:input.name,wave:guide,channel:input instanceof File?undefined:input.id})
    }catch(e){if(!controller.signal.aborted)fail(e instanceof Error?e.message:String(e))}
    finally{if(task.current===controller)cancel()}
  }
  async function align() {
    if(!ref)return
    cancel()
    stop()
    fail('')
    report('Matching…')
    const controller=task.current=new AbortController()
    try {
      const full=await runAudioJob(alignGuide(wave,ref.wave,windowMs),controller.signal,
        p=>report('Matching '+Math.round(p*100)+'%'))
      if(controller.signal.aborted)return
      const markers=blendGuide(full,strength)
      last.current={full,markers}
      apply(markers)
    }catch(e){if(!controller.signal.aborted)fail(e instanceof Error?e.message:String(e))}
    finally{if(task.current===controller)cancel()}
  }
  const linked=last.current?.markers===tune.markers
  const active=open?ref:undefined
  const controls=open&&<div className="dw-wav-tools dw-tune-guide">
    <b>Guide</b>
    <select aria-label="Guide channel" title={ref?.name} value={ref?.channel??''} onChange={e=>{
      const candidate=candidates.find(c=>c.id===e.target.value)
      if(candidate)void attach(candidate)
    }}>
      <option value="" disabled>{ref&&!ref.channel?ref.name:candidates.length?'Select channel':'Open a file'}</option>
      {candidates.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}
    </select>
    <button title="Choose a guide recording" onClick={()=>file.current?.click()}><FolderOpen size={13}/> File</button>
    <input hidden type="file" accept="audio/*,.wav,.aif,.aiff,.flac,.mp3,.m4a,.ogg" ref={file} onChange={e=>{
      const input=e.target.files?.[0]
      if(input)void attach(input)
      e.target.value=''
    }}/>
    {status?<><span role="status">{status}</span><button onClick={cancel}>Cancel</button></>:ref?<><span>{(ref.wave.left.length/ref.wave.rate).toFixed(2)} s</span>
      <button aria-pressed={hearing} onClick={()=>play(ref.wave)}><Play size={11} fill="currentColor"/> Guide</button>
      <button aria-pressed={mix} title="Include the guide in preview only" onClick={()=>{stop();blend(!mix)}}>Mix preview</button>
      <label>Range <select aria-label="Alignment search range" value={windowMs} onChange={e=>{windowSize(+e.target.value);last.current=null}}>
        {[80,180,350,700,1200].map(n=><option key={n} value={n}>{n} ms</option>)}
      </select></label>
      <label>Strength <input type="range" aria-label="Alignment strength" min={0} max={100} value={strength}
        onPointerDown={()=>{dragging.current=false}} onPointerUp={()=>{dragging.current=false}} onBlur={()=>{dragging.current=false}}
        onChange={e=>{
          const value=+e.target.value
          amount(value)
          if(linked&&last.current) {
            const markers=blendGuide(last.current.full,value)
            last.current.markers=markers
            apply(markers,dragging.current)
            if(e.target.matches(':active'))dragging.current=true
          }
        }}/><output>{strength}%</output></label>
      <button title="Replace warp markers to match timing and duration of the guide" onClick={align}>Align to guide</button>
      <button title="Remove guide" onClick={clear}><X size={12}/></button>
    </>:<span>Choose a second take of the same phrase to match its timing.</span>}
  </div>
  return {open,controls,guide:active&&{wave:active.wave,mix},toggle(){cancel();stop();show(!open)}}
}
