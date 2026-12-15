import { useState } from 'react'
import { Check, Save, Trash2, Undo2, X } from 'lucide-react'
import { snapModes, triggerModes } from './editorsArticulate'
import { orders, type Settings } from './editorsCompose'
import { grooves, pulses } from './editorsGuide'
import { expression } from './editorsParameters'
import { motion } from './editorsRiff'
import { clocks, orientations, rates, templates, timeModes } from './editorsTemplate'
import { scaleNames } from './editorsTools'
import { waves } from './editorsLfo'

const choices:Partial<Record<keyof Settings,readonly string[]>>={
  timeMode:timeModes,clock:clocks,flipPattern:orientations,flipRange:orientations,template:templates,
  control:Object.keys(expression),groove:grooves,pulse:pulses,order:orders,
  motion,triggerMode:triggerModes,rounding:snapModes,wave:waves,
}
const bounds:Partial<Record<keyof Settings,[number,number,boolean?]>>={
  seed:[0,4294967295],levelSeed:[0,4294967295],root:[0,11],octave:[1,8],range:[3,36],
  interval:[1/96,512,true],chordTime:[1/96,1024,true],voices:[2,5],inversion:[0,3],
  octaves:[1,4],repeats:[1,8],rotation:[0,12],spread:[-2,2,true],endSpread:[-1,1,true],
  swing:[0,67],density:[1,100],accent:[0,100],duration:[0,100],strength:[0,100],sensitivity:[0,100],
  gate:[5,200],timing:[0,.5,true],levels:[-100,150],transpose:[-48,48],milliseconds:[0,250],
  gapMs:[0,150],gridCount:[2,64],drop:[0,16],minimum:[0,.5,true],gain:[0,200],triggerLength:[.02,4,true],
  trigger:[0,127],low:[0,127],high:[0,127],timeMult:[.125,4,true],
  levelA:[0,100],levelB:[0,100],depthA:[0,100],depthB:[0,100],phase:[0,360],
  periodA:[1/96,4096,true],periodB:[1/96,4096,true],
}

// Presets contain musical controls only. Leave the destination, project
// tempo, meter, note group and reference pattern in the current session.
const local=new Set<keyof Settings>(['tool','bpm','bar','beat','color'])
type Preset={name:string;settings:Settings}
export function recall(defaults:Settings,raw:unknown) {
  const next={...defaults}
  if(!raw||typeof raw!=='object')return next
  for(const key of Object.keys(defaults) as (keyof Settings)[]) {
    if(local.has(key)||!Object.hasOwn(raw,key))continue
    const v=(raw as Record<string,unknown>)[key]
    if(typeof v!==typeof defaults[key])continue
    if(typeof v==='number') {
      const [min,max,float]=bounds[key]??[-100,100]
      if(!(v>=min&&v<=max)||(!float&&!Number.isInteger(v)))continue
      if(key==='spread'&&defaults.tool!=='Strum'&&v<0)continue
      if(key==='timeMult'&&!rates.some(x=>x===v))continue
    } else if(typeof v==='string') {
      if(!(key==='scale'?scaleNames():choices[key])?.includes(v))continue
    } else if(typeof v!=='boolean') {
      if(key!=='progression'||!Array.isArray(v)||v.length!==4||!v.every(x=>Number.isInteger(x)&&x>=0&&x<7))continue
    }
    Object.assign(next,{[key]:v})
  }
  if(next.low>next.high)[next.high,next.low]=[next.low,next.high]
  return next
}
function load(key:string):Preset[] {
  try {
    const all=JSON.parse(localStorage.getItem(key)??'[]')
    if(Array.isArray(all))return all.filter(p=>p&&typeof p.name==='string'&&p.name.length<=48&&p.settings).slice(0,64)
  } catch { /* Private windows may have no origin storage. */ }
  return []
}

export function ToolPresets({s,defaults,update}:{s:Settings;defaults:()=>Settings;update:(next:Settings)=>void}) {
  const key='orion.piano.preset.v1.'+s.tool
  const [presets,set]=useState(()=>load(key))
  const [selected,choose]=useState('')
  const [removed,undo]=useState<Preset>()
  const [input,prompt]=useState<string>()
  const [error,fail]=useState('')
  function store(next:Preset[],name:string) {
    try {
      localStorage.setItem(key,JSON.stringify(next))
      set(next);choose(name);fail('');prompt(undefined)
      return true
    } catch {
      fail('Preset storage is unavailable.')
      return false
    }
  }
  const name=input?.trim()
  if(input!==undefined)return <div className="daw-note-presets">
    <input autoFocus aria-label="Preset name" placeholder="Preset name" maxLength={48} value={input}
      onFocus={e=>e.target.select()} onChange={e=>prompt(e.target.value)}
      onKeyDown={e=>{
        e.stopPropagation()
        if(e.key==='Enter')e.currentTarget.nextElementSibling instanceof HTMLButtonElement&&e.currentTarget.nextElementSibling.click()
        else if(e.key==='Escape')prompt(undefined)
        else return
        e.preventDefault()
      }}/>
    <button title="Save preset" disabled={!name} onClick={()=>{
      if(name&&store([{name,settings:s},...presets.filter(p=>p.name!==name)],name))undo(undefined)
    }}><Check size={12}/>{presets.some(p=>p.name===name)?'Replace':'Save'}</button>
    <button title="Cancel preset" onClick={()=>prompt(undefined)}><X size={12}/></button>
    {error&&<small role="alert">{error}</small>}
  </div>
  return <div className="daw-note-presets">
    <select aria-label="Tool preset" value={selected} onChange={e=>{
      const name=e.target.value
      choose(name)
      update(recall(defaults(),presets.find(p=>p.name===name)?.settings))
    }}>
      <option value="">Default</option>
      {presets.map(p=><option key={p.name}>{p.name}</option>)}
    </select>
    <button title="Save tool preset" disabled={presets.length>=64&&!selected} onClick={()=>prompt(selected)}><Save size={13}/></button>
    {removed?<button title="Restore removed preset" onClick={()=>{
      if(store([removed,...presets],removed.name))undo(undefined)
    }}><Undo2 size={13}/></button>:
      <button title="Remove preset" disabled={!selected} onClick={()=>{
        if(store(presets.filter(p=>p.name!==selected),''))undo(presets.find(p=>p.name===selected))
      }}><Trash2 size={13}/></button>}
    {error&&<small role="alert">{error}</small>}
  </div>
}
