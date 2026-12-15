import { useLayoutEffect, useMemo, useRef, useState, type MouseEvent } from 'react'
import { ChevronDown, RotateCcw, SlidersVertical, X } from 'lucide-react'
import { Knob, usePopup } from './controls'
import { clamp, type Note } from './model'
import { expression, groupNumber, propertyLevel, propertyText, type Flag, type Parameter } from './editorsParameters'
import type { MeterMap } from './editorsMeter'
import { useAppearance } from './editorsAppearance'
import { ink } from './editorsPalette'
import { noteName } from './editorsTimeline'
import './editorsProperties.css'

const fields=Object.keys(expression) as Parameter[]
export function Articulation({type}:{type:Flag}) {
  return <svg className={'daw-note-symbol '+type} viewBox="0 0 14 12" width="14" height="12" aria-hidden="true">
    {type==='slide'?<path d="M1 10.5L12.5 1.5V10.5Z" fill="currentColor"/>:
      <path d="M1 10H3C9 10 4 2 10 2H13M11 6H13V9" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round"/>}
  </svg>
}

type LaunchProps={
  color:number;flag?:Flag;choose:(color:number)=>void;toggle:(flag:Flag)=>void
  apply:(color:number)=>void;select:(color:number)=>void;selected:boolean
  customize:()=>void
}
export function NoteLaunch({color,flag,choose,toggle,apply,select,selected,customize}:LaunchProps) {
  const {menu}=usePopup()
  const {notes:colors}=useAppearance()
  function palette(e:MouseEvent,paint=false) {
    menu(e,[
      {text:'Apply color to selection',hint:'⌥C',disabled:!selected,run:()=>apply(color)},
      {text:'Select by color',hint:'⇧C',run:()=>select(color)},
      {text:'Edit palette…',run:customize},null,
      ...colors.map((swatch,i)=>({
        text:'Color '+(i+1),color:swatch,checked:i===color,
        run:()=>{choose(i);if(paint&&selected)apply(i)},
      })),
    ])
  }
  return <div className="daw-ed-launch">
    <button aria-label="Note color" title="Note color · Right-click to recolor selection" style={{background:colors[color],color:ink(colors[color]!)}}
      onClick={e=>palette(e)} onContextMenu={e=>palette(e,true)}>{color+1}<ChevronDown size={10}/></button>
    <button aria-label="Slide (S)" title="Slide (S)" aria-pressed={flag==='slide'} onClick={()=>toggle('slide')}>
      <Articulation type="slide"/>
    </button>
    <button aria-label="Portamento (O)" title="Portamento (O)" aria-pressed={flag==='portamento'} onClick={()=>toggle('portamento')}>
      <Articulation type="portamento"/>
    </button>
  </div>
}

type NumberFieldProps={name:string;value:number|undefined;min:number;max:number;step:number;change:(n:number)=>void}
function NumberField({name,value,min,max,step,change}:NumberFieldProps) {
  const [editing,set]=useState<string>()
  return <input aria-label={name} type="number" placeholder={value===undefined?'Mixed':undefined} value={editing??(value===undefined?'':Number(value.toFixed(6)))}
    min={min} max={max} step={step} onBlur={()=>set(undefined)}
    onChange={e=>{
      set(e.target.value)
      const n=e.target.valueAsNumber
      if(Number.isFinite(n))change(clamp(step===1?Math.round(n):n,min,max))
    }}/>
}

type Props={notes:Note[];meter:MeterMap;accept:(patch:Partial<Note>,offset:number)=>void;close:()=>void}
export function NoteProperties({notes,meter,accept,close}:Props) {
  const {notes:colors}=useAppearance()
  const ref=useRef<HTMLDialogElement>(null)
  const [patch,setPatch]=useState<Partial<Note>>({})
  const note={...notes[0]!,...patch}
  const [ticks,showTicks]=useState(false)
  const [offset,shift]=useState(0)
  const timing=useMemo(()=>{
    let first=Infinity,last=0,end=0,same=true
    for(const n of notes) {
      first=Math.min(first,n.start)
      last=Math.max(last,n.start)
      end=Math.max(end,n.start+n.length)
      if(n.length!==notes[0]!.length)same=false
    }
    return {first,last,end,same}
  },[notes])
  const unit=ticks?meter.ticksPerStep:1
  const display=(steps:number)=>steps*unit
  const single=notes.length===1
  const start=single?note.start:timing.first+offset
  const end=single?note.start+note.length:offset+(patch.length===undefined?timing.end:timing.last+patch.length)
  const change=(changes:Partial<Note>)=>setPatch(prev=>({...prev,...changes}))
  const mixed=useMemo(()=>{
    const initial=notes[0]!
    const keys=[...fields,'slide','portamento','muted','color'] as const
    return new Set(keys.filter(key=>{
      const fallback=key==='color'?0:key==='slide'||key==='portamento'||key==='muted'?false:expression[key].default
      return notes.some(n=>(n[key]??fallback)!==(initial[key]??fallback))
    }))
  },[notes])
  const common=(key:Parameter|Flag|'muted'|'color')=>key in patch||!mixed.has(key)
  useLayoutEffect(()=>{
    const dialog=ref.current!
    dialog.showModal()
    return ()=>dialog.close()
  },[])
  const reset=()=>{
    const defaults:Partial<Note>={slide:false,portamento:false,color:0}
    for(const key of fields)defaults[key]=expression[key].default
    change(defaults)
  }
  return <dialog ref={ref} aria-label="Note properties" className="daw-note-props"
    onCancel={e=>{e.preventDefault();close()}} onKeyDown={e=>e.stopPropagation()}>
    <form onSubmit={e=>{e.preventDefault();accept(patch,offset)}} noValidate>
      <header>
        <SlidersVertical size={14}/><b>Note properties</b>
        <span>{notes.length===1?noteName(note.pitch):notes.length+' notes'}</span>
        <button type="button" title="Close" onClick={close}><X size={14}/></button>
      </header>
      <section>
        <div className="dnp-row">
          <b>Color {common('color')?groupNumber(note):'· Mixed'}</b>
          {(['slide','portamento'] as const).map(type=><button type="button" key={type}
            aria-pressed={common(type)?!!note[type]:'mixed'} onClick={()=>change({[type]:!note[type]})}>
            <Articulation type={type}/>{type==='slide'?'Slide':'Portamento'}
          </button>)}
          <button type="button" aria-pressed={common('muted')?!!note.muted:'mixed'}
            onClick={()=>change({muted:!note.muted})}>Mute</button>
        </div>
        <div className="dnp-colors">
          {colors.map((color,i)=><button type="button" key={i} aria-label={'Color '+(i+1)}
            title={'Color '+(i+1)} style={{background:color}} aria-pressed={common('color')&&i===(note.color??0)}
            onClick={()=>change({color:i})}/>)}
        </div>
        <div className="dnp-dials">
          {fields.map(key=>{
            const {label,min,max,default:initial}=expression[key]
            const scale=key==='fine'?1:100
            const value=note[key]??initial
            const set=(v:number)=>change({[key]:v})
            return <div key={key}>
              <span>{label}</span>
              <Knob title={label} value={value} min={min} max={max} reset={initial} set={set} size={32}
                step={key==='fine'?1:.01} display={()=>propertyText(key,propertyLevel(note,key))}/>
              <NumberField name={label+(key==='fine'?' cents':' percent')} value={value*scale} min={min*scale} max={max*scale}
                step={1} change={v=>set(v/scale)}/>
              <small>{common(key)?key==='fine'?'cents':'%':'mixed'}</small>
            </div>
          })}
        </div>
        <div className="dnp-row dnp-time">
          {single&&<label>Key
            <select value={note.pitch} aria-label="Note key" onChange={e=>change({pitch:+e.target.value})}>
              {Array.from({length:128},(_,i)=><option key={i} value={127-i}>{noteName(127-i)}</option>)}
            </select>
          </label>}
          <label>{single?'Start':'Shift'}
            <NumberField key={ticks?'startTicks':'startSteps'} name={single?ticks?'Start tick':'Start step':ticks?'Shift ticks':'Shift steps'}
              value={display(single?start:offset)} min={single?0:ticks?Math.ceil(-timing.first*unit):-timing.first}
              max={(1_000_000-(single?0:timing.last))*unit} step={ticks?1:1/meter.ticksPerStep}
              change={v=>single?change({start:v/unit}):shift(clamp(v/unit,-timing.first,1_000_000-timing.last))}/>
          </label>
          <label>{single?'Length':'Set length'}
            <NumberField key={ticks?'lengthTicks':'lengthSteps'} name={ticks?'Length ticks':'Note length'}
              value={timing.same||patch.length!==undefined?display(note.length):undefined}
              min={ticks?1:1e-7} max={1_000_000*unit} step={ticks?1:1/meter.ticksPerStep}
              change={v=>change({length:v/unit})}/>
          </label>
          <select aria-label="Timing units" value={ticks?'Ticks':'Steps'} onChange={e=>showTicks(e.target.value==='Ticks')}>
            <option>Steps</option><option>Ticks</option>
          </select>
        </div>
        <div className="dnp-position">
          <span title="Bar, beat and tick">{meter.label(start)} – {meter.label(end)}</span>
          <span>{meter.ticksPerStep*4} PPQ</span>
        </div>
        {!single&&<p>Shift moves the selection together. Set length replaces every selected duration.</p>}
      </section>
      <footer>
        <button type="button" onClick={reset}><RotateCcw size={13}/> Reset expression</button>
        <button type="button" onClick={close}>Cancel</button>
        <button type="submit">Accept</button>
      </footer>
    </form>
  </dialog>
}
