import { useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent as Pointer } from 'react'
import { ChevronLeft, ChevronRight, Crosshair, Play, ScanLine, Scissors, Square, X } from 'lucide-react'
import { drag } from './controls'
import { clamp, type Clip, type Project } from './model'
import type { TempoMap } from './tempo'
import { loadWave } from './waveAudio'
import { clipCuts, cutLimit, projectCuts, sliceChange, slicedClips, sourceWave, type SliceSource } from './editorsClipSlices'
import { songAudition, type Audition } from './editorsClipAudition'
import { timedPeaks } from './editorsAudio'
import './editorsClipSlicer.css'

type Props={
  project:Project;plan:SliceSource;clock:TempoMap;close:()=>void
  accept:(change:(draft:Project)=>void,clips:Clip[])=>void
  cursor?:number;playing?:string;play:(plan?:Audition)=>void;stop:()=>void
}
type Inspector=ReturnType<typeof projectCuts>

export function ClipSlicer({project,plan,clock,accept,close,cursor,playing,play,stop}:Props) {
  const {a,clip,c}=plan
  const {start,length}=clip
  const ref=useRef<HTMLDialogElement>(null)
  const plot=useRef<HTMLDivElement>(null)
  const [source,setSource]=useState<Inspector>()
  const [error,fail]=useState('')
  const [percent,setPercent]=useState(50)
  const [snapZero,zero]=useState(true)
  const [steps,setSteps]=useState<number[]>([])
  const [selected,select]=useState(0)
  const [divisions,count]=useState(8)
  const [analysis,automatic]=useState(true)
  const [pending,wait]=useState(false)
  const path=useMemo(()=>timedPeaks(a,c,clip,project.bpm,clock,1024),[a,c,clip,project.bpm,clock])
  const pieces=useMemo(()=>slicedClips(plan,steps),[plan,steps])
  const change=sliceChange(project,plan,pieces)
  const index=Math.min(selected,pieces.length-1)
  const item=pieces[index]!
  const seconds=clock.time(item.start+item.length)-clock.time(item.start)
  const hadCuts=steps.length>0
  const position=(step:number)=>(step-start)/length*100+'%'
  const area=(seg:Clip)=>({left:position(seg.start),width:seg.length/length*100+'%'})
  function apply() {
    if(typeof change!=='string')accept(change,pieces)
  }
  useLayoutEffect(()=>{
    const node=ref.current!
    node.showModal()
    return ()=>node.close()
  },[])
  useEffect(()=>{
    let alive=true
    if(!c.sample||!c.duration) {
      fail('Relink this sample in Channel settings to detect transients.')
      return
    }
    void loadWave(c).then(raw=>{
      if(alive)setSource(projectCuts(plan,project.bpm,clock,sourceWave(plan,raw)))
    }).catch(e=>{if(alive)fail(e instanceof Error?e.message:'Unable to analyze the sample.')})
    return ()=>{alive=false}
  },[plan,clock,project.bpm,c])
  useEffect(()=>{
    if(!source||!analysis) {wait(false);return}
    wait(true)
    const timer=window.setTimeout(()=>{
      setSteps(source.attacks(percent/100))
      select(0)
      wait(false)
    },120)
    return ()=>clearTimeout(timer)
  },[source,percent,analysis])
  function update(steps:number[],at:number) {
    automatic(false)
    stop()
    setSteps(clipCuts(clip,steps))
    select(at)
  }
  const nearest=(t:number)=>snapZero&&source?source.zero(t):t
  function divide(n:number) {
    count(n)
    update(Array.from({length:n-1},(_,i)=>nearest(start+(i+1)/n*length)),0)
  }
  function step(x:number) {
    const box=plot.current!.getBoundingClientRect()
    return start+clamp((x-box.left)/box.width,0,1)*length
  }
  function remove(i:number) {update(steps.filter((_,j)=>j!==i),Math.max(0,i))}
  function adjust(e:Pointer<HTMLButtonElement>,i:number) {
    e.stopPropagation()
    e.preventDefault()
    if(e.button!==0)return
    const w=plot.current!.getBoundingClientRect().width
    const value=steps[i]!
    const lo=(steps[i-1]??start+(clip.fadeIn??0))+1e-5
    const hi=(steps[i+1]??start+length-(clip.fadeOut??0))-1e-5
    select(i+1)
    if(hi<lo)return
    drag(e,(dx,_dy,ev)=>{
      const at=value+dx/w*length/(ev.shiftKey?10:1)
      const next=steps.slice()
      next[i]=clamp(ev.altKey?at:nearest(at),lo,hi)
      update(next,i+1)
    })
  }
  function audition(all=false) {
    if(playing)return stop()
    play(songAudition(project,item,all?pieces:[item]))
  }
  const active=cursor===undefined?index:Math.max(0,pieces.findIndex(c=>c.start<=cursor&&c.start+c.length>cursor))
  return <dialog ref={ref} className="daw-note-dialog daw-clip-slicer" aria-label="Slice Playlist clip" onCancel={close}
    onPointerDown={e=>e.stopPropagation()} onKeyDown={e=>{
      e.stopPropagation()
      if(e.key===' ') {e.preventDefault();if(!e.repeat)audition(e.shiftKey);return}
      if(e.target instanceof HTMLInputElement||e.target instanceof HTMLSelectElement)return
      if(e.key==='ArrowLeft'||e.key==='ArrowRight') {
        stop()
        select(clamp(index+(e.key==='ArrowRight'?1:-1),0,pieces.length-1))
      } else if(e.key==='Delete'||e.key==='Backspace'){if(hadCuts)remove(Math.max(0,index-1))}
      else if(e.key==='Enter'&&(e.metaKey||e.ctrlKey))apply()
      else return
      e.preventDefault()
    }}>
    <header><Scissors size={14}/> <b>Slice Playlist clip · {a.name}</b>
      <button title="Close" onClick={close}><X size={14}/></button>
    </header>
    <div className="daw-slicer-row">
      <button disabled={!!error} aria-pressed={analysis} onClick={()=>{stop();automatic(true)}}><ScanLine size={14}/> Detect</button>
      <label>Sensitivity <input type="range" min={0} max={100} value={percent} disabled={!!error}
        onChange={e=>{stop();automatic(true);setPercent(+e.target.value)}}/><output>{percent}%</output></label>
      <button type="button" title="Split into equal sections" onClick={()=>divide(divisions)}>Divide</button>
      <select aria-label="Equal sections" value={divisions} onChange={e=>divide(+e.target.value)}>
        {[2,3,4,6,8,12,16,24,32,48,64].map(n=><option key={n} value={n}>{n} slices</option>)}
      </select>
      <button title="Snap new cuts and dragged markers to the nearest stereo crossing" aria-pressed={snapZero}
        disabled={!source} onClick={()=>zero(!snapZero)}><Crosshair size={12}/> Zero</button>
      <button onClick={()=>update([],0)} disabled={!hadCuts}>Clear</button>
    </div>
    <div className="daw-slicer-wave" ref={plot} onContextMenu={e=>e.preventDefault()}
      onPointerDown={e=>{
        if(e.button!==0)return
        stop()
        const at=step(e.clientX)
        select(steps.filter(s=>s<=at).length)
      }}
      onDoubleClick={e=>{
        if(steps.length>=cutLimit)return
        const t=nearest(step(e.clientX))
        update([...steps,t],1+steps.filter(s=>s<t).length)
      }}>
      <div className="daw-slicer-region" style={area(pieces[active]!)}/>
      <svg viewBox={'0 0 '+length+' 100'} aria-hidden="true" preserveAspectRatio="none"><path d={path}/></svg>
      {steps.map((t,i)=><button type="button" key={i} title={'Cut '+(i+1)+' · Drag to move · Right-click to delete'}
        aria-label={'Cut '+(i+1)} className="daw-slice-pin" style={{left:position(t)}} aria-pressed={i+1===index}
        onPointerDown={e=>adjust(e,i)} onDoubleClick={e=>e.stopPropagation()}
        onContextMenu={e=>{e.preventDefault();remove(i)}}/>)}
      {cursor!==undefined&&<i style={{left:position(cursor)}}/>}
    </div>
    <div className="daw-slicer-row">
      <button title="Previous slice" onClick={()=>{stop();select(index-1)}} disabled={!index}><ChevronLeft size={13}/></button>
      <button title="Next slice" onClick={()=>{stop();select(index+1)}} disabled={index===pieces.length-1}><ChevronRight size={13}/></button>
      <output>Slice {active+1} / {pieces.length} · {seconds.toFixed(3)} s</output>
      <button title="Space" disabled={seconds<=0} onClick={()=>audition()}>
        {playing?<Square size={12}/>:<Play size={12}/>} {playing?'Stop':'Play slice'}</button>
      <button title="Shift+Space" disabled={!!playing} onClick={()=>audition(true)}>Preview all</button>
    </div>
    <p role="status">{error||(analysis&&(!source||pending)?'Detecting attacks…':
      steps.length===cutLimit?'Showing the first 127 cuts. Reduce sensitivity for fewer slices.':
      'Double-click to add a cut · Drag to move · Right-click to remove · Shift-drag for fine control')}</p>
    <footer><span>{typeof change==='string'?change:'Linked slices keep the source, gain and outer fades.'}</span>
      <button onClick={close}>Cancel</button>
      <button className="daw-note-apply" disabled={typeof change==='string'||pending} onClick={apply}>
        Slice into {pieces.length}
      </button>
    </footer>
  </dialog>
}
