import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { FileMusic, FolderOpen, RotateCcw, SlidersHorizontal, X } from 'lucide-react'
import { exportFlGeneratorEdit, exportFlPreset, listFlGenerators, openFlGenerator, openFlPresetSource,
  presetChannelValues, type FlPresetSource, type FlSource } from './formats'
import type { Project } from './model'
import { writeExport } from './persistence'
import './formatsFlPreset.css'

type Props={source?:FlSource;project:Project;channelId:string;onClose:()=>void}

export function FlPresetManager({source,project,channelId,onClose}:Props){
  const dialog=useRef<HTMLDialogElement>(null)
  const picker=useRef<HTMLInputElement>(null)
  const rows=useMemo(()=>source?listFlGenerators(source):[],[source])
  const [id,select]=useState(()=>rows.find(row=>row.id===channelId)?.id??rows[0]?.id??'')
  const [external,setExternal]=useState<FlPresetSource>()
  const [edits,update]=useState<Record<string,number[]>>({})
  const [query,filter]=useState('')
  const [busy,working]=useState(false)
  const [error,fail]=useState('')
  const [status,notify]=useState('')
  const preset=useMemo(()=>id&&source?openFlGenerator(source,id):external,[id,source,external])
  const controls=preset?.controls??[]
  const original=controls.map(c=>c.value)
  const values=edits[id]??original
  const changed=original.filter((v,i)=>v!==values[i]).length
  const channel=project.channels.find(c=>c.id===(id||channelId))
  const current=preset&&channel&&presetChannelValues(preset,channel)
  const selected=rows.find(c=>c.id===id)
  const search=query.trim().toLowerCase()
  const entries=controls.map((c,i)=>({...c,i})).filter(c=>c.name.toLowerCase().includes(search))
  const clear=()=>{fail('');notify('')}
  function change(next:number[]){
    update({...edits,[id]:next})
    clear()
  }
  function setValue(i:number,v:number) {
    const next=values.slice()
    next[i]=v
    change(next)
  }
  useLayoutEffect(()=>{
    const node=dialog.current!
    node.showModal()
    return ()=>node.close()
  },[])

  async function run(task:()=>Promise<void>){
    clear()
    working(true)
    try {await task()}
    catch(e){fail(e instanceof Error?e.message:'Unable to process this file.')}
    finally {working(false)}
  }
  function open(file:File) {
    void run(async()=>{
      if(file.size>128*1024*1024)throw new Error('Choose a preset up to 128 MiB.')
      const next=openFlPresetSource(new Uint8Array(await file.arrayBuffer()),file.name)
      setExternal(next)
      update({...edits,'':next.controls.map(c=>c.value)})
      select('')
      filter('')
    })
  }
  function save(kind:'original'|'edited'|'flp') {
    if(!preset)return
    void run(async()=>{
      const data=kind==='flp'?exportFlGeneratorEdit(preset,values):exportFlPreset(preset,kind==='edited'?values:undefined)
      const title=(kind==='flp'?source!.filename:selected?.name??preset.filename).replace(/\.(fst|flp)$/i,'')
      const type=kind==='flp'?'flp':'fst'
      if(await writeExport(title+(kind==='original'?' - copy':' - edited'),type,new Blob([data]),true)){
        notify(kind==='original'?'Original preset saved.':type.toUpperCase()+' copy saved with '+changed+' control changes.')
      }
    })
  }

  return <dialog ref={dialog} aria-label="Original FL presets" className="dw-source-fst"
    onCancel={e=>{e.preventDefault();if(!busy)onClose()}} onKeyDown={e=>e.stopPropagation()}
    onPointerDown={e=>e.stopPropagation()}>
    <header className="dw-cap"><SlidersHorizontal size={14}/><b>Original FL presets</b>
      <button aria-label="Close" disabled={busy} onClick={onClose}><X size={14}/></button>
    </header>
    <main>
      <div className="fs-row">
        <input type="file" accept=".fst" ref={picker} hidden onChange={e=>{
          const f=e.target.files?.[0]
          e.target.value=''
          if(f)open(f)
        }}/>
        <button disabled={busy} onClick={()=>picker.current?.click()}><FolderOpen size={14}/>Open FST…</button>
        {!!rows.length&&<select aria-label="Original generator" className="fs-grow" disabled={busy} value={id}
          onChange={e=>{select(e.target.value);filter('');clear()}}>
          {external&&<option value="">File · {external.filename}</option>}
          {rows.map(row=><option key={row.id} value={row.id}>
            {row.name} · {row.plugin}{row.muted?' · Muted':''}</option>)}
        </select>}
      </div>
      {preset?<><div className="fs-info"><FileMusic size={21}/><div className="fs-grow">
        <strong>{preset.plugin}</strong><span title={preset.filename}>{preset.filename}</span></div>
        <span>{preset.size.toLocaleString()} bytes</span></div>
        {controls.length?<><div className="fs-row">
          <input type="search" placeholder="Find control" aria-label="Find control" value={query}
            onChange={e=>filter(e.target.value)}/>
          <span className="fs-grow fs-meter">{changed} of {controls.length} changed</span>
          {current&&<button disabled={busy} title={'Copy the listed controls from '+channel!.name}
            onClick={()=>change(current)}>Use channel controls</button>}
          <button disabled={busy||!changed} onClick={()=>change(original)}><RotateCcw size={12}/>Reset all</button>
        </div>
        {entries.length?<div className="fs-fields">
          {entries.map(({i,name,steps,value})=>{
            const x=values[i]!,dirty=x!==value
            return <div key={i} className={'fs-field'+(dirty?' fs-dirty':'')}>
              <span title={name}>{name}</span>
              <input type="range" min="0" max={steps??10000} step="1" value={Math.round(x*(steps??10000))}
                disabled={busy} aria-label={name} onChange={e=>setValue(i,+e.target.value/(steps??10000))}/>
              <output>{+(x*100).toFixed(1)}%</output>
              <button aria-label={'Reset '+name} disabled={busy||!dirty} onClick={()=>setValue(i,value)}><RotateCcw size={11}/></button>
            </div>
          })}
        </div>:<p>No controls match this search.</p>}
        {preset.compressed&&<p className="fs-warn">Edited copies recompress the plugin state. Saving the original FST keeps the original compressed bytes.</p>}
        <p>These controls change the exported copy only. Other settings, sample references and plugin data stay intact.</p>
        </>:<p>This preset can be copied with all original plugin data. Numeric editing is unavailable for this version.</p>}
      </>:<p>Open an instrument, sampler, automation or effect preset to inspect or copy it. When you import an FLP, you can also extract its original generator presets here.</p>}
      <p>Orion keeps plugin data inactive. Only open files you trust in FL Studio. Presets can include private file paths.</p>
      {!!id&&!!controls.length&&<p>Save FLP copy applies only this generator’s changes to the original project. Other Orion edits are excluded. Automation can override these controls.</p>}
    </main>
    <footer>
      {error&&<p role="alert" className="fs-warn">{error}</p>}
      {status&&<p role="status" className="fs-status">{status}</p>}
      <div className="fs-row">
        <button disabled={busy} onClick={onClose}>Close</button><span className="fs-grow"/>
        {preset&&<button className={controls.length?'':'fs-primary'} disabled={busy}
          onClick={()=>save('original')}>Save original FST…</button>}
        {!!controls.length&&<>
          {!!id&&<button disabled={busy||!changed} onClick={()=>save('flp')}>Save FLP copy…</button>}
          <button className="fs-primary" disabled={busy||!changed} onClick={()=>save('edited')}>Save edited FST…</button>
        </>}
      </div>
    </footer>
  </dialog>
}
