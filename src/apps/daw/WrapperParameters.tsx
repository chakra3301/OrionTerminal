import { useMemo, useRef, useState } from 'react'
import { ChevronRight, Link2, Search } from 'lucide-react'
import { level, targetValue, type Target } from './automation'
import { uid, type Project } from './model'
import { Dialog, Tool } from './controls'
import type { MixerControls } from './MixerLevel'
import { effects } from './project'
import { wrapperParameters, type WrapperLocation, type WrapperParameter } from './wrapperState'
import './wrapper.css'

export type ParameterRequest={loc:WrapperLocation;link:boolean}
type Props={
  project:Project;controls:MixerControls;request:ParameterRequest
  link:(targets:Target[])=>void; clips:(targets:Target[])=>void
  init:(targets:Target[])=>void; close:()=>void
}
const pageSize=96,limit=128
export function WrapperParameters({project:p,controls,request:{loc,link:all},link,clips,init,close}:Props){
  const rows=useMemo(()=>wrapperParameters(p,loc),[p,loc])
  const channel='channel' in loc?p.channels.find(c=>c.id===loc.channel):undefined
  const fx='insert' in loc?p.inserts[loc.insert]?.effects[loc.slot]:undefined
  const name=channel?.name??(fx?.native?.name??(fx?effects[fx.type]:'Plugin'))
  const [order,orderBy]=useState(()=>all?rows.slice(0,limit).map(r=>r.target):[])
  const [query,search]=useState('')
  const [page,jump]=useState(0)
  const [linked,onlyLinked]=useState(false)
  const anchor=useRef<WrapperParameter['target']|undefined>(undefined)
  const group=useRef<string|undefined>(undefined)
  const byId=new Map(rows.map(row=>[row.target,row]))
  const selected:Target[]=order.flatMap(target=>{
    const row=byId.get(target)
    return row?[{insert:row.insert,target}]:[]
  })
  const index=rows[0]?.insert
  const midi=new Map(p.links?.filter(t=>t.insert===index).map(t=>[t.target,'CC '+t.cc+' · '+(t.channel+1)]))
  const internal=new Set(p.controllers?.filter(t=>t.insert===index).map(t=>t.target))
  const lanes=new Set(p.automation.filter(t=>t.insert===index).map(t=>t.target))
  const text=query.trim().toLowerCase()
  const shown=rows.filter(r=>(!linked||midi.has(r.target)||internal.has(r.target)||lanes.has(r.target))&&
    (!text||(r.name+' '+r.key+' '+(midi.get(r.target)??'')).toLowerCase().includes(text)))
  const pages=Math.max(1,Math.ceil(shown.length/pageSize)),at=Math.min(page,pages-1)
  const displayed=shown.slice(at*pageSize,(at+1)*pageSize)
  const toggle=(row:WrapperParameter,shift:boolean)=>{
    const from=anchor.current&&shown.findIndex(v=>v.target===anchor.current)
    const to=shown.indexOf(row)
    const range=shift&&typeof from==='number'&&from>=0?shown.slice(Math.min(from,to),Math.max(from,to)+1):[row]
    const ids=new Set(range.map(r=>r.target))
    if(order.includes(row.target))orderBy(order.filter(id=>!ids.has(id)))
    else orderBy([...new Set([...order,...ids])].slice(0,limit))
    anchor.current=row.target
  }
  return <Dialog title={(all?'Link parameters':'Parameters')+' · '+name} close={close}>
    <div className="dw-wrapper">
      <div className="dw-row">
        <Search size={13}/>
        <input className="dw-field" autoFocus placeholder="Filter by name, key or CC" aria-label="Filter parameters"
          value={query} onChange={e=>{search(e.target.value);jump(0)}}/>
        <Tool title="Only linked or automated" active={linked} onClick={()=>{onlyLinked(!linked);jump(0)}}><Link2 size={13}/> Linked</Tool>
      </div>
      <div className="dw-wrapper-bar">
        <Tool title="Select filtered parameters in list order" onClick={()=>orderBy(shown.slice(0,limit).map(r=>r.target))}>Select {Math.min(shown.length,limit)}</Tool>
        <Tool title="Clear parameter selection" onClick={()=>orderBy([])}>Clear</Tool>
        <output>{selected.length} / {limit} selected</output>
        {pages>1&&<>
          <Tool title="Previous parameters" disabled={!at} onClick={()=>jump(at-1)}>‹</Tool>
          <span>{at+1}/{pages}</span>
          <Tool title="Next parameters" disabled={at===pages-1} onClick={()=>jump(at+1)}>›</Tool>
        </>}
      </div>
      <div className="dw-wrapper-list" key={at+' '+query+linked}>
        {!displayed.length&&<p>No matching parameters.</p>}
        {displayed.map(row=>{
          const {target,name,initial}=row,idx=order.indexOf(target),checked=idx>=0
          const t={target,insert:row.insert}
          const value=(100*initial).toFixed(1)+'%'
          const badge=midi.get(target)??(internal.has(target)?'Linked':lanes.has(target)?'Auto':value)
          return <div key={target} className="dw-wrapper-target" onContextMenu={e=>{close();controls.menu(e,t)}}>
            <button type="button" aria-pressed={checked} aria-label={'Select '+name}
              disabled={!checked&&order.length>=limit} onClick={e=>toggle(row,e.shiftKey)} title={name+' · Shift-click for a range'}>
              <b>{checked?idx+1:''}</b><span>{name}</span>
            </button>
            <input type="range" aria-label={name} min={0} max={1} step={.001} value={initial}
              aria-valuetext={value} title={name+' · '+value+' · Double-click to reset'}
              onPointerDown={()=>{group.current=uid()}} onLostPointerCapture={()=>{group.current=undefined}}
              onBlur={()=>{group.current=undefined}}
              onChange={e=>controls.change(t,level(target,Number(e.target.value)),group.current)}
              onDoubleClick={()=>controls.change(t,targetValue(p,t,true))}/>
            <button title={name+' · '+value} aria-label={name+' parameter menu'} onClick={e=>{close();controls.menu(e,t)}}>
              {badge}<ChevronRight size={10}/>
            </button>
          </div>
        })}
      </div>
      <small>{selected.length===limit?'128 controls selected. Link more parameters in another pass.':
        'Click names in controller order. Shift-click to select a range.'}</small>
      <div className="dw-actions">
        <button disabled={!selected.length} title="Set values at the start of the current pattern" onClick={()=>init(selected)}>Init pattern</button>
        <button disabled={!selected.length} title="Create automation clips" onClick={()=>clips(selected)}>Create clips</button>
        <button disabled={!selected.length} className="dw-wrapper-link" onClick={()=>link(selected)}>Link MIDI</button>
        <button onClick={close}>Done</button>
      </div>
    </div>
  </Dialog>
}
