import { useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { FolderOpen, Music2, Save, Trash2, X } from 'lucide-react'
import { emptyProject, makeChannel, uid, type Channel, type Note, type Pattern, type Project } from './model'
import { writeExport } from './persistence'
import { Audition } from './editorsAudition'
import { noteName } from './editorsTimeline'
import { scaleSteps, type Scale } from './editorsTools'
import { stampNotes, type StampOptions } from './editorsStamps'
import {
  learnScale, maxStamp, musicLibrary, observeMusic, ordered, saveMusic, scaleTitle, shapeSpan,
  stampShape, stampTitle, validScale, type KeyLabels, type Section, type StampShape,
} from './editorsMusicLibrary'
import './editorsMusic.css'

type Props={
  project:Project;channel:Channel;pattern:Pattern;stamp:StampOptions;notes:Note[]
  labels:Map<number,string>;focus?:number;initialFile?:File;section:Section;preview:(pitch:number)=>void
  close:()=>void;stopTransport?:()=>void;applyScale:(scale:Scale)=>void;applyStamp:(name:string)=>void
  applyLabels:(labels:KeyLabels)=>void
}
const title={scales:'Reference scale',stamps:'Note stamp',labels:'Key labels'}
const empty:Note[]=[]
const short=(n:number)=>noteName(n).slice(0,-1)
const shorten=(message:unknown)=>message instanceof Error?message.message:String(message)
const duration=(notes:Note[])=>notes.reduce((max,n)=>Math.max(max,n.start+n.length),1)
function shapeOf(notes:Note[]){
  if(!notes.length||notes.length>maxStamp)return
  try{return stampShape(notes)}catch{return}
}
function score(degrees:number[],channel:string,root?:number):Note[]{
  return degrees.map((d,i)=>({id:uid(),channel,pitch:60+d+(root??0),start:root===undefined?0:i,
    length:root===undefined?16:1,velocity:.78}))
}
async function exportScore(name:string,notes:Note[]){
  const {exportFsc}=await import('./formats')
  const p=emptyProject(),channel=makeChannel('keys','Score',1)
  p.channels=[channel]
  p.ppq=960
  const a=p.patterns[0]!
  a.notes=notes.map(n=>({...n,channel:channel.id}))
  a.length=duration(notes)
  const data=exportFsc(p,a.id,channel.id)
  return writeExport(name,'fsc',new Blob([new Uint8Array(data)],{type:'application/octet-stream'}))
}
export function MusicDialog(props:Props){
  const {channel,pattern,stamp,section,notes,close}=props
  const {root,scale}=stamp
  const dialog=useRef<HTMLDialogElement>(null)
  const file=useRef<HTMLInputElement>(null)
  const list=useRef<HTMLDivElement>(null)
  const source=useRef<File|undefined>(undefined)
  const catalog=useSyncExternalStore(observeMusic,musicLibrary)
  const scales=section==='scales',labels=section==='labels'
  const chosen=scales?catalog.scales.find(r=>scaleTitle(r.name)===scale)?.name:
    labels?undefined:catalog.stamps.find(r=>stampTitle(r.name)===stamp.stamp)?.name
  const [name,rename]=useState(chosen??(labels?channel.name.slice(0,48):''))
  const [selected,select]=useState(chosen??'')
  const [keys,assign]=useState<KeyLabels>(channel.keys??{})
  const [degrees,set]=useState(()=>scaleSteps(scale==='Chromatic'?'Major':scale))
  const [shape,change]=useState(()=>stamp.shape??shapeOf(notes))
  const [search,filter]=useState('')
  const [status,show]=useState('')
  const [error,fail]=useState('')
  const [busy,wait]=useState(false)
  const [remove,confirm]=useState('')
  const focus=props.focus??60
  useLayoutEffect(()=>{
    const node=dialog.current!
    node.showModal()
    if(props.initialFile&&props.initialFile!==source.current) {
      source.current=props.initialFile
      void open(props.initialFile)
    }
    return ()=>node.close()
  },[])
  useLayoutEffect(()=>{
    if(!list.current||search)return
    const item=list.current.querySelector<HTMLElement>('[data-key="'+focus+'"]')
    if(item)list.current.scrollTop=item.offsetTop-list.current.clientHeight/2
  },[search,focus])
  const applying=name.trim(),exists=catalog[section].some(row=>row.name===applying)
  const valid=labels||!!applying&&(scales?validScale(degrees):!!shape)
  const canSave=valid&&!!applying
  const update=(next:Partial<StampShape>)=>shape&&change({...shape,...next})
  function load(name:string){
    if(!name)return
    if(scales)set(catalog.scales.find(row=>row.name===name)!.value)
    else if(labels)assign(catalog.labels.find(row=>row.name===name)!.value)
    else change(catalog.stamps.find(row=>row.name===name)!.value)
    rename(name);select(name);confirm('');show('');fail('')
  }
  function deleteEntry(){
    if(remove!==selected)return confirm(selected)
    try{saveMusic(section,selected);confirm('');select('');show('Removed '+selected);fail('')}
    catch(e){fail(shorten(e))}
  }
  function save(){
    try{
      if(scales)saveMusic('scales',applying,degrees)
      else if(labels)saveMusic('labels',applying,keys)
      else saveMusic('stamps',applying,shape!)
      select(applying);show('Saved '+applying);confirm('');fail('')
      return true
    }catch(e){fail(shorten(e));return false}
  }
  function accept(){
    if(labels)props.applyLabels(keys)
    else if(!save())return
    else if(scales)props.applyScale(scaleTitle(applying))
    else props.applyStamp(stampTitle(applying))
    close()
  }
  const preview=useMemo(()=>{
    if(scales)return score(degrees,channel.id,root)
    if(!shape)return []
    return stampNotes({...stamp,shape,stamp:'Preview',inversion:0,snap:false},shape.anchor,0,4)
  },[shape,degrees,scales,channel.id,root,stamp.color])
  const patternPreview=useMemo(()=>({...pattern,rackLoop:undefined,events:undefined,notes:empty}),[pattern])
  function fromNotes(input:Note[],reference=false) {
    if(scales){
      const mask=learnScale(input,reference?0:root,reference)
      if(!mask.length)throw Error(reference?'The score has no notes from C5 through B5.':'Choose notes on this channel first.')
      set(mask)
    }else change(stampShape(input,reference))
    fail('');show('');confirm('');select('')
  }
  async function open(f:File){
    wait(true)
    try{
      if(!/\.fsc$/i.test(f.name)||f.size>2*1024*1024)throw Error('Choose an FSC score up to 2 MiB.')
      const {importSequence}=await import('./formats')
      const {project}=importSequence(new Uint8Array(await f.arrayBuffer()),f.name)
      fromNotes(project.patterns[0]?.notes??[],true)
      rename(f.name.replace(/\.fsc$/i,'').slice(0,48))
    }catch(e){fail(shorten(e))}
    finally{wait(false)}
  }
  async function write(){
    wait(true)
    try{
      const out=scales?score(degrees,channel.id):shape!.events.map(e=>({...e,id:uid(),channel:channel.id}))
      if(await exportScore(applying||title[section],out))show('Saved FSC score')
      fail('')
    }catch(e){fail(shorten(e))}
    finally{wait(false)}
  }
  const hints=labels?'Custom labels override instrument names. Clear a label to restore the instrument name.':
    scales?'Choose at least three notes including the root. FSC files use C5 to B5.':
    shape?'The anchor follows the clicked key. The pivot sets the hit time for pickups.':
    'Select up to '+maxStamp+' notes or open a score.'
  const display=Array.from({length:128},(_,i)=>127-i).filter(n=>!search||
    [noteName(n),String(n),keys[n],props.labels.get(n)].some(s=>s?.toLowerCase().includes(search.toLowerCase())))
  return <dialog ref={dialog} className="daw-note-dialog daw-music" aria-label={title[section]} onCancel={close}
    onPointerDown={e=>e.stopPropagation()} onKeyDown={e=>{
      e.stopPropagation()
      if(e.code==='Space'&&!(e.target instanceof HTMLInputElement)&&!(e.target instanceof HTMLButtonElement)){
        e.preventDefault()
        dialog.current?.querySelector<HTMLButtonElement>('[data-audition]')?.click()
      }
    }}>
    <header><Music2 size={14}/><b>{title[section]} · {channel.name}</b><button aria-label="Close" onClick={close}><X size={14}/></button></header>
    <section className="daw-music-library">
      <label>Library<select aria-label="Saved presets" value={selected} onChange={e=>load(e.target.value)}>
        <option value="" disabled>Load preset…</option>
        {catalog[section].map(r=><option key={r.name}>{r.name}</option>)}
      </select></label>
      <button aria-label="Remove saved preset" disabled={!selected||busy} title="Remove saved preset" onClick={deleteEntry}>
        <Trash2 size={12}/>{selected&&remove===selected?'Confirm':''}
      </button>
      <input aria-label="Preset name" placeholder="Preset name" maxLength={48} value={name} onChange={e=>{rename(e.target.value);confirm('')}}/>
      <button disabled={!canSave||busy} onClick={save}><Save size={12}/>{exists?'Replace':'Save'}</button>
    </section>
    {labels?<section className="daw-label-panel">
      <div><input aria-label="Find a key" placeholder="Find a key or label" value={search} onChange={e=>filter(e.target.value)}/>
        <span>{Object.keys(keys).length} custom labels</span>
        <button onClick={()=>assign({})}>Clear labels</button>
      </div>
      <div ref={list} className="daw-label-list">
        {display.map(n=><label data-key={n} key={n}>
          <button title="Audition key" onClick={()=>props.preview(n)} className={short(n).length>1?'black':''}>{noteName(n)}</button>
          <small>{n}</small>
          <input aria-label={noteName(n)+' key label'} maxLength={160} value={keys[n]??''} placeholder={props.labels.get(n)??''}
            onChange={e=>{
              const next={...keys}
              if(e.target.value)next[n]=e.target.value
              else delete next[n]
              assign(next)
            }}/>
        </label>)}
      </div>
    </section>:<>
      <div className="daw-note-body">
        <div className="daw-note-controls">
          <div className="daw-music-actions">
            <input hidden ref={file} type="file" accept=".fsc" onChange={e=>{const f=e.target.files?.[0];e.target.value='';if(f)void open(f)}}/>
            <button onClick={()=>file.current?.click()} disabled={busy}><FolderOpen size={13}/>Open FSC</button>
            <button onClick={write} disabled={busy||(scales?!validScale(degrees):!shape)}>Export FSC</button>
            <button onClick={()=>{try{fromNotes(notes)}catch(e){fail(shorten(e))}}} disabled={!notes.length||busy}>From notes</button>
          </div>
          {scales?<div className="daw-step-buttons">
            {Array.from({length:12},(_,i)=>{
              const enabled=degrees.includes(i)
              const pitch=60+root+i
              return <button key={i} title={i?short(pitch):'Root'} aria-label={'Scale note '+short(pitch)} aria-pressed={enabled}
                className={short(pitch).length>1?'black':''} onClick={()=>{
                  if(!enabled||!i)props.preview(pitch)
                  set(enabled&&i?degrees.filter(n=>n!==i):ordered([...degrees,i]))
                }}>{short(pitch)}</button>
            })}
          </div>:shape&&<>
            <label>Anchor<select aria-label="Anchor" value={shape.anchor} onChange={e=>update({anchor:+e.target.value})}>
              {ordered(shape.events.map(n=>n.pitch)).map(n=><option key={n} value={n}>{noteName(n)}</option>)}
            </select></label>
            <label>Pivot<select aria-label="Pivot" value={shape.pivot} onChange={e=>update({pivot:+e.target.value})}>
              {ordered(shape.events.map(n=>n.start)).map(n=><option key={n} value={n}>{+n.toFixed(4)} steps</option>)}
            </select></label>
            <label>Timing<select aria-label="Timing" value={Number(shape.fit)} onChange={e=>update({fit:!!+e.target.value})}>
              <option value={0}>Score · {+shapeSpan(shape).toFixed(3)} steps</option>
              <option value={1}>Fit drawn length</option>
            </select></label>
            <button className="daw-note-flag" aria-pressed={shape.colors} onClick={()=>update({colors:!shape.colors})}>Keep score colors</button>
          </>}
          <small>{hints}</small>
        </div>
        {preview.length?<Audition notes={preview} original={empty} project={props.project} channel={channel} pattern={patternPreview}
          span={{start:0,end:duration(preview)}} stopTransport={props.stopTransport}/>:<div className="daw-note-inspect"/>}
      </div>
    </>}
    <footer>
      <span role={error?'alert':undefined} title={error||status}>{error||status||(labels?hints:!applying?'Name the preset to save it locally.':valid?'Saved presets are available in every project.':'Choose at least three notes, including the root.')}</span>
      <button onClick={close}>Cancel</button>
      <button className="daw-note-apply" disabled={!valid||busy} onClick={accept}>{labels?'Apply':exists?'Replace & use':'Save & use'}</button>
    </footer>
  </dialog>
}
