import { useEffect, useMemo, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight, KeyboardMusic, Plus, Square } from 'lucide-react'
import { DawAudio } from './audio'
import { drag, Tool, Wave } from './controls'
import { noteName } from './editorsTimeline'
import { type SoundFontPatch } from './font'
import { clamp, makeChannel, type Project } from './model'
import { maxFile } from './persistence'
import { capturePlan, capturePresets, captureUnit, type CaptureConfig, type CapturedPatch, type CaptureProgress, type CaptureSettings } from './unitCapture'

const size=(bytes:number)=>(bytes/1048576).toFixed(1)+' MiB'
const message=(err:unknown)=>err instanceof Error?err.message:String(err)
const notes=Array.from({length:128},(_,i)=>i)
type Props=Omit<CaptureConfig,'settings'|'bpm'> & {
  project:Project; capture:(font:SoundFontPatch)=>void
}

function Keyboard({font,waveforms,settings,report}:CapturedPatch & {
  settings:CaptureSettings; report:(error:string)=>void
}){
  const [velocity,setVelocity]=useState(100)
  const [first,shift]=useState(()=>clamp(12*Math.round(((settings.low+settings.high)/2-12)/12),0,96))
  const [last,pitch]=useState<number>()
  const audio=useRef<DawAudio|undefined>(undefined)
  const channel=useMemo(()=>({...makeChannel('sample',font.preset,1),font}),[font])
  const selected=last??first+12
  const region=font.zones.find(z=>selected>=z.low&&selected<=z.high&&velocity>=z.velMin&&velocity<=z.velMax)
  const sample=region&&font.samples[region.source]
  useEffect(()=>()=>{audio.current?.dispose();audio.current=undefined},[])
  const preview=async(n:number,signal?:AbortSignal)=>{
    const zone=font.zones.find(z=>n>=z.low&&n<=z.high&&velocity>=z.velMin&&velocity<=z.velMax)
    if(!zone){report('This key and velocity have no captured sample.');return}
    pitch(n);report('')
    const synth=audio.current??=new DawAudio({externalMidi:false})
    // Decode only the chosen key. Repeated notes reuse the preview sample bank.
    const source=font.samples[zone.source]!
    const layer={...channel,font:{...font,samples:[source],zones:[{...zone,source:0}]}}
    await synth.preview(layer,n,velocity/127,signal?20:.65,signal).catch(err=>report(message(err)))
  }
  let white=0
  return <div className="dw-unit-keys">
    <div className="dw-unit-transpose">
      <Tool title="Octave down" disabled={first===0} onClick={()=>shift(first-12)}><ChevronLeft size={12}/></Tool>
      <span>{noteName(first)} – {noteName(first+24)}</span>
      <Tool title="Octave up" disabled={first===96} onClick={()=>shift(first+12)}><ChevronRight size={12}/></Tool>
      <label>Velocity
        <input type="range" aria-label="Preview velocity" min={1} max={127} value={velocity} onChange={e=>setVelocity(+e.target.value)}/>
        <b>{velocity}</b>
      </label>
      <span>{last===undefined?'':noteName(last)}</span>
    </div>
    <div className="dw-keys">
      {notes.slice(first,first+25).map(n=>{
        const dark=[1,3,6,8,10].includes(n%12)
        const pos=white-(dark?.32:0)
        if(!dark)white++
        const ready=font.zones.some(z=>n>=z.low&&n<=z.high&&velocity>=z.velMin&&velocity<=z.velMax)
        return <button key={n} className={dark?'black':''} type="button"
          title={noteName(n)} disabled={!ready} aria-label={'Play '+noteName(n)}
          style={{left:100*pos/15+'%',width:100*(dark?.64:1)/15+'%'}}
          onPointerDown={e=>{
            if(e.button!==0)return
            const gate=new AbortController()
            // A quick click can finish before the first sample has decoded.
            // Count the minimum audition time from the actual note start.
            const begin=preview(n,gate.signal).then(()=>performance.now())
            drag(e,()=>{},()=>{void begin.then(at=>window.setTimeout(()=>gate.abort(),Math.max(0,110-performance.now()+at)))})
          }}
          onClick={e=>{if(e.detail===0)preview(n)}}>{n%12===0?noteName(n):''}</button>
      })}
    </div>
    {sample&&region&&<div className="dw-unit-meter">
      {sample.loopStart!==undefined&&sample.loopEnd!==undefined&&<i
        style={{left:100*sample.loopStart/sample.duration+'%',right:100*(1-sample.loopEnd/sample.duration)+'%'}}/>}
      <Wave peaks={waveforms[region.source]!}/>
      <span>Root {noteName(sample.root)} · Velocity {region.velMin}–{region.velMax} · {sample.duration.toFixed(2)} s</span>
    </div>}
  </div>
}

function KeyField({title,value,set}:{title:string;value:number;set:(n:number)=>void}){
  return <label>{title}
    <select aria-label={title} value={value} onChange={e=>set(+e.target.value)}>
      {notes.map(k=><option key={k} value={k}>{noteName(k)} · {k}</option>)}
    </select>
  </label>
}

function NumberField({title,value,set,options,unit=''}:{
  title:string;value:number;set:(n:number)=>void;options:number[];unit?:string
}){
  return <label>{title}
    <select aria-label={title} value={value} onChange={e=>set(+e.target.value)}>
      {options.map(v=><option key={v} value={v}>{v}{unit}</option>)}
    </select>
  </label>
}

export function UnitCapturePanel({unit,patch,name,project,capture}:Props){
  const [settings,change]=useState(capturePresets['Keys']!)
  const [recording,load]=useState<CapturedPatch>()
  const font=recording?.font
  const [progress,update]=useState<CaptureProgress>()
  const [error,report]=useState('')
  const job=useRef<AbortController|undefined>(undefined)
  useEffect(()=>()=>{job.current?.abort();job.current=undefined},[])
  const preset=Object.keys(capturePresets).find(n=>JSON.stringify(capturePresets[n])===JSON.stringify(settings))
  const {plan,warning}=useMemo(()=>{
    try{return {plan:capturePlan(settings)}}
    catch(e){return {warning:message(e)}}
  },[settings])
  const set=(values:Partial<CaptureSettings>)=>{
    change({...settings,...values})
    report('');load(undefined)
  }
  const validate=(budget:number)=>{
    if(project.channels.length>=512)throw new Error('This project is at its channel limit.')
    if(new Blob([JSON.stringify(project)]).size+budget+1024*128>maxFile)
      throw new Error('This instrument would exceed the project size limit. Choose fewer samples.')
  }
  const run=async()=>{
    if(!plan||job.current)return
    const task=job.current=new AbortController()
    load(undefined);report('')
    try{
      validate(plan.encoded)
      const next=await captureUnit({unit,patch,bpm:project.bpm,settings,name},task.signal,update)
      if(job.current===task)load(next)
    }catch(e){
      if(job.current===task&&!task.signal.aborted)report(message(e))
    }finally{
      if(job.current===task){update(undefined);job.current=undefined}
    }
  }
  const add=()=>{
    if(!font)return
    try{
      validate(font.samples.reduce((n,s)=>n+s.sample.length,0))
      capture(font)
    }catch(e){report(message(e))}
  }
  return <div className="dw-unit-capture">
    <div className="dw-unit-capture-head">
      <b>Multisample</b>
      <select aria-label="Capture layout" disabled={!!progress} value={preset??''}
        onChange={e=>set(capturePresets[e.target.value]!)}>
        {!preset&&<option value="" disabled>Custom</option>}
        {Object.keys(capturePresets).map(n=><option key={n}>{n}</option>)}
      </select>
    </div>
    <fieldset disabled={!!progress}>
      <KeyField title="First root" value={settings.low} set={low=>set({low,high:Math.max(low,settings.high)})}/>
      <KeyField title="Last root" value={settings.high} set={high=>set({high,low:Math.min(high,settings.low)})}/>
      <NumberField title="Interval" value={settings.interval} options={[1,2,3,4,6,8,12,24]} unit=" st" set={interval=>set({interval})}/>
      <NumberField title="Layers" value={settings.layers} options={[1,2,3,4]} set={layers=>set({layers})}/>
      <NumberField title="Hold" value={settings.hold} options={[.25,.5,1,1.5,2,2.5,3,4,6,8]} unit=" s" set={hold=>set({hold})}/>
      <NumberField title="Release" value={settings.release} options={[.03,.08,.15,.3,.45,.8,1.5,3]} unit=" s" set={release=>set({release})}/>
    </fieldset>
    <div className="dw-unit-flags">
      <label title="Match waveform phase and crossfade the sustain region of held sounds">
        <input type="checkbox" disabled={!!progress} checked={settings.loop} onChange={e=>set({loop:e.target.checked})}/>
        Loop sustain
      </label>
      <label title="Map the lowest and highest roots to the ends of the keyboard">
        <input type="checkbox" disabled={!!progress} checked={settings.extend} onChange={e=>set({extend:e.target.checked})}/>
        Extend key range
      </label>
    </div>
    {plan&&<div className="dw-unit-map">
      <svg viewBox="0 0 128 127" role="img" aria-label="Velocity and key ranges" preserveAspectRatio="none">
        {plan.keys.map((k,i)=>{
          const ready=!!font?.zones.some(z=>z.velMax===k.velMax&&font.samples[z.source]!.root===k.pitch)
          const done=!!progress&&(progress.encoding||progress.completed>i)
          return <g key={i}>
            <title>{noteName(k.pitch)+' · '+noteName(k.low)+' to '+noteName(k.high)+' · Velocity '+k.velMin+'–'+k.velMax}</title>
            <rect x={k.low} y={127-k.velMax} width={k.high-k.low+1} height={k.velMax-k.velMin+1}
              fill={ready||done?'#97d9a5':font?'#574c47':'#8baec8'} fillOpacity={.25+.6*k.velMax/127}
              vectorEffect="non-scaling-stroke" stroke="#29363f" strokeWidth=".8"/>
            <path d={'M'+(k.pitch+.5)+' '+(127-k.velMax)+'V'+(128-k.velMin)} stroke="#f2ffe2" strokeOpacity=".65"
              strokeWidth="1" vectorEffect="non-scaling-stroke"/>
          </g>
        })}
      </svg>
      <div>{[0,24,48,72,96,120].map(n=><span key={n}>{noteName(n)}</span>)}</div>
    </div>}
    {progress?<div role="status" className="dw-unit-progress">
      <strong>{progress.encoding?'Encoding':'Recording'} {progress.completed+1} of {progress.total}</strong>
      <span>{noteName(progress.pitch)} · Velocity {progress.velocity}</span>
      <progress value={progress.completed} max={progress.total}/>
    </div>:recording?<Keyboard {...recording} settings={settings} report={report}/>:null}
    {error||warning?<div className="dw-unit-warning" role="alert">{error||warning}</div>:
    font?<small>{font.samples.length} samples · {font.samples.filter(s=>s.loopStart!==undefined).length} looped
      {!!plan&&font.samples.length<plan.keys.length?' · '+(plan.keys.length-font.samples.length)+' silent slots skipped':''}
      {' · '+size(font.samples.reduce((n,s)=>n+s.sample.length,0))}</small>:
    !progress&&plan&&<small>{plan.keys.length} samples · Up to {size(plan.encoded)} embedded in this project.
      {' '}Capture only sounds you have permission to sample.</small>}
    <div className="dw-actions">
      {progress?<button type="button" onClick={()=>job.current?.abort()}><Square size={11}/> Cancel capture</button>:<>
        <button type="button" disabled={!plan} onClick={()=>void run()}><KeyboardMusic size={13}/>{font?'Capture again':'Start capture'}</button>
        {font&&<button type="button" onClick={add}><Plus size={13}/> Add instrument</button>}
      </>}
    </div>
  </div>
}
