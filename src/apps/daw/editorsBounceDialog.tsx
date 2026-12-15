import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ArrowRight, AudioLines, X } from 'lucide-react'
import { bounceDefaults, planBounce, planPatternPrint, type BouncePlan, type BounceSettings, type BounceTarget } from './editorsBounce'
import { beatLabel } from './editorsTimeline'
import type { TimeRange } from './audioPlan'
import type { Project } from './model'
import './editorsBounce.css'

type Props={
  project:Project;range?:TimeRange;target:BounceTarget;initial:BounceSettings['format']
  accept:(plan:BouncePlan)=>void;close:()=>void
}
export function BounceDialog({project,range,target,initial,accept,close}:Props) {
  const ref=useRef<HTMLDialogElement>(null)
  const [s,set]=useState(()=>({...bounceDefaults(),format:initial,from:target.from,separate:target.separate}))
  const title=target.patterns?'Render as audio clip':'Consolidate Playlist'
  const {format}=s
  const change=(patch:Partial<typeof format>)=>set({...s,format:{...format,...patch}})
  const plan=useMemo(()=>target.patterns?planPatternPrint(project,target.ids,format):planBounce(project,target.ids,s,range),[project,target,s,range])
  const mixed=useMemo(()=>new Set(project.clips.filter(c=>target.ids.has(c.id)).map(c=>c.track)).size>1,[target,project])
  const solo=project.channels.some(c=>c.solo)||project.inserts.some(c=>c.solo)
  useLayoutEffect(()=>{
    const dialog=ref.current!
    dialog.showModal()
    return ()=>dialog.close()
  },[])
  function flag(label:string,on:boolean,toggle:()=>void,disabled=false) {
    return <button type="button" className="daw-note-flag" aria-pressed={on} disabled={disabled} onClick={toggle}>{label}</button>
  }
  return <dialog ref={ref} className="daw-note-dialog daw-bounce" aria-label={title} onCancel={close}
    onPointerDown={e=>e.stopPropagation()} onKeyDown={e=>e.stopPropagation()}>
    <header><AudioLines size={15}/><b>{title}</b><button aria-label="Close" onClick={close}><X size={14}/></button></header>
    <div className="daw-bounce-body">
      <div className="daw-bounce-settings">
        {!target.patterns&&<label>Render from
          <select aria-label="Render from" value={s.from} onChange={e=>set({...s,from:e.target.value as BounceSettings['from']})}>
            <option value="track">First clip</option>
            <option value="song">Song start</option>
            <option value="range" disabled={!range}>Time selection</option>
          </select>
        </label>}
        <label>Tail
          <select aria-label="Tail" value={format.tail} onChange={e=>change({tail:e.target.value as typeof format.tail})}>
            <option value="cut">Cut remainder</option>
            <option value="leave">Leave 5 s</option>
            <option value="wrap">Wrap remainder</option>
          </select>
        </label>
        <label>Stereo WAV
          <select aria-label="Sample rate" value={format.rate} onChange={e=>change({rate:+e.target.value})}>
            {[44100,48000,88200,96000].map(rate=><option key={rate} value={rate}>{rate/1000} kHz</option>)}
          </select>
          <select aria-label="Bit depth" value={format.bits} onChange={e=>change({bits:+e.target.value as typeof format.bits})}>
            <option value="16">16-bit</option><option value="24">24-bit</option><option value="32">32-bit float</option>
          </select>
        </label>
        <div className="daw-note-pair">
          {flag('Insert effects',!format.bypass,()=>change({bypass:!format.bypass}))}
          {flag('Normalize',format.normalize,()=>change({normalize:!format.normalize}))}
        </div>
        {target.patterns?<small>Creates a new sample for each pattern in the picker. The Playlist stays unchanged.</small>:<div className="daw-note-pair">
          {flag('One file per track',s.separate||!mixed,()=>set({...s,separate:!s.separate}),!mixed)}
          {flag('Mute source clips',s.mute,()=>set({...s,mute:!s.mute}))}
        </div>}
      </div>
      <div className="daw-bounce-output">
        <b>Audio clips <ArrowRight size={13}/> Master</b>
        {typeof plan==='string'?<p role="alert">{plan}</p>:<>
          <ul>{plan.jobs.map(j=><li key={j.track} title={j.name}>
            <span style={{backgroundColor:j.color}}/>
            <div>{j.name}<small>{target.patterns?'Audio clip picker':`Track ${j.track+1} · ${j.clips.length} clip${j.clips.length===1?'':'s'} · ${beatLabel(project,j.area.start)}`}</small></div>
            <output>{j.seconds.toFixed(2)} s</output>
          </li>)}</ul>
          <small>Master effects stay live. {target.patterns?'Playlist automation is excluded.':'Muted tracks and clips are excluded.'}</small>
          {solo&&<small role="alert">Solo is active. Only soloed signals render, and the new clips may be silent until you clear solo.</small>}
          {!target.patterns&&!s.mute&&<small role="alert">Source clips will play alongside the render.</small>}
        </>}
      </div>
    </div>
    <footer>
      <span>{typeof plan!=='string'&&plan.jobs.length+' WAV · '+(plan.size/1048576).toFixed(2)+' MiB'}</span>
      <button onClick={close}>Cancel</button>
      <button className="daw-note-apply" disabled={typeof plan==='string'} onClick={()=>typeof plan!=='string'&&accept(plan)}>
        {target.patterns?'Render':'Consolidate'}
      </button>
    </footer>
  </dialog>
}
