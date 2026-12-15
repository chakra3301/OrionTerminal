import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { AudioWaveform, Hand, Play, RotateCcw, Square, X } from 'lucide-react'
import { clamp, stepsPerBeat, type Project } from './model'
import { cloneProject } from './project'
import { sourceWave } from './editorsClipSlices'
import { variantStretch, type AudioPlan, type ResizeAudio } from './editorsAudio'
import { songAudition, sourceAudition, type Audition } from './editorsClipAudition'
import { rhythmMap, suggestTempo, tappedTempo, tempoHints, waveformPath, type Rhythm } from './editorsTempo'
import type { TempoMap } from './tempo'
import { loadWave } from './waveAudio'
import './editorsFit.css'

export type FitRequest={plan:AudioPlan;detect:boolean;copy:boolean;mode:Exclude<ResizeAudio,'trim'>}
type Props={
  project:Project;request:FitRequest;clock:TempoMap;range?:{start:number;end:number}
  close:()=>void;playing?:string;play:(audition?:Audition)=>void;stop:()=>void
  apply:(fn:(draft:Project)=>void,id?:string)=>void
}
const bands=[[45,220],[45,90],[75,130],[100,160],[130,200],[160,260]] as const
const rounded=(n:number)=>Number(n.toFixed(3))

export function FitAudio({project,request,clock,range,close,playing,play,stop,apply}:Props) {
  const {plan}=request
  const {a,c,clip,count}=plan
  const root=useRef<HTMLDialogElement>(null)
  const tapped=useRef<number[]>([])
  const beat=stepsPerBeat(project)
  const duration=(c.duration??0)*((c.sampleEnd??1)-(c.sampleStart??0))
  const start=clip?.start??0
  const [band,setBand]=useState(0)
  const [map,setMap]=useState<Rhythm>()
  const [path,setPath]=useState('')
  const [failure,error]=useState('')
  const [mode,choose]=useState(request.mode)
  const [override,setBpm]=useState<number>()
  const [multiplier,scale]=useState(1)
  const [tune,pitch]=useState(c.tune)
  const [unique,separate]=useState(!!clip&&(request.copy||plan.shared))
  const [projectTempo,setProjectTempo]=useState(false)
  const hints=useMemo(()=>tempoHints(c),[c])
  const matches=useMemo(()=>map?suggestTempo(map,bands[band]![0],bands[band]![1],project.bpm):[],[map,band,project.bpm])
  const estimate=matches[0]
  const bpm=override??(request.detect?estimate?.bpm:undefined)??hints[0]??estimate?.bpm??project.bpm
  const auto=duration*bpm/15
  const length=auto*multiplier
  const beats=length/beat
  const onset=start-((clip?.offset??0)%plan.length)*length/plan.length
  const seconds=clock.time(onset+length)-clock.time(onset)
  const ticks=length/4
  const stride=Math.max(1,2**Math.ceil(Math.log2(ticks/50)))
  const candidate=useMemo(()=>unique&&clip?variantStretch(project,a,c,clip,clock):plan,
    [unique,project,a,c,clip,clock,plan])
  const variant=typeof candidate!=='string'&&'id' in candidate?candidate.id:undefined
  const change=projectTempo?(d:Project)=>{d.bpm=bpm}:typeof candidate==='string'?candidate:
    candidate.fit(length,{mode,tune,sourceBpm:bpm})
  const reason=!Number.isFinite(bpm)||bpm<10||bpm>522?'Enter 10–522 BPM.':
    !projectTempo&&(!Number.isFinite(beats)||beats<=0)?'Set a positive target length.':
    typeof change==='string'?change:''
  const [audition,setAudition]=useState<'existing'|'result'>()
  useLayoutEffect(()=>{
    const dialog=root.current!
    dialog.showModal()
    return ()=>dialog.close()
  },[])
  useEffect(()=>{
    let live=true
    if(!c.sample||!duration){error('Relink this audio file in Channel settings.');return}
    void loadWave(c).then(raw=>{
      if(!live)return
      const wave=sourceWave(plan,raw)
      setPath(waveformPath(wave))
      setMap(rhythmMap(wave))
    }).catch(e=>{if(live)error(e instanceof Error?e.message:'Unable to analyze audio.')})
    return ()=>{live=false}
  },[plan,c,duration])
  useEffect(()=>{stop()},[bpm,mode,unique,length,tune,projectTempo])
  function preview(result:boolean) {
    if(playing&&(result?audition==='result':audition==='existing'))return stop()
    const view=result?cloneProject(project):project
    if(result) {
      if(reason||typeof change==='string')return
      change(view)
    }
    const item=clip&&view.clips.find(row=>row.id===clip.id)
    const pattern=view.patterns.find(row=>row.id===(item?.pattern??a.id))
    if(!pattern)return
    setAudition(result?'result':'existing')
    const job=item?songAudition(view,item,[item]):sourceAudition(view,pattern)
    if(job)play({...job,id:(result?'fit-after-':'fit-before-')+job.id})
  }
  function accept() {
    if(!reason&&typeof change!=='string')apply(change,projectTempo?undefined:variant)
  }
  function tap() {
    const next=tappedTempo(tapped.current,performance.now())
    tapped.current=next.taps
    if(next.bpm)setBpm(next.bpm)
  }
  const detect=override===undefined&&!hints.length&&!map&&!failure
  const autoBpm=estimate?.bpm
  const available=matches.filter(c=>!hints.includes(c.bpm)).slice(0,4)
  const active=playing?audition:undefined
  return <dialog ref={root} className="daw-note-dialog daw-fit" aria-label="Fit audio to tempo" onCancel={close}
    onPointerDown={e=>e.stopPropagation()} onKeyDown={e=>{
      e.stopPropagation()
      if(e.key==='Enter'&&(e.metaKey||e.ctrlKey)){e.preventDefault();accept()}
      if(e.target instanceof HTMLInputElement||e.target instanceof HTMLSelectElement)return
      if(e.key===' '){e.preventDefault();if(!e.repeat)preview(!e.shiftKey)}
      else if(e.code==='KeyT'&&!e.repeat)tap()
    }}>
    <header><AudioWaveform size={16}/><b>Fit audio to tempo · {a.name}</b>
      <button title="Close" onClick={close}><X size={14}/></button>
    </header>
    <div className="fit-top">
      <b>{rounded(duration)} s</b>
      <span>Source tempo</span>
      <select aria-label="Detection range" value={band} onChange={e=>{setBand(Number(e.currentTarget.value));setBpm(undefined)}}>
        {bands.map(([lo,hi],i)=><option key={i} value={i}>{lo} – {hi} BPM</option>)}
      </select>
      <span className="fit-push"/>
      <span>Project</span><output>{rounded(project.bpm)} BPM</output>
    </div>
    <div className="fit-wave" title="Source waveform · Quarter notes after fitting">
      {path&&<svg viewBox="0 0 1100 100" preserveAspectRatio="none"><path d={path}/></svg>}
      {!path&&<span>{failure||'Analyzing audio…'}</span>}
      {ticks>0&&Number.isFinite(ticks)&&Array.from({length:Math.min(50,Math.ceil(ticks/stride))},(_,i)=>
        <i key={i} className={i*stride%4?'':'accent'} style={{left:(i*stride/ticks*100)+'%'}}>
          {i%(stride===1?4:2)===0?i*stride+1:''}
        </i>)}
    </div>
    <div className="fit-top suggestions">
      {hints.map(n=><button key={n} title="Tempo from sample settings or filename" aria-pressed={bpm===n}
        onClick={()=>setBpm(n)}>{rounded(n)} · Ref</button>)}
      {available.map(x=><button key={x.bpm} aria-pressed={bpm===x.bpm}
        title="Tempo candidate from detected transients" onClick={()=>setBpm(x.bpm)}>{x.bpm}</button>)}
      <span className="fit-push"/>
      <small role="status">{!map?(failure?'Manual entry available':'Detecting beat…'):!autoBpm?'No clear pulse · Tap or enter BPM':
        map.hits.length+' onsets'+(map.duration>120?' · First 120 s':'')}</small>
    </div>
    <div className="fit-parameters">
      <label>Original BPM</label>
      <input type="number" aria-label="Original tempo in BPM" value={bpm||''} min={10} max={522} step={.01}
        onChange={e=>setBpm(Number(e.currentTarget.value))}/>
      <div>
        <button title="Half tempo" onClick={()=>setBpm(rounded(bpm/2))}>½</button>
        <button title="Double tempo" onClick={()=>setBpm(rounded(bpm*2))}>×2</button>
        <button onClick={tap} title="Tap tempo (T)"><Hand size={12}/> Tap</button>
        <button disabled={!autoBpm} onClick={()=>setBpm(autoBpm)} title="Use detected tempo"><RotateCcw size={12}/></button>
      </div>
      <label>Target beats</label>
      <input type="number" min={.001} step={.25} disabled={projectTempo||!auto} aria-label="Target length in beats" value={rounded(beats)||''}
        onChange={e=>scale(Number(e.currentTarget.value)*beat/auto)}/>
      <div>
        {[4,8,16,32].map(n=><button key={n} disabled={projectTempo||!auto} onClick={()=>scale(n*beat/auto)}>{n}</button>)}
        {range&&<button disabled={projectTempo||!auto} onClick={()=>scale((range.end-range.start)/auto)}>Selection</button>}
      </div>
      <label>Multiplier</label>
      <output>{rounded(multiplier*100)}%</output>
      <div><input type="range" min={25} max={400} step={1} aria-label="Time multiplier" value={multiplier*100} disabled={projectTempo}
        onChange={e=>scale(Number(e.currentTarget.value)/100)}/>
        <button title="Reset time multiplier" disabled={projectTempo} onClick={()=>scale(1)}><RotateCcw size={12}/></button>
      </div>
      <label>Pitch · st</label>
      <input type="number" min={-120} max={120} step={.01} aria-label="Pitch in semitones" disabled={projectTempo||mode==='resample'}
        value={tune} onChange={e=>pitch(clamp(Number(e.currentTarget.value),-120,120))}/>
      <div><input type="range" min={-24} max={24} step={.01} disabled={projectTempo||mode==='resample'} value={tune} aria-label="Pitch"
        onChange={e=>pitch(Number(e.currentTarget.value))}/>
        <button title="Reset pitch" disabled={projectTempo||mode==='resample'} onClick={()=>pitch(0)}><RotateCcw size={12}/></button>
      </div>
    </div>
    <div className="fit-top">
      <button aria-pressed={!projectTempo&&mode==='stretch'} onClick={()=>{setProjectTempo(false);choose('stretch')}}>Stretch</button>
      <button aria-pressed={!projectTempo&&mode==='resample'} onClick={()=>{setProjectTempo(false);choose('resample')}}>Resample</button>
      <button aria-pressed={projectTempo} onClick={()=>setProjectTempo(true)}>Set project tempo</button>
      <span className="fit-push"/>
      {clip&&!projectTempo&&<label><input type="checkbox" checked={unique} onChange={e=>separate(e.currentTarget.checked)}/> Make unique</label>}
    </div>
    <div className="fit-top">
      <button disabled={!c.sample} aria-pressed={active==='existing'} title="Shift + Space" onClick={()=>preview(false)}>
        {active==='existing'?<Square size={12}/>:<Play size={12}/>} {active==='existing'?'Stop':'Before'}</button>
      <button disabled={!!reason||detect} aria-pressed={active==='result'} title="Space" onClick={()=>preview(true)}>
        {active==='result'?<Square size={12}/>:<Play size={12}/>} {active==='result'?'Stop':'After'}</button>
      <span className="fit-push"/>
      <output>{projectTempo?rounded(project.bpm)+' → '+rounded(bpm)+' BPM':rounded(seconds)+' s · '+
        (mode==='stretch'?(tune>0?'+':'')+rounded(tune)+' st':rounded(12*Math.log2(duration/seconds))+' st')}</output>
    </div>
    <footer>
      <span title={reason}>{reason||(projectTempo?(clock.dynamic?'Tempo automation can override the project BPM.':'Updates the project tempo only.'):
        unique?'Creates a new sample channel for this clip.':count+' linked clips · '+(mode==='stretch'?'Independent pitch':'Pitch follows playback speed'))}</span>
      <button onClick={close}>Cancel</button>
      <button className="daw-note-apply" disabled={!!reason||detect} onClick={accept}>{projectTempo?'Set BPM':'Apply'}</button>
    </footer>
  </dialog>
}
