import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Braces, Dices, Download, FileCode2, FolderOpen, RotateCcw, Save, Trash2, X } from 'lucide-react'
import { Audition } from './editorsAudition'
import { writeExport } from './persistence'
import type { Note, Pattern } from './model'
import type { ScriptInput, ScriptMode } from './editorsScript'
import { applyPiano, examples, maxPreset, maxText, modes, pianoPresets, preparePiano, readScoreFile,
  rememberPiano, savePianoPreset, type PianoPreset } from './editorsPyPreset'
import { humanizeSource, arpSource } from './editorsPyFactory'
import type { PianoField } from './editorsPyScore'

type Props={preset:PianoPreset;input:ScriptInput;stopTransport?:()=>void;close:()=>void;select:(items:Set<string>)=>void
  apply:(notes:Note[],created:Pattern|undefined,remove:Set<string>,selection?:Set<string>)=>void;recipes:()=>void}
const problem=(e:unknown)=>e instanceof Error?e.message:'Check the score script.'
function Field({field:f,change}:{field:PianoField;change:(value:number)=>void}){
  if(f.toggle)return <button className="daw-note-flag" aria-pressed={!!f.value} onClick={()=>change(+!f.value)}>{f.name}</button>
  if(f.choices)return <label>{f.name}<select aria-label={f.name} value={f.value} onChange={e=>change(+e.target.value)}>
    {f.choices.map((item,i)=><option value={i} key={i}>{item}</option>)}
  </select></label>
  const step=f.integer?1:Math.max(.0001,(f.max-f.min)/1000)
  return <label>{f.name}<input type="range" aria-label={f.name} min={f.min} max={f.max} step={step} value={f.value}
    onChange={e=>change(+e.target.value)}/>
    <input type="number" aria-label={f.name+' value'} min={f.min} max={f.max} step={step} value={+f.value.toFixed(4)}
      onChange={e=>change(+e.target.value)}/></label>
}

export function PianoSourceDialog({preset,input,stopTransport,close,select,apply,recipes}:Props){
  const ref=useRef<HTMLDialogElement>(null),file=useRef<HTMLInputElement>(null)
  const [current,set]=useState(preset),[source,edit]=useState(preset.source)
  const [notice,report]=useState(''),[user,store]=useState(pianoPresets)
  const {project,pattern,channel,notes,selected,range,root,scale,color,follow}=input
  const original=channel===undefined?undefined:project.channels.find(c=>c.id===channel)
  const translated=current.source===humanizeSource||current.source===arpSource
  const dirty=current.source!==source
  useLayoutEffect(()=>{
    const dialog=ref.current!
    dialog.showModal()
    return ()=>dialog.close()
  },[])
  const result=useMemo(()=>{
    try{return preparePiano(input,current)}
    catch(e){return problem(e)}
  },[project,pattern,channel,notes,selected,range,root,scale,color,follow,current.source,current.seed,current.values])
  const view=typeof result==='string'?undefined:result
  const audition=useMemo(()=>view?.selectionOnly&&view.selection?
    view.next.filter(n=>view.selection!.has(n.id)):view?.next,[view])
  const operation=useMemo(()=>{
    if(!view)return typeof result==='string'?result:'Choose a script.'
    try{return applyPiano(input,view,current)}
    catch(e){return problem(e)}
  },[view,result,current.mode,current.name])
  const valid=!dirty&&typeof operation!=='string'
  const fields=view?.fields??[]
  const status=view?.selectionOnly?(view.selection?.size??0)+' selected':view?view.original.length+' → '+view.next.length+' notes':''
  function load(next:PianoPreset){set(next);edit(next.source);report('')}
  function preview(){
    set({...current,source,values:[]})
    report('')
  }
  function update(field:string,value:number){
    const values=new Map(current.values)
    values.set(field,value)
    set({...current,values:[...values]})
  }
  function accept(){
    if(!valid||typeof operation==='string')return
    rememberPiano(current)
    if(operation.selected){select(operation.selected);close()}
    else if(operation.plan)apply(operation.plan.next,operation.plan.created,operation.plan.remove,operation.selection)
  }
  function payload(){
    const name=current.name.trim()
    if(!name)throw Error('Name your script first.')
    return {...current,name}
  }
  function save(remove=false){
    try{
      store(savePianoPreset(payload(),remove))
      report(remove?'Removed the named script.':'Saved in the local score library.')
    }catch(e){report(problem(e))}
  }
  async function download(){
    try{
      const p=payload(),blob=new Blob([JSON.stringify(p)],{type:'application/json'})
      if(blob.size>maxPreset)throw Error('Shorten the script before exporting.')
      if(await writeExport(p.name,'orionscript',blob))report('Saved the score script and control values.')
    }catch(e){report(problem(e))}
  }
  async function open(f:File){
    try{load(await readScoreFile(f))}catch(e){report(problem(e))}
  }
  return <dialog ref={ref} aria-label="Piano roll score script" className="daw-note-dialog daw-script daw-script-text"
    onCancel={close} onPointerDown={e=>e.stopPropagation()} onKeyDown={e=>{
      e.stopPropagation()
      if(e.key==='Enter'&&(e.ctrlKey||e.metaKey)){e.preventDefault();preview();return}
      if((e.target as Element).closest('textarea,input:not([type=range]),select'))return
      if(e.key===' '&&!e.repeat){e.preventDefault();ref.current?.querySelector<HTMLButtonElement>('[data-audition]')?.click()}
    }}>
    <header>
      <FileCode2 size={15}/><b>Piano roll · Score script</b>
      <select aria-label="Score library" value="" onChange={e=>load(user.concat(examples)[+e.target.value]!)}>
        <option value="" disabled>Load script…</option>
        {!!user.length&&<optgroup label="My scripts">{user.map((p,i)=><option key={p.name} value={i}>{p.name}</option>)}</optgroup>}
        <optgroup label="Examples">{examples.map((p,i)=><option key={p.name} value={i+user.length}>{p.name}</option>)}</optgroup>
      </select>
      <input type="file" ref={file} hidden accept=".pyscript,.orionscript,.json" onChange={e=>{
        const f=e.target.files?.[0]
        if(f)void open(f)
        e.target.value=''
      }}/>
      <button title="Import a .pyscript or Orion score preset" onClick={()=>file.current?.click()}><FolderOpen size={15}/></button>
      <button title="Export as Orion score preset" disabled={dirty} onClick={download}><Download size={15}/></button>
      <button title="Open recipe editor" onClick={recipes}><Braces size={15}/> Recipes</button>
      <button title="Close score script" onClick={close}><X size={16}/></button>
    </header>
    <div className="script-main">
      <section className="daw-note-inspect">
        {view&&original&&audition?.length?<Audition notes={audition} original={view.original} project={project} channel={original}
          pattern={pattern} span={view.span} stopTransport={stopTransport}/>:
          <p>{typeof operation==='string'?operation:view?.selectionOnly?'No matching notes.':'All input notes will be removed.'}</p>}
      </section>
      <section className="script-chain">
        <div className="script-library"><strong>{view?.name||'Controls'}</strong>
          <button title="Reset inputs" onClick={()=>{set({...current,values:[],seed:1});report('')}}><RotateCcw size={13}/></button>
          <button title="New variation" onClick={()=>set({...current,seed:(current.seed+1)%2147483648})}><Dices size={13}/> {current.seed}</button>
        </div>
        <div className="script-fields">
          {translated&&<strong>Orion translation</strong>}
          {!!view?.description&&<p>{view.description}</p>}
          {fields.map(f=><Field key={f.name} field={f} change={x=>update(f.name,x)}/>)}
          {!fields.length&&<p>Add a createDialog() function to expose knobs, choices and checkboxes here.</p>}
        </div>
      </section>
      <section className="script-source">
        <div className="script-library">
          <input aria-label="Score script name" maxLength={80} value={current.name} onChange={e=>set({...current,name:e.target.value})}/>
          <button title="Save score script" disabled={dirty} onClick={()=>save()}><Save size={14}/></button>
          <button title="Remove saved script" disabled={!user.some(p=>p.name===current.name.trim())} onClick={()=>save(true)}><Trash2 size={14}/></button>
        </div>
        {translated?<article className="script-translated">
          <b>{current.source.slice(2)}</b>
          <p>This preview runs Orion’s built-in transformation. The original Python stays on disk.</p>
          <p>{view?.translation}</p>
          <p>Choose a fixed seed to repeat a variation. With Variation selected, the dice button changes the result.</p>
          <p>Saving stores the tool name and these settings. Only notes in your selection or time range are affected.</p>
        </article>:<>
        <textarea aria-label="Score script source" spellCheck={false} wrap="off" maxLength={maxText}
          value={source} onChange={e=>{edit(e.target.value);report('')}}
          onKeyDown={e=>{
            if(e.key!=='Tab'||e.shiftKey)return
            e.preventDefault()
            e.currentTarget.setRangeText('    ',e.currentTarget.selectionStart,e.currentTarget.selectionEnd,'end')
            edit(e.currentTarget.value)
          }}/>
        <p>Supports the note and dialog subset of flpianoroll, bounded loops, math and seeded random values.
          Only the selected notes or time range are editable. General Python modules and file access are unavailable.</p>
        <div>
          <button disabled={!dirty} onClick={()=>edit(current.source)}>Revert</button>
          <button className="daw-note-apply" onClick={preview} title="Preview score changes · Ctrl or Cmd + Enter">Preview changes</button>
        </div>
        </>}
      </section>
    </div>
    {notice&&<div className="script-notice" role="status">{notice}</div>}
    <footer>
      <span>{dirty?'Preview changes to update the score':typeof operation==='string'?'Check the preview':status}</span>
      {!view?.selectionOnly&&<select aria-label="Score destination" value={current.mode}
        onChange={e=>set({...current,mode:e.target.value as ScriptMode})}>
        {modes.map(m=><option key={m}>{m}</option>)}
      </select>}
      <button onClick={close}>Cancel</button>
      <button className="daw-note-apply" disabled={!valid} onClick={accept}>
        {view?.selectionOnly?'Select':view&&!view.next.length?'Remove notes':'Accept'}
      </button>
    </footer>
  </dialog>
}
