import { useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import { Check, Download, FolderOpen, Palette, RotateCcw, X } from 'lucide-react'
import { writeExport } from './persistence'
import { defaultTheme, exportPalette, gridColors, importPalette, ink, parseTheme, type PianoTheme } from './editorsPalette'
import './editorsAppearance.css'

const key='orion.daw.pianoAppearance.v1'
const views=new Set<()=>void>()
let current:PianoTheme|undefined
function snapshot() {
  if(!current) {
    try {current=parseTheme(localStorage.getItem(key))}
    catch {current=defaultTheme}
  }
  return current
}
function subscribe(listener:()=>void) {
  views.add(listener)
  return ()=>{views.delete(listener)}
}
export function saveAppearance(theme:PianoTheme) {
  current=theme
  try {localStorage.setItem(key,JSON.stringify(theme))}catch { /* session settings only */ }
  for(const render of views)render()
}
export function useAppearance() {
  return useSyncExternalStore(subscribe,snapshot,()=>defaultTheme)
}

type Props={theme:PianoTheme;color:number;close:()=>void}
export function Appearance({theme,color,close}:Props) {
  const dialog=useRef<HTMLDialogElement>(null)
  const file=useRef<HTMLInputElement>(null)
  const [draft,set]=useState(theme)
  const [group,select]=useState(color)
  const [message,status]=useState('')
  const {notes,grid,contrast,segments}=draft
  const swatch=notes[group]!
  const [light,dark]=gridColors(draft)
  const change=(next:Partial<PianoTheme>)=>set(s=>({...s,...next}))
  const tone=(value:string)=>change({notes:notes.map((c,i)=>i===group?value:c)})
  useLayoutEffect(()=>{
    const el=dialog.current!
    el.showModal()
    return ()=>el.close()
  },[])
  async function load(source:File) {
    try {
      if(source.size>2048)throw Error('Choose a note color preset smaller than 2 KiB.')
      change({notes:importPalette(await source.text())})
      status('Loaded '+source.name)
    } catch(e){status(e instanceof Error?e.message:'Unable to load this palette.')}
  }
  async function save() {
    try {
      const data=new Blob([exportPalette(notes)],{type:'text/plain'})
      if(await writeExport('Note colors','ncp',data))status('Saved note color preset')
    } catch(e){status(e instanceof Error?e.message:'Unable to save this palette.')}
  }
  function commit() {
    saveAppearance(draft)
    close()
  }
  return <dialog ref={dialog} className="daw-piano-look" aria-label="Piano roll appearance" onKeyDown={e=>{
    e.stopPropagation()
    if(e.key==='Enter'&&(e.ctrlKey||e.metaKey))commit()
  }} onCancel={e=>{e.preventDefault();close()}}>
    <header><Palette size={15}/><b>Piano roll appearance</b><button aria-label="Close" onClick={close}><X size={14}/></button></header>
    <section>
      <div className="look-grid" style={{backgroundColor:light}}>
        {[0,1,2,3,4,5].map((n)=><div key={n} style={{backgroundColor:n===1||n===4?dark:light}}/>)}
        {[2,1,3,0,3,4].map((row,i)=>{
          const c=i===0?swatch:notes[(group+i)%16]!
          return <b key={i} style={{left:100*i/6+'%',top:100*row/6+'%',color:ink(c),background:c,
            borderRadius:draft.rounded?9:2,boxShadow:draft.shadow?'2px 2px 2px #14233388':undefined}}>
            {['E5','F5','D5','G5','D5','C♯5'][i]}
          </b>
        })}
      </div>
      <div className="look-swatches">
        {notes.map((c,i)=><button key={i} aria-pressed={i===group} aria-label={'Note group '+(i+1)}
          style={{background:c,color:ink(c)}} onClick={()=>select(i)}>{i+1}</button>)}
      </div>
      <div className="look-row">
        <label>Group {group+1}<input type="color" aria-label="Group color" value={swatch} onChange={e=>tone(e.target.value)}/></label>
        <output>{swatch.toUpperCase()}</output>
        <button title="Restore this color" onClick={()=>tone(theme.notes[group]!)}><RotateCcw size={13}/>Reset</button>
        <button onClick={()=>change({notes:defaultTheme.notes})}>Default palette</button>
      </div>
      <div className="look-row">
        <input hidden ref={file} type="file" accept=".ncp" aria-label="Import NCP" onChange={e=>{
          const source=e.target.files?.[0]
          e.target.value=''
          if(source)void load(source)
        }}/>
        <button onClick={()=>file.current?.click()}><FolderOpen size={13}/>Open palette…</button>
        <button onClick={()=>void save()}><Download size={13}/>Save as NCP…</button>
      </div>
      <div className="look-row">
        <label>Grid<input type="color" aria-label="Grid color" value={grid} onChange={e=>change({grid:e.target.value})}/></label>
        <label>Contrast<input type="range" aria-label="Grid contrast" min={0} max={75} value={contrast} onChange={e=>change({contrast:+e.target.value})}/></label>
        <output>{contrast}%</output>
        <select aria-label="Time segments" value={segments} onChange={e=>change({segments:+e.target.value})}>
          {[0,1,2,4,8,16].map(n=><option key={n} value={n}>{n?(n===1?'1 bar':n+' bars'):'No bands'}</option>)}
        </select>
      </div>
      <div className="look-checks">
        {(['inverted','shadow','rounded','sticky'] as const).map((k,i)=><label key={k}>
          <input type="checkbox" checked={draft[k]} onChange={e=>change({[k]:e.target.checked})}/>
          {['Invert grid','Note shadow','Rounded notes','Keep labels on screen'][i]}
        </label>)}
      </div>
      <small>{message||'Applies to all Piano rolls on this device.'}</small>
    </section>
    <footer>
      <button onClick={()=>set(defaultTheme)}>Reset all</button>
      <button onClick={close}>Cancel</button>
      <button onClick={commit}><Check size={13}/>Apply</button>
    </footer>
  </dialog>
}
