import { useCallback, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { AudioLines, Play, Redo2, Repeat, RotateCcw, Square, Undo2, X } from 'lucide-react'
import { type Region, type Wave, regionOf } from './waveData'
import { runAudioJob } from './wavePitch'
import { bands, cleanAudio, defaults, noiseProfile, patchAudio, type Cleanup, type Noise } from './waveRepairDsp'
import { useRepairMonitor } from './waveRepairAudio'
import { RepairDisplay } from './waveRepairDisplay'
import './waveRepair.css'

type Props={region:Region;name:string;profile?:Noise;remember:(p?:Noise)=>void;close:(region?:Region)=>void}
type Field='amount'|'smoothing'|'ceiling'|'sensitivity'|'threshold'
const excerpt=(wave:Wave,a:number,b:number):Wave=>({rate:wave.rate,left:wave.left.subarray(a,b),right:wave.right.subarray(a,b)})
const time=(frames:number,rate:number)=>(frames/rate).toFixed(2)+' s'
const details=(error:unknown)=>error instanceof Error?error.message:String(error)
const templates={
  'Room tone':{},
  'Tape hiss':{amount:20,threshold:4,smoothing:70},
  'Vinyl clicks':{suppress:false,clicks:true,sensitivity:60},
  'Clipped peaks':{suppress:false,peaks:true},
  'Vocal repair':{clicks:true,amount:12,smoothing:68,eq:[-24,-10,-1,0,0,0,1,1,0,-1,-2,-3]},
  'Low cut':{suppress:false,eq:[-24,-18,-4,0,0,0,0,0,0,0,0,0]},
  'EQ only':{suppress:false},
}

export function WaveRepair({region,name,profile,remember,close}:Props) {
  const {wave}=region
  const [a,b]=regionOf(region)
  const {rate}=wave
  const [s,update]=useState(defaults)
  const [past,undo]=useState<Cleanup[]>([]),[future,redo]=useState<Cleanup[]>([])
  const [offset,move]=useState(0)
  const [progress,report]=useState<number>()
  const [error,fail]=useState('')
  const processing=progress!==undefined
  const task=useRef<AbortController|null>(null)
  const ref=useRef<HTMLElement>(null)
  const cursor=useRef<HTMLElement>(null)
  const count=Math.min(rate*8,b-a)
  const start=a+Math.min(offset,b-a-count)
  const source=useMemo(()=>excerpt(wave,start,start+count),[wave,start,count])
  const reference=useMemo(()=>profile??noiseProfile(wave,[a,b],true),[profile,wave,a,b])
  const monitor=useRepairMonitor(source,reference,s,cursor,fail)
  const {result}=monitor
  const change=useCallback((patch:Partial<Cleanup>,continuation=false)=>{
    if(!continuation){undo(prev=>[s,...prev].slice(0,64));redo([])}
    update({...s,...patch})
    fail('')
  },[s])
  useLayoutEffect(()=>{
    ref.current?.focus({preventScroll:true})
    return ()=>task.current?.abort()
  },[])
  function history(forward:boolean){
    const list=forward?future:past
    if(!list.length)return
    if(forward){undo([s,...past]);redo(future.slice(1))}
    else {redo([s,...future]);undo(past.slice(1))}
    update(list[0]!)
  }
  function acquire() {
    if(a===0&&b===wave.left.length){
      fail('Select a short stretch of background noise in the audio editor first.')
      return
    }
    try {
      const captured=noiseProfile(wave,[a,b])
      remember(captured)
      change({suppress:true})
      move(a)
    } catch(e) {fail(details(e))}
  }
  function cancel() {
    if(!task.current)return close()
    task.current.abort()
    task.current=null
    report(undefined)
  }
  async function apply(){
    if(task.current)return
    monitor.stop()
    fail('')
    report(0)
    const request=task.current=new AbortController()
    try {
      const rendered=count===b-a&&result?result:
        await runAudioJob(cleanAudio(excerpt(wave,a,b),reference,s),request.signal,report)
      if(!request.signal.aborted)close(patchAudio(region,rendered.audio))
    } catch(e) {if(!request.signal.aborted){fail(details(e));report(undefined)}}
    finally {if(task.current===request)task.current=null}
  }
  function handle(e:KeyboardEvent<HTMLElement>) {
    e.stopPropagation()
    const key=e.key.toLowerCase(),mod=e.ctrlKey||e.metaKey
    if(key==='escape')cancel()
    else if(key==='tab'){
      const buttons=e.currentTarget.querySelectorAll<HTMLElement>('button:enabled,input:enabled,select:enabled')
      if(e.shiftKey&&(e.target===buttons[0]||e.target===ref.current))buttons[buttons.length-1]?.focus()
      else if(!e.shiftKey&&e.target===buttons[buttons.length-1])buttons[0]?.focus()
      else return
    }
    else if(processing)return
    else if(mod&&key==='z')history(e.shiftKey)
    else if(mod&&key==='y')history(true)
    else if(e.altKey&&e.code==='KeyU')acquire()
    else if(key==='enter'&&!(e.target instanceof HTMLButtonElement))void apply()
    else if(key===' '&&!(e.target instanceof HTMLSelectElement)){if(!e.repeat)void monitor.play()}
    else return
    e.preventDefault()
  }
  const flag=(name:string,field:'suppress'|'clicks'|'peaks'|'noiseOnly')=>
    <button className="dw-repair-flag" aria-pressed={s[field]} onClick={()=>change({[field]:!s[field]})}>{name}</button>
  const dragging=useRef<Field | undefined>(undefined)
  function control(name:string,field:Field,min:number,max:number,unit='%',step=1) {
    return <label>{name}
      <input type="range" min={min} max={max} aria-label={name} value={s[field]} step={step}
        onPointerDown={()=>{dragging.current=undefined}}
        onPointerUp={()=>{dragging.current=undefined}}
        onBlur={()=>{dragging.current=undefined}}
        onDoubleClick={()=>change({[field]:defaults()[field]})}
        onChange={e=>{
          change({[field]:+e.target.value},dragging.current===field)
          if(e.currentTarget.matches(':active'))dragging.current=field
        }}/>
      <output>{s[field]}{unit}</output>
    </label>
  }
  const duration=time(b-a,rate)
  const diagnostics=result?[
    s.clicks?result.clicks+' clicks':'',
    s.peaks?result.clips+' peaks':'',
    result.scale<1?(20*Math.log10(result.scale)).toFixed(1)+' dB trim':'',
    (result.peak>0?(20*Math.log10(result.peak)).toFixed(1):'−∞')+' dBFS',
  ].filter(Boolean).join(' · '):'Updating…'
  return <section className="daw-wave dw-repair" ref={ref} tabIndex={-1} role="dialog" aria-modal="true"
    aria-label="Clean up audio" onKeyDown={handle} onKeyUp={e=>e.stopPropagation()}>
    <header><AudioLines size={15}/> Clean up <b>{name}</b>
      <select aria-label="Restoration preset" disabled={processing} value="" onChange={e=>{
        change({...defaults(),...templates[e.target.value as keyof typeof templates]})
      }}>
        <option value="" disabled>Presets</option>
        {Object.keys(templates).map(key=><option key={key}>{key}</option>)}
      </select>
      <button title="Undo setting" disabled={processing||!past.length} onClick={()=>history(false)}><Undo2 size={14}/></button>
      <button title="Redo setting" disabled={processing||!future.length} onClick={()=>history(true)}><Redo2 size={14}/></button>
      <button title="Close clean up" disabled={processing} onClick={cancel}><X size={14}/></button>
    </header>
    <div className="dw-wav-scroll" inert={processing}>
      <div className="dw-wav-tools">
        <button title="Use selected noise, then process the whole file" onClick={acquire}>Acquire noise profile</button>
        <button aria-pressed={!profile} title="Estimate the noise floor from quiet portions" onClick={()=>{remember();fail('')}}>Auto</button>
        <span>{profile?'Captured · '+time(profile.length,rate):'Estimated floor'}</span>
        <button title="Reset EQ" onClick={()=>change({eq:bands.map(()=>0)})}><RotateCcw size={12}/> Flat EQ</button>
        {flag('Output noise only','noiseOnly')}
      </div>
      <div className="dw-repair-grid">
        <div className="dw-repair-main">
          <RepairDisplay wave={source} noise={reference} eq={s.eq} cursor={cursor}
            set={(eq,continuation)=>change({eq},continuation)}/>
          {count<b-a&&<label>Preview from
            <input aria-label="Preview start" type="range" min={0} max={b-a-count} value={start-a}
              onChange={e=>move(+e.target.value)}/>
            <output>{time(start,rate)}</output>
          </label>}
          <div className="dw-wav-tools">
            <button aria-pressed={monitor.playing} disabled={!monitor.original&&!monitor.playing&&!result}
              title="Play preview (Space)" onClick={()=>void monitor.play()}>
              {monitor.playing?<Square fill="currentColor" size={11}/>:<Play fill="currentColor" size={11}/>}
              {monitor.playing?'Stop':'Preview'}</button>
            <button title="Loop preview" aria-pressed={monitor.loop} onClick={()=>monitor.repeat(!monitor.loop)}><Repeat size={13}/></button>
            <button aria-pressed={monitor.original} onClick={()=>monitor.bypass(!monitor.original)}>Original</button>
            <span role="status">{diagnostics}</span>
          </div>
        </div>
        <div className="dw-repair-knobs">
          {flag('Denoiser','suppress')}
          <fieldset disabled={!s.suppress}>
            {control('Threshold','threshold',-18,18,' dB',.5)}
            {control('Amount','amount',0,48,' dB')}
            {control('Smoothing','smoothing',0,100)}
          </fieldset>
          {flag('Declipper','peaks')}
          <fieldset disabled={!s.peaks}>
            {control('Clip level','ceiling',-24,0,' dB',.1)}
          </fieldset>
          {flag('Declicker','clicks')}
          <fieldset disabled={!s.clicks}>
            {control('Sensitivity','sensitivity',0,100)}
          </fieldset>
        </div>
      </div>
      {error&&<p role="alert">{error}</p>}
    </div>
    <footer>
      <small>{processing?'Processing '+Math.round(progress*100)+'%':(a===0&&b===wave.left.length?'Full sample':'Selection')+' · '+duration+
        (count<b-a?' · '+time(count,rate)+' preview':'')}</small>
      {s.noiseOnly&&<strong>Keep removed sound only</strong>}
      <button onClick={cancel}>Cancel</button>
      <button disabled={processing} className="primary" onClick={()=>void apply()}>{s.noiseOnly?'Accept noise':'Accept'}</button>
    </footer>
  </section>
}
