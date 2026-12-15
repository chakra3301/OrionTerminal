import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Piano, X } from 'lucide-react'
import type { importVfxPreset } from './formats'
import { usePopup } from './controls'
import { noteName } from './editorsTimeline'
import { uid, type Channel, type Project, type Voice } from './model'
import { addChannel, synths, type Edit } from './project'
import { branchLimit, cloneLayers, validateLayers, type LayerBranch } from './routingLayers'
import { canJoin, join, sourceFor } from './routingStacks'
import { cloneVfx, splitterOff, validVfx } from './routingVfx'
import './routingVfx.css'

export type VfxPreset=NonNullable<ReturnType<typeof importVfxPreset>>
type Output=NonNullable<VfxPreset['outputs'][number]>
type Incoming={file:string;target:string;data:VfxPreset}

export function vfxPatch(name:string,row:Output):Output {
  switch(name.toLowerCase()) {
    case 'vfx keyboard splitter':return {...splitterOff,low:0,high:127,transpose:0,...row}
    case 'vfx color mapper':return {colors:row.colors,remapColors:row.remapColors?.slice()}
    case 'vfx level scaler':return {levels:row.levels}
    default:return {keys:row.keys,...row.keyGain?{keyGain:row.keyGain}:{}}
  }
}
function describe(row:Output) {
  if(row.colors!==undefined)return 'Colors '+Array.from({length:16},(_,i)=>row.colors!&(1<<i)
    ? i+1+(row.remapColors&&row.remapColors[i]!==i?' → '+(row.remapColors[i]!+1):''):'').filter(Boolean).join(', ')
  if(row.low!==undefined) {
    const velocity=row.velocityGain
    const fade=velocity?' · Vel '+Math.round(velocity[1]!*100)+' → '+Math.round(velocity[127]!*100)+'%':''
    return noteName(row.low)+' – '+noteName(row.high??127)+(row.transpose?' · '+(row.transpose>0?'+':'')+row.transpose+' st':'')+fade
  }
  if(row.keys)return Object.keys(row.keys).length+' key assignments'
  if(row.levels)return Object.keys(row.levels).length+' level curves'
  return 'Default'
}
type PresetProps={
  incoming:Incoming;branches:LayerBranch[];channels:Map<string,Channel>
  close:()=>void;apply:(target:string,patch:Output,splitter:boolean)=>void
}
function LoadDialog({incoming,branches,channels,close,apply}:PresetProps) {
  const {data:{name,outputs,warnings},file}=incoming
  const [index,choose]=useState(()=>outputs.findIndex(Boolean))
  const [target,select]=useState(incoming.target)
  const row=outputs[index]
  const dialog=useRef<HTMLDialogElement>(null)
  useLayoutEffect(()=>{
    const node=dialog.current!
    node.showModal()
    return ()=>node.close()
  },[])
  const selected=branches.find(b=>b.target===target)
  const splitter=name.toLowerCase()==='vfx keyboard splitter'
  return <dialog ref={dialog} className="daw-vfx-load" aria-label="Load MIDI effect" onCancel={close}
    onKeyDown={e=>e.stopPropagation()} onPointerDown={e=>e.stopPropagation()}>
    <header className="dw-cap"><Piano size={14}/><b>{name}</b><button aria-label="Close" onClick={close}><X size={13}/></button></header>
    <div className="dw-dialog-body">
      <p title={file}>{file}</p>
      <label>Output<select aria-label="VFX output" value={index} onChange={e=>choose(+e.target.value)}>
        {outputs.map((output,i)=>output&&<option key={i} value={i}>{i+1} · {describe(output)}</option>)}
      </select></label>
      <label>Destination<select aria-label="Destination layer" value={target} onChange={e=>select(e.target.value)}>
        {branches.map(b=><option key={b.target} value={b.target}>{channels.get(b.target)?.name}</option>)}
      </select></label>
      <p>This replaces the {splitter?'key range, transpose and splitter curves':row?.keyGain?'key map and key gain':name.replace(/^VFX /i,'').toLowerCase()} on the destination layer.</p>
      {warnings.map(w=><small key={w}>{w}</small>)}
      <div className="dw-actions"><button onClick={close}>Cancel</button>
        <button disabled={!selected||!row} onClick={()=>{
          if(selected&&row)apply(target,vfxPatch(name,row),splitter)
          close()
        }}>Apply output</button>
      </div>
    </div>
  </dialog>
}

export function useVfxPreset(branches:LayerBranch[],channels:Map<string,Channel>,apply:PresetProps['apply']) {
  const {message}=usePopup()
  const input=useRef<HTMLInputElement>(null)
  const target=useRef('')
  const serial=useRef(0)
  const [incoming,set]=useState<Incoming>()
  async function read(file:File,branch:string) {
    const id=++serial.current
    try {
      if(file.size>128*1024*1024)throw new Error('Preset exceeds 128 MiB.')
      const {importVfxPreset}=await import('./formats')
      const data=importVfxPreset(new Uint8Array(await file.arrayBuffer()))
      if(id!==serial.current)return
      if(!data)throw new Error('Choose a supported .fst preset for a VFX Keyboard Splitter, Key Mapper, Color Mapper or Level Scaler.')
      if(!data.outputs.some(Boolean))throw new Error('This preset has no active outputs.')
      if(data.outputs.some(row=>row&&!validVfx(row)))throw new Error('This preset uses an unsupported key or level map.')
      set({file:file.name,target:branch,data})
    } catch(e) {
      if(id===serial.current)message('Load MIDI effect',e instanceof Error?e.message:'Could not open the preset.')
    }
  }
  return {
    open:(id:string)=>{target.current=id;input.current?.click()},
    view:<>
      <input ref={input} aria-label="Open VFX preset" type="file" accept=".fst" hidden onChange={e=>{
        const file=e.target.files?.[0]
        if(file)void read(file,target.current)
        e.target.value=''
      }}/>
      {incoming&&<LoadDialog incoming={incoming} branches={branches} channels={channels} apply={apply} close={()=>set(undefined)}/>}
    </>,
  }
}

type Destination={target:string}|{voice:Voice;name:string}
type Assignment={index:number;destination:Destination}

// Build the complete edit on a scratch routing table. Rejected plans cannot
// leave behind a generator, partial split or half-applied macro assignment.
export function planVfxImport(p:Project,data:VfxPreset,source:string,assign:Assignment[],thru:boolean) {
  if(!assign.length)return 'Choose at least one output destination.'
  if(assign.length>branchLimit)return 'Route up to '+branchLimit+' outputs at a time.'
  if(!p.channels.some(c=>c.id===source))return 'Choose a MIDI source channel.'
  const draft={...p,layers:cloneLayers(p.layers),channels:p.channels.slice(),inserts:p.inserts.slice()}
  const used=new Set<string>()
  const initial=p.channels.length
  let added=0
  for(const {index,destination} of assign) {
    const row=data.outputs[index]
    if(!row||!validVfx(row))return 'Choose a supported key or level map.'
    let target:string
    if('target'in destination)target=destination.target
    else {
      if(draft.channels.length>=512)return 'This edit would exceed the 512-channel limit.'
      const c=addChannel(draft,destination.voice,destination.name)
      c.id=target=uid()
    }
    if(used.has(target))return 'Choose a different destination for each active output.'
    used.add(target)
    if(!draft.layers?.find(r=>r.source===source)?.branches.some(b=>b.target===target)) {
      if(!canJoin(draft,source,target))return 'That connection would create a MIDI loop or exceed the 16-layer limit.'
      join(draft,source,target)
      added++
    }
    const rack=draft.layers?.find(r=>r.source===source)
    const branch=rack?.branches.find(b=>b.target===target)
    if(!rack||!branch)return 'Choose a destination channel.'
    rack.thru=thru
    Object.assign(branch,cloneVfx(vfxPatch(data.name,row)))
  }
  if(!validateLayers(draft))return 'This preset uses a routing range or curve outside the supported values.'
  const next=draft.layers!.find(r=>r.source===source)!
  return {added,updated:assign.length-added,created:draft.channels.length-initial,
    inactive:!next.enabled||next.branches.some(b=>used.has(b.target)&&!b.enabled),
    apply(d:Project) {
      d.layers=draft.layers
      d.channels.push(...draft.channels.slice(initial))
      d.inserts.push(...draft.inserts.slice(p.inserts.length))
    },
  }
}

type ImportProps={
  file:string
  data:VfxPreset
  project:Project
  edit:Edit
  channelId?:string
  close:()=>void
  openLayers:(id:string)=>void
}
export function VfxImportDialog({file,data,project:p,edit,channelId,close,openLayers}:ImportProps) {
  const [source,select]=useState(()=>sourceFor(p,channelId)??'')
  const outputs=useMemo(()=>data.outputs.flatMap((row,i)=>row?[{row,index:i}]:[]),[data])
  const destinations=useMemo(()=>new Set(p.layers?.flatMap(r=>r.branches.map(b=>b.target))),[p.layers])
  const rack=p.layers?.find(r=>r.source===source)
  const options=useMemo(()=>{
    const targets=new Set(rack?.branches.map(b=>b.target))
    const existing=p.channels.filter(c=>targets.has(c.id))
    const free=p.channels.filter(c=>canJoin(p,source,c.id))
    return {existing,free,options:[
      ...existing.map(c=>({target:c.id})),...free.map(c=>({target:c.id})),
      ...synths.map(([voice,name])=>({voice,name})),
    ] as Destination[]}
  },[source,rack,p])
  const [routes,route]=useState<Record<number,number>>({})
  const [pass,include]=useState<boolean>()
  const thru=pass??rack?.thru??true
  const assignments=useMemo(()=>{
    const result:Assignment[]=[]
    const first=options.existing.findIndex(c=>c.id===channelId)
    for(const [i,{index}] of outputs.entries()) {
      const dest=routes[index]??(i===0?Math.max(0,first):-1)
      const option=options.options[dest]
      if(option)result.push({index,destination:option})
    }
    return result
  },[outputs,options,routes,channelId])
  const plan=useMemo(()=>planVfxImport(p,data,source,assignments,thru),[p,data,source,assignments,thru])
  const dialog=useRef<HTMLDialogElement>(null)
  useLayoutEffect(()=>{
    const node=dialog.current!
    node.showModal()
    return ()=>node.close()
  },[])
  const connected=options.existing.length
  const count=connected+options.free.length
  const channelOption=(c:Channel,i:number)=><option key={c.id} value={i}>{c.name} · {c.insert||'M'}</option>
  const next=()=>{
    if(typeof plan==='string')return
    edit(plan.apply)
    close()
    openLayers(source)
  }
  return <dialog ref={dialog} className="daw-vfx-load daw-vfx-import" aria-label="Route MIDI effect" onCancel={close}
    onKeyDown={e=>e.stopPropagation()} onPointerDown={e=>e.stopPropagation()}>
    <header className="dw-cap"><Piano size={14}/><b>{data.name}</b><span/><button aria-label="Close" onClick={close}><X size={13}/></button></header>
    <div className="dw-dialog-body">
      <p title={file}>{file}</p>
      <label>Source<select value={source} aria-label="MIDI source" onChange={e=>{select(e.target.value);route({});include(undefined)}}>
        {p.channels.map(c=>!destinations.has(c.id)&&<option key={c.id} value={c.id}>{c.name} · {c.insert||'M'}</option>)}
      </select></label>
      <label className="vfx-thru"><input type="checkbox" checked={thru} onChange={e=>include(e.target.checked)}/>Keep the source instrument audible</label>
      <div className="vfx-heading"><b>Outputs</b>
        {outputs.length>1&&<button type="button" onClick={()=>{
          const next:Record<number,number>={}
          outputs.forEach(({index},i)=>next[index]=i<branchLimit?Math.min(count,i):-1)
          route(next)
        }}>Assign in order</button>}
        <button type="button" onClick={()=>route(Object.fromEntries(outputs.map(o=>[o.index,-1])))}>Clear</button>
      </div>
      <div className="vfx-routes">
        {outputs.map(({row,index})=>{
          const which=assignments.find(a=>a.index===index)
          const desc=describe(row)
          return <label key={index}>
            <span title={desc}><b>{index+1}</b>{desc}</span>
            <select value={which?options.options.indexOf(which.destination):-1} aria-label={'Output '+(index+1)}
              onChange={e=>route({...routes,[index]:+e.target.value})}>
              <option value={-1}>Skip output</option>
              {!!connected&&<optgroup label="Existing layers">{options.existing.map(channelOption)}</optgroup>}
              {!!options.free.length&&<optgroup label="Connect channel">{options.free.map((c,i)=>channelOption(c,i+connected))}</optgroup>}
              <optgroup label="Create instrument">{synths.map(([voice,name],i)=>
                <option key={voice} value={i+count}>New · {name}</option>)}</optgroup>
            </select>
          </label>
        })}
      </div>
      {typeof plan==='string'?<small role="alert">{!outputs.length?'This preset has no active outputs.':plan}</small>:<>
        <p>{plan.updated} existing layers to update · {plan.added} new routes · {plan.created} new instruments</p>
        {plan.inactive&&<small>Some routes are bypassed. Enable them in the patch bay to hear these outputs.</small>}
      </>}
      {data.warnings.map(w=><small key={w}>{w}</small>)}
      <div className="dw-actions"><button onClick={close}>Cancel</button>
        <button disabled={typeof plan==='string'} onClick={next}>Apply and open layers</button>
      </div>
    </div>
  </dialog>
}
