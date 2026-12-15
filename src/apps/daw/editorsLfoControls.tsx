import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { AudioWaveform, RotateCcw, X } from 'lucide-react'
import type { TimeRange } from './audioPlan'
import { activePlacement } from './automationClips'
import { matches, targets, type Target } from './automation'
import { pointCount } from './editorsPlacement'
import { rhythmsFor } from './editorsCompose'
import { lfo, lfoPoints, localWindow, oscillator, replaceWindow, waves, type Oscillator } from './editorsLfo'
import { stepsPerBar, stepsPerBeat, uid, type AutomationPlacement, type Project } from './model'
import type { EditorProps } from './Editors'
import './editorsDialog.css'

type SettingsProps={s:Oscillator;change:(patch:Partial<Oscillator>)=>void;project:Pick<Project,'signature'>;length:number}
export function LfoControls({s,change,project,length}:SettingsProps) {
  const bar=stepsPerBar(project),beat=stepsPerBeat(project)
  const durations=new Map(rhythmsFor(project))
  for(const [time,name] of [[beat/8,'⅛ beat'],[beat*1.5,'1½ beats'],[bar*2,'2 bars'],[bar*4,'4 bars'],[bar*8,'8 bars']] as const)
    if(!durations.has(time))durations.set(time,name)
  for(const value of [s.periodA,s.periodB])if(!durations.has(value))durations.set(value,value.toFixed(2)+' stp')
  const periods=[...durations].sort((a,b)=>a[0]-b[0])
  function range(label:string,key:'levelA'|'levelB'|'depthA'|'depthB'|'phase',max=100) {
    return <label className="daw-note-range">{label}
      <input type="range" aria-label={label} min={0} max={max} value={s[key]}
        onChange={e=>change({[key]:+e.target.value})}
        onDoubleClick={()=>change({[key]:oscillator(project)[key]})}/>
      <output>{s[key]}{key==='phase'?'°':'%'}</output>
    </label>
  }
  function period(label:string,key:'periodA'|'periodB') {
    return <label>{label}
      <select value={s[key]} aria-label={label} onChange={e=>change({[key]:+e.target.value})}>
        {periods.map(([time,name])=><option key={time} value={time}>{name}</option>)}
      </select>
    </label>
  }
  const osc=lfo(s,length)
  const shown=Math.min(1,16/osc.cycles)
  return <>
    <label>Shape
      <select aria-label="LFO shape" value={s.wave} onChange={e=>change({wave:e.target.value as Oscillator['wave']})}>
        {waves.map(w=><option key={w}>{w}</option>)}
      </select>
    </label>
    <svg className="daw-art-mapping" viewBox="0 0 280 52" preserveAspectRatio="none" role="img"
      aria-label={s.wave+' LFO preview'}><title>{shown===1?'Full range':'First 16 cycles'}</title>
      <path d="M0 26 H280"/>
      <polyline points={Array.from({length:561},(_,i)=>i/2+','+(51-50*osc.value(i/560*shown,undefined,i===560)).toFixed(2)).join(' ')}/>
    </svg>
    {range('Phase','phase',360)}
    {period('Start period','periodA')}
    {range('Start value','levelA')}
    {range('Start range','depthA')}
    <button className="daw-note-flag" aria-pressed={s.ramp} onClick={()=>change({ramp:!s.ramp})}>Sweep to end settings</button>
    {s.ramp&&<>
      {period('End period','periodB')}
      {range('End value','levelB')}
      {range('End range','depthB')}
    </>}
  </>
}

export type LfoTarget=Target&{placement?:string}
type Props=Pick<EditorProps,'project'|'range'|'step'|'edit'|'mode'>&{target:LfoTarget;close:()=>void}
export function AutomationLfo({project,target,range,step,mode,edit,close}:Props) {
  const ref=useRef<HTMLDialogElement>(null)
  const spec=useMemo(()=>targets(project,target.insert).find(t=>t.target===target.target),[project,target])
  const lane=project.automation.find(a=>matches(a,target))
  const initial=spec?.initial??.5
  const defaults=()=>oscillator(project,initial)
  const [s,set]=useState(defaults)
  const [placement,choose]=useState<AutomationPlacement|undefined>(()=>{
    const clips=lane?.clips
    if(!clips?.length)return
    if(target.placement)return clips.find(c=>c.id===target.placement)
    return activePlacement(project,lane!,range?.start??(mode==='song'?step:0))??
      clips.find(c=>range&&localWindow(c,range))??clips[0]
  })
  const [unique,isolate]=useState(false)
  const shared=!!placement&&!placement.points&&(lane?.clips?.length??0)>1
  const bar=stepsPerBar(project)
  const span:TimeRange|undefined=placement?localWindow(placement,range):range??{start:0,end:bar}
  const length=span?span.end-span.start:bar
  const source=placement?.points??lane?.points
  const limit=useMemo(()=>Math.min(50000,1e6-pointCount(project)+(!unique||!shared?source?.length??0:0)),
    [project,source,unique,shared])
  const points=useMemo(()=>{
    if(!span||!spec||(!lane&&project.automation.length>=1024))return
    const next=lfoPoints(s,span)
    if(!next)return
    const row=lane?{...lane,points:source??[]}:{...target,id:'new',points:[]}
    const result=replaceWindow(project,row,span,next,initial)
    if(result.length<=limit)return result
  },[project,s,lane,source,span?.start,span?.end,limit,spec,initial])
  useLayoutEffect(()=>{
    const dialog=ref.current!
    dialog.showModal()
    return ()=>dialog.close()
  },[])
  function save() {
    if(!points)return
    edit(d=>{
      const row=d.automation.find(a=>matches(a,target))
      if(!row)d.automation.push({id:uid(),insert:target.insert,target:target.target,points})
      else if(placement&&(placement.points||unique&&shared)) {
        const item=row.clips?.find(c=>c.id===placement.id)
        if(item)item.points=points
      } else row.points=points
    })
    close()
  }
  return <dialog ref={ref} className="daw-note-dialog daw-lfo-dialog" aria-label="Automation LFO" onCancel={close}
    onPointerDown={e=>e.stopPropagation()} onKeyDown={e=>{
      e.stopPropagation()
      if(e.key==='Enter'&&!(e.target instanceof HTMLButtonElement)){e.preventDefault();save()}
    }}>
    <header><AudioWaveform size={15}/><b>LFO · {spec?.name}</b><button title="Close" onClick={close}><X size={15}/></button></header>
    <div className="daw-note-controls">
      {placement&&lane?.clips&&<label>Clip
        <select aria-label="Automation clip" value={placement.id} onChange={e=>{
          choose(lane.clips!.find(c=>c.id===e.target.value));isolate(false)
        }}>
          {lane.clips.map((c,i)=><option key={c.id} value={c.id}>{i+1} · Track {c.track+1} · Bar {+(1+c.start/bar).toFixed(2)}</option>)}
        </select>
      </label>}
      {shared&&<button className="daw-note-flag" aria-pressed={unique} onClick={()=>isolate(!unique)}>Make clip unique</button>}
      {shared&&!unique&&<small>Updates all copies linked to this source.</small>}
      <LfoControls s={s} change={patch=>set({...s,...patch})} project={project} length={length}/>
      {!points&&<small role="alert">{!span?'Select a clip inside the time range.':!spec?'Target unavailable.':
        'Too much automation data. Shorten the selection or choose a longer period.'}</small>}
    </div>
    <footer><button aria-label="Reset" title="Reset" onClick={()=>set(defaults())}><RotateCcw size={13}/></button>
      <span>{points?.length??0} points · {range?'Time selection':placement?'Clip':'First bar'}</span>
      <button onClick={close}>Cancel</button><button className="daw-note-apply" disabled={!points} onClick={save}>Accept</button>
    </footer>
  </dialog>
}
