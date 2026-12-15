import { useEffect, useMemo, useRef, useState } from 'react'
import { Check, ChevronRight, FolderOpen, Plus, Save, Search, Star, Trash2 } from 'lucide-react'
import { Dialog } from './controls'
import { nativeLibrary, type Library } from './library'
import type { Project } from './model'
import { basicTemplate, builtInTemplates, libraryTemplates, type TemplateInfo } from './templates'
import { removeTemplate, savedTemplates, saveTemplate, setTemplateSettings, templateSettings } from './templateStore'
import './templates.css'

type Props={
  project:Project
  saving:boolean
  library?:Library
  browse:(factory?:boolean)=>void
  launch:(row:TemplateInfo)=>void
  close:()=>void
}
const message=(e:unknown)=>e instanceof Error?e.message:String(e)

export function ProjectTemplates({project,saving,library,browse,launch,close}:Props) {
  const [prefs,setPrefs]=useState(templateSettings)
  const [active,setActive]=useState(prefs.defaultId)
  const [name,setName]=useState(project.name.slice(0,100))
  const [strip,setStrip]=useState(false)
  const [form,setForm]=useState(saving)
  const [query,setQuery]=useState('')
  const [personal,setPersonal]=useState<TemplateInfo[]>([])
  const [error,setError]=useState('')
  const [confirm,setConfirm]=useState('')
  const [busy,setBusy]=useState(false)
  const menu=useRef<HTMLDivElement>(null)
  const builtIn=useMemo(builtInTemplates,[])
  const fromDisk=useMemo(()=>libraryTemplates(library),[library])
  const found=useMemo(()=>{
    const q=query.trim().toLowerCase().split(/\s+/)
    return [...personal,...builtIn,...fromDisk].filter(t=>q.every(w=>
      [t.name,t.group,t.detail,t.bpm].join(' ').toLowerCase().includes(w)))
  },[query,personal,builtIn,fromDisk])
  const rows=found.slice(0,500)
  const current=rows.find(t=>t.id===active)??rows[0]
  const chosen=[...personal,...builtIn].find(t=>t.id===prefs.defaultId)
  useEffect(()=>{
    let mounted=true
    void savedTemplates().then(entries=>{if(mounted)setPersonal(entries)})
      .catch(e=>{if(mounted)setError('Cannot read My templates. '+message(e))})
    return ()=>{mounted=false}
  },[])
  const previousLibrary=useRef(library)
  useEffect(()=>{
    if(previousLibrary.current===library)return
    previousLibrary.current=library
    setQuery('')
    setActive(fromDisk[0]?.id??prefs.defaultId)
    setError(fromDisk.length?'':'No .flp or .oriondaw files in a Templates folder in this library.')
  },[library,fromDisk,prefs.defaultId])
  useEffect(()=>{
    menu.current?.querySelector('[aria-selected=true]')?.scrollIntoView({block:'nearest'})
  },[current?.id,form])
  function select(id:string) {setConfirm('');setActive(id)}
  function settings(update:Partial<typeof prefs>) {
    const next={...prefs,...update}
    try{setTemplateSettings(next);setPrefs(next);setError('')}
    catch(e){setError('Cannot save template preferences. '+message(e))}
  }
  async function save() {
    if(busy||!name.trim())return
    if(personal.some(row=>row.name.toLowerCase()===name.trim().toLowerCase())){
      setError('A template with that name already exists. Choose a new name.')
      return
    }
    setBusy(true)
    try{
      const row=await saveTemplate(project,name,strip)
      setPersonal(items=>[row,...items])
      setForm(false)
      setError('')
      setQuery('')
      select(row.id)
    }catch(e){setError('Cannot save template. '+message(e))}
    finally{setBusy(false)}
  }
  async function remove(id:string) {
    if(!personal.some(t=>t.id===id)||busy)return
    if(confirm!==id){setConfirm(id);return}
    setBusy(true)
    try{
      await removeTemplate(id)
      setPersonal(items=>items.filter(row=>row.id!==id))
      if(prefs.defaultId===id)settings({defaultId:basicTemplate})
      select(basicTemplate)
      setQuery('')
    }catch(e){setError('Cannot delete template. '+message(e))}
    finally{setBusy(false)}
  }
  function create(row?:TemplateInfo){if(row&&!busy&&!confirm)launch(row)}
  return <Dialog title={form?'Save as template':'New from template'} close={close}>
    {form?<form className="dw-template-save" onSubmit={e=>{e.preventDefault();void save()}}>
      <label>Template name
        <input required autoFocus onFocus={e=>e.target.select()} className="dw-field" maxLength={100} value={name} onChange={e=>{setName(e.target.value);setError('')}}/>
      </label>
      <label><input type="checkbox" checked={strip} onChange={e=>setStrip(e.currentTarget.checked)}/> Save setup only</label>
      <p>{strip?'Clear pattern notes, events, Playlist clips and automation across arrangements. Keep instruments, samples, mixer, links and markers.':'Keep all arrangements, notes, clips, automation, samples, instruments and mixer settings.'}</p>
      <p>This stores a copy on this device. Your current project stays open.</p>
      {error&&<p role="alert">{error}</p>}
      <div className="dw-actions"><button type="button" onClick={()=>saving?close():setForm(false)}>Cancel</button>
        <button disabled={busy||!name.trim()}><Save size={13}/> {busy?'Saving…':'Save template'}</button></div>
    </form>:<div className="dw-templates">
      <header>
        <Search size={15}/>
        <input autoFocus type="search" className="dw-field" aria-label="Search templates" placeholder="Search templates, tempo, instruments…" value={query}
          onChange={e=>{setQuery(e.currentTarget.value);select('')}}
          onKeyDown={e=>{
            if(e.key==='Enter'){e.preventDefault();create(current)}
            if(current&&(e.key==='ArrowDown'||e.key==='ArrowUp')){
              e.preventDefault()
              select(rows[(rows.indexOf(current)+(e.key==='ArrowUp'?-1:1)+rows.length)%rows.length]!.id)
            }
          }}/>
        <button onClick={()=>{setForm(true);setError('')}}><Plus size={14}/> Save current…</button>
      </header>
      <main>
        <div className="dw-template-list" ref={menu} role="listbox" aria-label="Templates" onKeyDown={e=>{
          if(!current||!['ArrowDown','ArrowUp','Home','End'].includes(e.key))return
          e.preventDefault()
          const i=e.key==='Home'?0:e.key==='End'?rows.length-1:(rows.indexOf(current)+(e.key==='ArrowUp'?-1:1)+rows.length)%rows.length
          select(rows[i]!.id)
          menu.current?.querySelectorAll<HTMLButtonElement>('[role=option]')[i]?.focus()
        }}>
          {rows.map((row,i)=><div key={row.id}>
            {row.group!==rows[i-1]?.group&&<h4>{row.group}</h4>}
            <button role="option" tabIndex={current===row?0:-1} aria-selected={current===row} title={row.detail}
              onClick={()=>select(row.id)} onDoubleClick={()=>create(row)}
              onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();create(row)}}}>
              {prefs.defaultId===row.id?<Star size={12} fill="currentColor"/>:<ChevronRight size={12}/>}
              <span>{row.name}</span><small>{row.bpm?Math.round(row.bpm)+' BPM':row.detail.toLowerCase().endsWith('.flp')?'FLP':'ORION'}</small>
            </button>
          </div>)}
          {found.length>rows.length&&<p>Showing the first {rows.length} results. Refine your search.</p>}
          {!rows.length&&<p>No matching templates</p>}
        </div>
        <aside>
          {current&&<>
            <h3>{current.name}</h3>
            <p>{current.detail}</p>
            {current.libraryIndex!==undefined?<p>Open a copy from your library. Use Save as template to make a local copy for the default.</p>:<>
              <div className="dw-template-stats"><b>{current.bpm} BPM</b> · {current.channels} {current.channels===1?'channel':'channels'} · {current.tracks} {current.tracks===1?'track':'tracks'}</div>
              <div className="dw-template-strips">{current.strips?.map((strip,i)=><span key={i} style={{borderColor:strip.color}} title={strip.name}>{strip.name}</span>)}</div>
              <button aria-pressed={current===chosen} onClick={()=>settings({defaultId:current.id})}>
                {current===chosen?<Check size={14}/>:<Star size={14}/>}{current===chosen?'Default for New project':'Set as default'}
              </button>
            </>}
            {current.saved&&<div className="dw-template-delete">
              <button onClick={()=>remove(current.id)} disabled={busy}><Trash2 size={12}/>{confirm===current.id?'Confirm deletion':'Delete template'}</button>
              {confirm===current.id?<button onClick={()=>setConfirm('')}>Cancel</button>:<small>{new Date(current.saved).toLocaleDateString()}</small>}
            </div>}
          </>}
        </aside>
      </main>
      <div className="dw-template-settings">
        <label title="Startup always restores the last session unless you select Default template.">
          Startup
          <select value={prefs.startup?'template':'last'} onChange={e=>settings({startup:e.target.value==='template'})}>
            <option value="last">Last project</option>
            <option value="template">Default template</option>
          </select>
        </label>
        <span>New project · {chosen?.name??'Unavailable'}</span>
      </div>
      {error&&<p role="alert">{error}</p>}
      <div className="dw-actions">
        <button title="Choose a Templates directory or a library that contains one" onClick={()=>browse(false)}><FolderOpen size={14}/> Folder…</button>
        {nativeLibrary&&<button title="Browse templates installed with FL Studio" onClick={()=>browse(true)}>FL library</button>}
        <button onClick={close}>Cancel</button>
        <button disabled={!current||busy||!!confirm} onClick={()=>create(current)}>Create project</button>
      </div>
    </div>}
  </Dialog>
}
