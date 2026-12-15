import { useLayoutEffect, useRef, useState } from 'react'
import { AudioWaveform, X } from 'lucide-react'
import { stepsPerBeat, stepsPerBar, type Automation, type AutomationLfo, type Project } from './model'
import { clipLfo, clipLfoOscillator, clipLfoRate, clipLfoSpeed, copyClipLfo } from './automationLfo'
import { valueAt } from './curve'
import { AutomationGraph } from './editorsAutomationGraph'
import { defaultTension, shapeLabels, shapes, type Shape } from './editorsCurves'
import type { Edit } from './project'
import './automationLfo.css'

type Props={lane:Automation;project:Project;edit:Edit;close:()=>void}
const fields=[
  ['amount','Amount',0,128],['speed','Speed',0,65536],['curve','Tension',-128,128],
  ['skew','Skew',-128,128],['pulse','Pulse width',-128,128],
] as const
const percent=(n:number)=>Number((100*n).toFixed(1))+'%'

export function AutomationLfoDialog({lane,project,edit,close}:Props) {
  const ref=useRef<HTMLDialogElement>(null)
  const box=useRef<HTMLDivElement>(null)
  const [width,resize]=useState(390)
  const [id,pick]=useState('')
  const [axis,select]=useState<'points'|'speedLink'|'amountLink'>('points')
  const [changes,update]=useState<Map<string,AutomationLfo>>(()=>new Map())
  const [shape,pencil]=useState<Shape>('linear')
  const source=lane.clips?.find(clip=>clip.id===id&&clip.points)
  const points=source?.points??lane.points
  const lfo=changes.get(id)??(source?source.lfo:lane.lfo)??clipLfo()
  const change=(fields:Partial<AutomationLfo>)=>update(prev=>new Map(prev).set(id,{...lfo,...fields}))
  const beat=stepsPerBeat(project)
  const length=Math.max(points.at(-1)?.step||source?.length||stepsPerBar(project),lfo.points.at(-1)?.step??0,
    lfo.speedLink?.at(-1)?.step??0,lfo.amountLink?.at(-1)?.step??0)
  const osc=clipLfoOscillator(lfo,beat,project.ppq)
  const base=axis==='points'?1:axis==='amountLink'?.5+lfo.amount/256:Math.max(0,(lfo.speed-512)/65024)
  const curve=lfo[axis]??[{step:0,value:base}]
  const name=axis==='points'?'LFO depth':axis==='amountLink'?'LFO amount':'LFO speed'
  const linked=(field:string)=>field==='speed'?!!lfo.speedLink:field==='amount'&&!!lfo.amountLink
  const path=(modulated:boolean)=>Array.from({length:501},(_,i)=>{
    const step=length*i/500
    const y=modulated?osc.value(points,step):valueAt(points,step)
    return (i?'L':'M')+i+' '+(86-y*82).toFixed(2)
  }).join('')
  useLayoutEffect(()=>{
    const dialog=ref.current!,area=box.current!
    dialog.showModal()
    const observer=new ResizeObserver(()=>resize(Math.max(1,area.clientWidth)))
    observer.observe(area)
    return ()=>{observer.disconnect();dialog.close()}
  },[])
  const overflow=[...changes.values()].some(l=>[l.points,l.amountLink,l.speedLink].some(
    c=>c&&(c.length>50000||c.some(q=>q.step>1_000_000))))
  const submit=()=>{
    const pending=changes.size?changes:new Map<string,AutomationLfo>().set(id,lfo)
    edit(d=>{
      const row=d.automation.find(a=>a.id===lane.id)
      if(!row)return
      for(const [key,value] of pending){
        if(!key)row.lfo=copyClipLfo(value)
        else {
          const clip=row.clips?.find(c=>c.id===key&&c.points)
          if(clip)clip.lfo=copyClipLfo(value)
        }
      }
    })
    close()
  }
  return <dialog ref={ref} className="daw-clip-mod" aria-label="Automation clip LFO"
      onCancel={e=>{e.preventDefault();close()}} onKeyDown={e=>e.stopPropagation()} onContextMenu={e=>e.preventDefault()}
      onPointerDown={e=>e.stopPropagation()} onDoubleClick={e=>e.stopPropagation()}>
    <header><AudioWaveform size={16}/>Clip LFO
      <select aria-label="LFO source" value={id} onChange={e=>pick(e.target.value)}>
        <option value="">{lane.clips?'Shared curve · '+lane.clips.filter(c=>!c.points).length+' clips':'Continuous lane'}</option>
        {lane.clips?.map(c=>c.points?<option key={c.id} value={c.id}>Unique · Track {c.track+1} · Beat {1+Number((c.start/beat).toFixed(3))}</option>:null)}
      </select>
      <button title="Close LFO" onClick={close}><X size={14}/></button>
    </header>
    <main>
      <svg className="mod-view" role="img" aria-label="Modulated level" viewBox="0 0 500 90" preserveAspectRatio="none">
        <path d="M0 45H500 M125 0V90 M250 0V90 M375 0V90" stroke="#44555f"/>
        <path d={path(false)} stroke="#8297a4" strokeDasharray="4 3"/>
        <path d={path(true)} stroke="#ace3b6" strokeWidth="1.8"/>
      </svg>
      <div className="mod-actions">
        <label><input type="checkbox" checked={lfo.enabled} onChange={e=>change({enabled:e.target.checked})}/>Enabled</label>
        <label><input type="checkbox" checked={lfo.additive} onChange={e=>change({additive:e.target.checked})}/>Add to level</label>
        <span>{lfo.speedLink?'Variable speed':Number(clipLfoRate(lfo.speed).toFixed(4))+' cycles / beat'}</span>
      </div>
      {fields.map(([field,title,min,max])=><label className="mod-parameter" key={field}>
        {title}
        <input type="range" aria-label={'LFO '+title} min={min} max={max} value={lfo[field]} disabled={linked(field)}
          onDoubleClick={()=>change({[field]:clipLfo()[field]})} onChange={e=>change({[field]:+e.target.value})}/>
        {linked(field)?<button onClick={()=>select(field==='speed'?'speedLink':'amountLink')}>Linked</button>:
          <output>{field==='speed'?lfo.speed:percent(lfo[field]/128)}</output>}
      </label>)}
      <div className="mod-actions">Cycles / beat
        {[.125,.25,.5,1,2,4,8,16].map((n,i)=><button key={n} disabled={!!lfo.speedLink} aria-pressed={!lfo.speedLink&&clipLfoSpeed(n)===lfo.speed} onClick={()=>change({speed:clipLfoSpeed(n)})}>
          {['⅛','¼','½'][i]??n}</button>)}
      </div>
      <div className="mod-actions">
        <select aria-label="LFO automation curve" value={axis} onChange={e=>select(e.target.value as typeof axis)}>
          <option value="points">Depth</option>
          <option value="amountLink">Amount</option>
          <option value="speedLink">Speed</option>
        </select>
        <select aria-label="New depth segment" value={shape} onChange={e=>pencil(e.target.value as Shape)}>
          {shapes.map(s=><option value={s} key={s}>{shapeLabels[s]}</option>)}
        </select>
        {axis==='points'?<>
          <button onClick={()=>change({points:[{step:0,value:.5,shape,tension:defaultTension(shape)},{step:length,value:1}]})}>Fade in</button>
          <button onClick={()=>change({points:[{step:0,value:1}]})}>Full</button>
        </>:<button onClick={()=>change({[axis]:lfo[axis]?undefined:curve})}>{lfo[axis]?'Unlink':'Link'}</button>}
        <span>{curve.length} pts</span>
      </div>
      <div ref={box} className="depth-editor">
        <AutomationGraph key={id+axis} points={curve} x={0} width={width} px={width/length} height={74} headX={-20}
          baseline={base} center={axis!=='speedLink'} inlineEdit compact={false} snap={0} name={name} focus={()=>{}} shape={shape} tool="point"
          write={points=>{if(points.length&&points.length<=50000)change({[axis]:points})}}/>
      </div>
      <small>{axis==='points'?'Center is silent. Draw above for normal modulation or below for inverted modulation.':
        axis==='speedLink'?'Draw to link speed, up to 16 cycles per beat. Unlink to use a fixed speed.':
        'Draw to link amount. Center is silent. Drawing below center inverts the LFO.'}</small>
      {(lfo.min!==0||lfo.max!==1)&&<div className="mod-actions">Output {percent(lfo.min)} to {percent(lfo.max)}
        <button onClick={()=>change({min:0,max:1})}>Reset range</button>
      </div>}
      <footer><button onClick={()=>change({...clipLfo(),amountLink:undefined,speedLink:undefined})}>Reset</button><span/>
        <button onClick={close}>Cancel</button><button disabled={overflow} onClick={submit}>Apply LFO</button>
      </footer>
    </main>
  </dialog>
}
