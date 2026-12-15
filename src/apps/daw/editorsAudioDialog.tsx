import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { AudioWaveform, Play, RotateCcw, Square, X } from 'lucide-react'
import { dbGain, gainDb } from './clipGain'
import { timedPeaks, type ClipSwitch, type ResizeAudio } from './editorsAudio'
import { songAudition, type Audition } from './editorsClipAudition'
import { clipProperties, type ClipChanges } from './editorsClipProperties'
import type { Channel, Clip, Project } from './model'
import type { TempoMap } from './tempo'
import { cloneProject } from './project'
import './editorsAudioDialog.css'

type Props={
  project:Project;focus:Clip;audio:Map<string,Channel>;selected:Set<string>;clock:TempoMap
  close:()=>void;playing?:string;play:(job?:Audition)=>void;stop:()=>void
  accept:(apply:(d:Project)=>void,id?:string)=>void
}
const round=(v:number)=>Number(v.toFixed(3))
type Level='gain'|'pan'|'pitch'|'fine'
type Timing='start'|'duration'|'offset'
type Fields=Partial<Record<Level|Timing,string>>
export function AudioProperties({project:p,focus,selected,audio,clock,close,playing,play,stop,accept}:Props){
  const root=useRef<HTMLDialogElement>(null)
  const rows=useMemo(()=>new Set(p.clips.filter(c=>selected.has(c.id)&&audio.has(c.pattern)).map(c=>c.id)),[p,selected,audio])
  const many=rows.size>1
  const [increment,mode]=useState(many)
  const [mute,setMute]=useState<ClipSwitch>()
  const [reverse,setReverse]=useState<ClipSwitch>()
  const [edge,chooseEdge]=useState<ResizeAudio>('trim')
  const [values,setValues]=useState<Fields>({})
  const [reason,report]=useState('')
  const [audition,mark]=useState<'after'|'before'>()
  const c=audio.get(focus.pattern)
  const pattern=p.patterns.find(a=>a.id===focus.pattern)
  const tick=(p.ppq??960)/4
  const [units,setUnits]=useState<'steps'|'ticks'>('steps')
  const scale=units==='steps'?1:tick
  useLayoutEffect(()=>{
    const dialog=root.current!
    dialog.showModal()
    return ()=>dialog.close()
  },[])
  if(!c||!pattern)return null
  function pause(){
    if(playing)stop()
    report('')
  }
  function field(key:Level|Timing,v?:string){
    pause()
    setValues({...values,[key]:v})
  }
  const defaults={gain:increment?0:Math.max(-97,gainDb(focus.gain??1)),pan:increment?0:c.pan*100,
    pitch:increment?0:Math.trunc(c.tune),fine:increment?0:100*(c.tune-Math.trunc(c.tune)),
    start:focus.start*scale,duration:focus.length*scale,offset:(focus.offset??0)*scale}
  const value=(k:keyof Fields)=>values[k]===undefined?defaults[k]:Number(values[k])
  const levels:[Level,string,number,number,number,string][]=[
    ['gain','Gain',-97,36,.1,'dB'],['pan','Pan',-100,100,1,'%'],
    ['pitch','Pitch',-48,48,1,'st'],['fine','Fine',-100,100,1,'ct'],
  ]
  const issue=levels.find(([k,,lo,hi])=>values[k]!==undefined&&(values[k]===''||value(k)<lo||value(k)>hi))?.[1]
  const timing:[Timing,string][]=[['start','Start'],['duration','Duration'],['offset','Offset']]
  const error=issue?'Check '+issue.toLowerCase()+' range.':timing.some(([k])=>value(k)<0||value(k)>1e6*scale||!Number.isFinite(value(k)))||
    value('duration')<=0?'Choose a valid time and positive duration.':''
  const change:ClipChanges={increment,mute,reverse,edge}
  if(values.gain!==undefined)change.gain=value('gain')
  if(values.pan!==undefined)change.pan=value('pan')/100
  if(values.pitch!==undefined||values.fine!==undefined)change.tune=value('pitch')+value('fine')/100
  for(const [key] of timing)if(values[key]!==undefined)change[key]=value(key)/scale
  const different=Object.values(values).some(v=>v!==undefined)||mute||reverse
  function perform(action:'before'|'after'|'save'){
    if(playing&&audition===action){stop();return}
    stop()
    report('')
    const next=action==='before'?undefined:clipProperties(p,rows,audio,clock,focus,change)
    if(typeof next==='string')return report(next)
    if(action==='save'&&next)return accept(next.apply,next.id)
    const test=next?cloneProject(p):p
    next?.apply(test)
    const clips=test.clips.filter(t=>rows.has(t.id)&&!t.muted)
    if(!clips.length)return report('Every selected clip is muted.')
    const job=songAudition(test,clips[0]!,clips)
    if(job&&action!=='save'){
      mark(action)
      play({...job,id:'properties-'+action+'-'+job.id})
    }
  }
  function reset(){
    pause()
    setMute(undefined)
    setReverse(undefined)
    setValues({})
    chooseEdge('trim')
  }
  function switchMode(next:boolean){
    if(next===increment)return
    pause()
    mode(next)
    setValues(({start,duration,offset})=>({start,duration,offset}))
  }
  const toggle=(label:string,v:ClipSwitch|undefined,update:(v?:ClipSwitch)=>void,initial:boolean,on:string,off:string)=>
    many?<label>{label}<select aria-label={label} value={v??''} onChange={e=>{pause();update((e.target.value||undefined) as ClipSwitch|undefined)}}>
      <option value="">Keep</option><option value="on">{on} all</option><option value="off">{off} all</option><option value="flip">Flip</option>
    </select></label>:<button className="daw-note-flag" aria-pressed={v?v==='on':initial}
      onClick={()=>{pause();update(v?undefined:initial?'off':'on')}}>{label}</button>
  const reversed=reverse==='flip'?!c.reverse:reverse?reverse==='on':c.reverse
  const gain=change.gain===undefined?focus.gain:dbGain(change.gain+(increment?gainDb(focus.gain??1):0))
  const shown={...focus,gain,start:change.start??focus.start,offset:change.offset??focus.offset,
    length:edge==='trim'?change.duration??focus.length:focus.length}
  const path=timedPeaks(pattern,{...c,reverse:reversed},shown,p.bpm,clock,860)
  const length=change.duration??focus.length
  const seconds=clock.time(shown.start+length)-clock.time(shown.start)
  return <dialog ref={root} className="daw-note-dialog daw-clip-properties" aria-label="Audio clip properties" onCancel={close}
    onPointerDown={e=>e.stopPropagation()} onKeyDown={e=>{
      e.stopPropagation()
      if(e.key==='Enter'&&(e.metaKey||e.ctrlKey)&&different&&!error){e.preventDefault();perform('save')}
      if(e.target instanceof HTMLInputElement||e.target instanceof HTMLSelectElement)return
      if(e.key===' '){e.preventDefault();if(!e.repeat&&(!error||e.shiftKey))perform(e.shiftKey?'before':'after')}
    }}>
    <header><AudioWaveform size={15}/><b>Audio clip properties · {many?rows.size+' clips':pattern.name}</b>
      <button title="Reset pending edits" onClick={reset}><RotateCcw size={13}/></button>
      <button title="Close" onClick={close}><X size={14}/></button>
    </header>
    <div className="clip-mini-wave" title={pattern.name+' · '+round(seconds)+' seconds'}>
      {path&&<svg viewBox={'0 0 '+shown.length+' 100'} preserveAspectRatio="none"><path d={path}/></svg>}
      <span>{pattern.name}</span><span>{round(seconds)} s</span>
    </div>
    <div className="clip-action">
      {toggle('Mute',mute,setMute,!!focus.muted,'Mute','Unmute')}
      {toggle('Reverse',reverse,setReverse,!!c.reverse,'Reverse','Play forward')}
      {many&&<div><button aria-pressed={!increment} onClick={()=>switchMode(false)}>Set</button>
        <button aria-pressed={increment} onClick={()=>switchMode(true)}>Increment</button></div>}
    </div>
    <section className="clip-levels">
      {levels.map(([key,label,min,max,step,suffix])=><div key={key} className={values[key]!==undefined?'changed':''}>
        <button title={'Restore '+label.toLowerCase()} onClick={()=>field(key)}>{label}</button>
        <input type="range" aria-label={label} min={min} max={max} step={step} value={value(key)}
          onDoubleClick={()=>field(key,'0')} onChange={e=>field(key,e.target.value)}/>
        <input type="number" aria-label={label+' value'} min={min} max={max} step={step}
          value={values[key]??round(defaults[key])} onChange={e=>field(key,e.target.value)}/>
        <small>{key==='gain'&&value(key)<-96?'−∞':suffix}</small>
      </div>)}
    </section>
    {!many&&<div className="clip-action time">
      {timing.map(([key,label])=><label key={key}>{label}
        <input aria-label={label} type="number" min={0} step={scale===1?1/Math.max(1,tick):1}
          value={values[key]??round(defaults[key])} onChange={e=>field(key,e.target.value)}/>
      </label>)}
      <select aria-label="Time units" value={units} onChange={e=>{
        const next=e.target.value as typeof units
        const changed={...values}
        for(const [key] of timing)if(values[key]!==undefined)changed[key]=String(round(value(key)*(next==='steps'?1:tick)/scale))
        setValues(changed)
        setUnits(next)
      }}><option value="steps">Steps</option><option value="ticks">Ticks</option></select>
      <select aria-label="Change duration by" value={edge} onChange={e=>{pause();chooseEdge(e.target.value as ResizeAudio)}}>
        <option value="trim">Trim</option><option value="stretch">Stretch</option><option value="resample">Resample</option>
      </select>
    </div>}
    <footer>
      {(['before','after'] as const).map((v,i)=>
        <button key={v} title={i?'Space':'Shift + Space'} aria-pressed={!!playing&&audition===v}
          disabled={!!error&&!!i} onClick={()=>perform(v)}>
          {playing&&audition===v?<Square size={11}/>:<Play size={11}/>} {i?'After':'Before'}
        </button>)}
      <span title={error||reason}>{error||reason||(many?'Only edited levels change.':'Linked clips stay separate.')}</span>
      <button onClick={close}>Cancel</button>
      <button className="daw-note-apply" disabled={!!error||!different} onClick={()=>perform('save')}>Apply</button>
    </footer>
  </dialog>
}
