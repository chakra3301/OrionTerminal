import { Fragment, useState } from 'react'
import { ChevronLeft, ChevronRight, Volume2 } from 'lucide-react'
import { chTarget, matches } from './automation'
import { Knob, Tool, usePopup } from './controls'
import { noteName } from './editorsTimeline'
import { mixerLevel, type MixerControls } from './MixerLevel'
import { clamp, type Automation, type Channel } from './model'
import { canAddBeat } from './percussionSequence'
import type { Edit } from './project'
import {
  bassPreset, bassPresets, cloneTransistor, defaultBassTone, defaultPhrase, defaultTransistor,
  transistorNames, transistorTone, type BassPhrase, type TransistorPatch,
} from './transistor'
import { bassCutoff, bassPitch } from './transistorAudio'
import { transistorPattern } from './transistorSequence'
import './classic.css'
import './transistor.css'

type Props={
  channel:Channel; controls:MixerControls; lanes:Automation[]; edit:Edit
  preview:(channel:Channel,pitch?:number)=>void
  onPattern?:(id:string)=>void
}
const pages=['Synth','Tweaks','Drive','Delay','Reverb','Sequence']
const banks=Array.from({length:128},(_,i)=>i)
const keys=['pitch','gate','slide','accent'] as const
const percent=(x:number)=>Math.round(x*100)+'%'
const toneName=(p:TransistorPatch,i:number)=>p.tones[i]?.name||'Tone '+(i+1)
const switches=new Set([14,27,32,33])
const label=(index:number,x:number,engine:number)=>{
  if(index===0)return +bassPitch(x).toFixed(2)+' st'
  if(index===1)return x===1?'Saw':x===0?'Pulse':percent(x)+' saw'
  if(index===2)return Math.round(bassCutoff(x,engine))+' Hz'
  return percent(x)
}
const groups=[
  [[0,1,2,4],[5,6,7,8]],
  [[9,10,3,40],[11,12,13]],
  [[27,28,29],[30,31]],
  [[32,33,34,35],[36,37,38,39]],
  [[14,15,16,17,18,19],[20,21,22,23,24,25,26]],
]

export function TransistorPanel({channel:c,controls,lanes,edit,preview,onPattern}:Props) {
  const [page,show]=useState(0)
  const [step,select]=useState(0)
  const popup=usePopup()
  const p=c.transistor??defaultTransistor()
  const program=p.programs[p.selected]!
  const tone=transistorTone(p)
  const phrase=p.phrases[program.phrase]??defaultPhrase()
  const selected=Math.min(step,phrase.length-1)
  const change=(fn:(draft:TransistorPatch)=>void,group?:string)=>edit(draft=>{
    const ch=draft.channels.find(x=>x.id===c.id)
    if(ch?.voice==='transistor')fn(ch.transistor??=defaultTransistor())
  },group)
  const adjust=(fn:(draft:BassPhrase)=>void,group?:string)=>change(b=>fn(b.phrases[program.phrase]??=defaultPhrase()),group)
  const index=bassPresets.indexOf(tone.name)
  const assign=(n:number)=>{
    const patch=cloneTransistor(p)
    const preset=bassPreset((n+bassPresets.length)%bassPresets.length)
    patch.tones[program.tone]=preset
    change(draft=>draft.tones[program.tone]=preset)
    preview({...c,transistor:patch},p.sequencer?p.selected:60)
  }
  const send=()=>{
    const project=controls.project
    const pat=transistorPattern(p,c.id,(project?.patterns.length??0)+1)
    if(!pat.notes.length){popup.message('No active gates','Turn on a sequence step before sending it to the Piano roll.');return}
    if(project&&!canAddBeat(project,pat.notes.length)){popup.message('Pattern limit','Free space for the new pattern first.');return}
    edit(q=>{if(canAddBeat(q,pat.notes.length))q.patterns.push(pat)})
    onPattern?.(pat.id)
  }
  const setPitch=(pitch:number)=>{
    adjust(s=>s.steps[selected]!.pitch=clamp(pitch,0,127))
    if(!p.sequencer)preview(c,pitch)
  }
  const defaults=defaultBassTone()
  return <div className="dw-classic transistor">
    <header>
      <b>Transistor Bass</b>
      <Tool title="Previous tone" onClick={()=>assign(index<0?-1:index-1)}><ChevronLeft size={14}/></Tool>
      <select aria-label="Bass preset" value={index} onChange={e=>assign(+e.target.value)}>
        {index<0&&<option value={-1} disabled>{toneName(p,program.tone)}</option>}
        {bassPresets.map((s,i)=><option key={s} value={i}>{s}</option>)}
      </select>
      <Tool title="Next tone" onClick={()=>assign(index+1)}><ChevronRight size={14}/></Tool>
      <Tool title="Preview bass" onClick={()=>preview(c,p.sequencer?p.selected:60)}><Volume2 size={14}/></Tool>
    </header>
    <section className="dw-bass-bank">
      <span>Key</span>
      <select aria-label="Program" value={p.selected} onChange={e=>change(b=>b.selected=+e.target.value)}>
        {banks.map(i=><option key={i} value={i}>{noteName(i)} · {toneName(p,p.programs[i]!.tone)}</option>)}
      </select>
      <span>Tone</span>
      <select aria-label="Tone number" value={program.tone} onChange={e=>change(b=>b.programs[b.selected]!.tone=+e.target.value)}>
        {banks.map(i=><option key={i} value={i}>{i+1} · {toneName(p,i)}</option>)}
      </select>
      <span>Seq</span>
      <select aria-label="Sequence number" value={program.phrase} onChange={e=>change(b=>b.programs[b.selected]!.phrase=+e.target.value)}>
        {banks.map(i=><option key={i} value={i}>{i+1} {p.phrases[i]?.name}</option>)}
      </select>
      <button aria-pressed={p.sequencer} title="Switch between MIDI notes and sequence triggering"
        onClick={()=>change(b=>b.sequencer=!b.sequencer)}>{p.sequencer?'Seq on':'Seq off'}</button>
    </section>
    <nav>{pages.map((s,i)=><button key={i} aria-pressed={page===i} onClick={()=>show(i)}>{s}</button>)}</nav>
    {groups[page]?.map((indices,j)=><section key={j}>
      {indices.map(i=>{
        const target={insert:c.insert,target:chTarget(c.id,`acid${i}`)}
        const name=transistorNames[i]!
        const display=(x:number)=>label(i,x,p.engine)
        return <div key={i}>{mixerLevel(tone.values[i]!,lanes.find(a=>matches(a,target)),controls,value=>
          switches.has(i)?<button aria-pressed={value>=.5} onClick={()=>controls.change(target,value>=.5?0:1)}
            onContextMenu={e=>controls.menu(e,target)}>{name}</button>:
          <label><span>{name}</span><Knob value={value} title={'Bass '+name} size={28}
            set={(n,g)=>controls.change(target,n,g)} step={.001} menu={e=>controls.menu(e,target)}
            reset={defaults.values[i]!} display={display}/><output>{display(value)}</output></label>)}</div>
      })}
    </section>)}
    {page!==5?<section className="dw-bass-bank">
      <select className="dw-bass-engine" aria-label="Filter engine" value={p.engine}
        onChange={e=>change(b=>b.engine=+e.target.value)}>
        {['Legacy','Extended','Classic'].map((name,i)=><option key={i} value={i}>{name}</option>)}
      </select>
      <button title="Restore the stored tone" disabled={!tone.saved} onClick={()=>change(b=>{
        const t=b.tones[program.tone]!
        if(t.saved){t.values=t.saved;delete t.saved}
      })}>Read</button>
      <button title="Store current control values in this tone" onClick={()=>change(b=>{
        const t=b.tones[program.tone]??=defaultBassTone()
        t.saved=t.values.slice()
      })}>Write</button>
      <span className="dw-bass-detail">Orion synthesis · approximate</span>
    </section>:<>
      <section className="dw-bass-bank">
        <select aria-label="Sequence length" value={phrase.length} onChange={e=>adjust(s=>s.length=+e.target.value)}>
          {banks.slice(0,16).map(i=><option key={i} value={i+1}>{i+1} steps</option>)}
        </select>
        <span>Transpose</span><input aria-label="Transpose sequence" type="number" min="-127" max="127"
          value={program.transpose} onChange={e=>change(b=>b.programs[b.selected]!.transpose=clamp(Math.round(+e.target.value),-127,127))}/>
        {(['gate','swing'] as const).map(key=><Fragment key={key}>
          <span>{key==='gate'?'Gate':'Swing'}</span>
          <Knob size={21} value={phrase[key]} title={'Sequence '+key} step={.01} display={percent}
            set={(n,g)=>adjust(s=>s[key]=n,g)} reset={defaultPhrase()[key]}/>
        </Fragment>)}
      </section>
      <div className="dw-bass-grid">
        {keys.map(key=><Fragment key={key}>
          <b>{key[0]!.toUpperCase()+key.slice(1)}</b>
          {phrase.steps.map((s,i)=><button key={i} data-key={key} data-group={i%8<4}
            disabled={i>=phrase.length} aria-label={'Step '+(i+1)+' '+key} aria-pressed={key==='pitch'?selected===i:s[key]}
            onClick={()=>{
              select(i)
              if(key!=='pitch')adjust(q=>q.steps[i]![key]=!s[key])
              if(key==='pitch'&&!p.sequencer)preview(c,s.pitch)
            }}>{key==='pitch'?noteName(s.pitch):key==='gate'?i+1:s[key]?'●':'·'}</button>)}
        </Fragment>)}
      </div>
      <section className="dw-bass-bank">
        <span>Step {selected+1}</span>
        <select aria-label="Step pitch" value={phrase.steps[selected]!.pitch} onChange={e=>setPitch(+e.target.value)}>
          {banks.map(i=><option key={i} value={i}>{noteName(i)}</option>)}
        </select>
        <button title="Rotate steps left" onClick={()=>adjust(s=>s.steps.splice(s.length-1,0,s.steps.shift()!))}>◀</button>
        <button title="Rotate steps right" onClick={()=>adjust(s=>s.steps.unshift(s.steps.splice(s.length-1,1)[0]!))}>▶</button>
        <button onClick={send}>{p.sequencer?'Send trigger':'Send notes'} to Piano roll</button>
      </section>
    </>}
  </div>
}
