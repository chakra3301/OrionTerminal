import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ArrowRight, Copy, X } from 'lucide-react'
import { cloneDefaults, planTrackClone, type CloneFlags, type ClonePlan } from './editorsClone'
import type { Project } from './model'
import './editorsBounce.css'

type Props={project:Project;selection:Set<number>;accept:(plan:ClonePlan)=>void;close:()=>void}
export function CloneDialog({project:p,selection,accept,close}:Props) {
  const dialog=useRef<HTMLDialogElement>(null)
  const [flags,change]=useState(()=>cloneDefaults(p,selection))
  const plan=useMemo(()=>planTrackClone(p,selection,flags),[p,selection,flags])
  useLayoutEffect(()=>{
    const node=dialog.current!
    node.showModal()
    return ()=>node.close()
  },[])
  const set=(key:keyof CloneFlags)=>{
    const on=!flags[key]
    const next={...flags,[key]:on}
    if(key==='mixer'&&on)next.audio=next.instruments=next.patterns=true
    if(key==='instruments'&&on)next.patterns=true
    if(key==='patterns'&&!on)next.instruments=false
    if(!next.audio||!next.instruments)next.mixer=false
    change(next)
  }
  function flag(key:keyof CloneFlags,label:string) {
    return <button type="button" className="daw-note-flag" aria-pressed={flags[key]} onClick={()=>set(key)}>{label}</button>
  }
  const title=selection.size>1?'Clone Playlist tracks':'Clone Playlist track'
  return <dialog ref={dialog} className="daw-note-dialog daw-bounce" aria-label={title} onCancel={close}
    onPointerDown={e=>e.stopPropagation()} onKeyDown={e=>e.stopPropagation()}>
    <header><Copy size={14}/><b>{title}</b><button aria-label="Close" onClick={close}><X size={14}/></button></header>
    <div className="daw-bounce-body">
      <div className="daw-bounce-settings">
        <div className="daw-note-pair">{flag('groups','Grouped tracks')}{flag('automation','Automation clips')}</div>
        <small>Create independent copies of</small>
        <div className="daw-note-pair">{flag('patterns','Patterns')}{flag('audio','Audio clips')}</div>
        <div className="daw-note-pair">{flag('instruments','Instruments')}{flag('mixer','Mixer & FX')}</div>
        <small>Unchecked sound sources stay linked. Repeated clips reuse one copy of each source.</small>
        {flags.mixer&&<>
          {flag('routing','Copy sends and sidechains')}
          <small>{flags.routing?'Copies share any return tracks outside the selection.':'Copies main outputs only. Reconnect sends and sidechains on the new inserts.'}</small>
        </>}
      </div>
      <div className="daw-bounce-output">
        <b>Playlist <ArrowRight size={13}/> New tracks</b>
        {typeof plan==='string'?<p role="alert">{plan}</p>:<>
          <ul>{plan.original.map((from,j)=>{
            const t=p.tracks?.[from],name=t?.name??'Track '+(from+1)
            return <li key={from} title={name}><span style={{background:t?.color??'#8fa1af'}}/><div>{name}</div>
              <output>→ {plan.destination[j]!+1}</output></li>
          })}</ul>
          <small>{plan.counts.patterns} new patterns · {plan.counts.channels} channels · {plan.counts.buses} inserts · {plan.counts.lanes} automation lanes</small>
          {plan.shared&&<small>Curves without a new destination still control the original parameter.</small>}
          {!!plan.linked&&!flags.mixer&&<small>Turn on Mixer & FX to preserve track mode on the copies.</small>}
          {!!plan.extraSends&&<small>Adds {plan.extraSends} zero-level {plan.extraSends===1?'send':'sends'} from existing tracks for sidechain input.</small>}
          {plan.native&&<small>Open the copied native effects to activate them.</small>}
        </>}
      </div>
    </div>
    <footer>
      <span>{typeof plan!=='string'&&plan.rows.size+' tracks · '+plan.clips.size+' clips'}</span>
      <button onClick={close}>Cancel</button>
      <button className="daw-note-apply" disabled={typeof plan==='string'} onClick={()=>typeof plan!=='string'&&accept(plan)}>Clone</button>
    </footer>
  </dialog>
}
