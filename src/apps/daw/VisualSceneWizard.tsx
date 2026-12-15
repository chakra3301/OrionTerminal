import { useEffect, useMemo, useRef, useState } from 'react'
import { Dice5, FolderOpen, Search, X } from 'lucide-react'
import { chooseLibrary, nativeLibrary, fromSelection, type Library } from './library'
import { Tool } from './controls'
import type { Effect, Project } from './model'
import { makeVisual, visualLooks, visualOf } from './visualizer'
import { composeScene, sceneFromFile, sceneParts, wizardEntries, type SceneChoices, type ScenePart, type SceneSource } from './sceneWizard'

type Props={
  fx:Effect;library?:Library;source?:Project
  message:(s:string)=>void;audition:(fx?:Effect)=>void;use:(fx:Effect,name:string)=>void
}
const builtins=visualLooks.map((label,i):SceneSource=>({label,part:'Presets',effect:{
  type:'visualizer',amount:.5,mix:1,enabled:true,visual:makeVisual(i)}}))
const currentSlot=(part:ScenePart)=>part==='Foreground'?'front':part==='Identification'?'caption':'base'
export function VisualWizard({fx,library,source,message,audition,use:commit}:Props){
  const [local,setLocal]=useState<Library>()
  const [part,show]=useState<ScenePart>('Presets')
  const [query,setQuery]=useState('')
  const [choices,select]=useState<SceneChoices>({base:{part:'Presets',label:'Current scene',effect:{...fx,visual:visualOf(fx)}}})
  const [text,write]=useState(()=>[source?.name??'Untitled','',''])
  const [input,route]=useState(-1)
  const [print,toggle]=useState(true)
  const [busy,wait]=useState(false)
  const file=useRef<HTMLInputElement>(null)
  const folder=useRef<HTMLInputElement>(null)
  const token=useRef(0)
  const entries=useMemo(()=>wizardEntries(local??library),[library,local])
  const items=useMemo(()=>[
    ...(part==='Presets'?builtins.map(scene=>({label:scene.label,load:async()=>scene})):[]),
    ...entries.filter(e=>e.part===part).map(e=>({label:e.label,load:async()=>sceneFromFile(await e.entry.file(),e.part)})),
  ].filter(e=>e.label.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase())),[entries,part,query])
  const scene=useMemo(()=>{
    try{return {fx:composeScene(choices,text,input,visualOf(fx),print)}}
    catch(e){return {error:e instanceof Error?e.message:'Could not combine the selected layers.'}}
  },[choices,text,input,fx,print])
  useEffect(()=>{
    audition(scene.fx)
    return ()=>audition(undefined)
  },[scene,audition])
  useEffect(()=>()=>{token.current++},[])
  async function load(task:()=>Promise<SceneSource|Library|undefined>){
    const n=++token.current
    wait(true)
    try{
      const result=await task()
      if(!result||token.current!==n)return
      if('entries'in result){
        setLocal(result)
        message(wizardEntries(result).length+' visualizer presets found.')
      }else{
        select(prev=>result.part==='Presets'?{base:result}:{...prev,[currentSlot(result.part)]:result})
        message('Previewing '+result.label+'. Click Apply to keep this scene.')
      }
    }catch(e){if(token.current===n)message(e instanceof Error?e.message:'Cannot load preset.')}
    finally{if(token.current===n)wait(false)}
  }
  const addLibrary=()=>{
    if(nativeLibrary)void load(()=>chooseLibrary(true))
    else {
      folder.current!.setAttribute('webkitdirectory','')
      folder.current!.click()
    }
  }
  const current=choices[currentSlot(part)]
  return <div className="dv-wizard">
    <div className="dv-scenes">
      <div className="dv-sub">
        <select aria-label="Scene group" value={part} onChange={e=>{show(e.target.value as ScenePart);setQuery('')}}>
          {sceneParts.map(s=><option key={s}>{s}</option>)}
        </select>
        <Tool title="Open visualizer preset" onClick={()=>file.current?.click()}><FolderOpen size={15}/></Tool>
        <Tool title="Random preset" disabled={!items.length} onClick={()=>void load(items[Math.floor(Math.random()*items.length)]!.load)}><Dice5 size={16}/></Tool>
      </div>
      <input type="file" ref={file} hidden accept=".fst" onChange={e=>{
        const f=e.target.files?.[0]
        if(f)void load(()=>sceneFromFile(f,part))
        e.target.value=''
      }}/>
      <input type="file" ref={folder} hidden multiple onChange={e=>{
        const files=Array.from(e.target.files??[])
        if(files.length)void load(async()=>fromSelection(files))
        e.target.value=''
      }}/>
      <label className="dv-find"><Search size={13}/><input value={query} placeholder="Search presets" onChange={e=>setQuery(e.target.value)}/></label>
      <div className="dv-preset-list" aria-label="Wizard presets">
        {items.map((entry,i)=><button key={entry.label+i} aria-pressed={current?.label===entry.label&&part===current.part} onClick={()=>void load(entry.load)}>
          {entry.label}</button>)}
        {!items.length&&<small>{query?'No matches.':'Open a preset or load a local folder.'}</small>}
      </div>
      <button className="dv-btn" onClick={addLibrary}>{nativeLibrary?'Load FL library':'Open preset folder'}</button>
    </div>
    <div className="dv-wizard-edit">
      <b>Template wizard</b>
      {(['base','front','caption'] as const).map((key,i)=><div className="dv-wizard-slot" key={key}>
        <button title={choices[key]?.label} onClick={()=>{show(sceneParts[i+1]!);setQuery('')}}>
          <span>{['Background','Foreground','Identification'][i]}</span>{choices[key]?.label??'None'}
        </button>
        {key!=='base'&&choices[key]&&<Tool title={'Clear '+key} onClick={()=>select({...choices,[key]:undefined})}><X size={13}/></Tool>}
      </div>)}
      <div className="dv-macros">
        {['Song title','Author','Comment'].map((name,i)=><label key={name}>{name}
          <input maxLength={160} value={text[i]} onChange={e=>write(text.map((s,j)=>i===j?e.target.value:s))}/></label>)}
      </div>
      <label><input type="checkbox" checked={print} onChange={e=>toggle(e.target.checked)}/> Add title to scenes without text</label>
      <label>Audio source <select aria-label="Wizard audio source" value={input} onChange={e=>route(+e.target.value)}>
        <option value={-1}>From preset</option>
        <option value={0}>Slot input</option>
        {source?.inserts.slice(1).map((ins,i)=><option value={i+1} key={i}>{i+1} · {ins.name}</option>)}
      </select></label>
      {scene.error&&<small>{scene.error}</small>}
      <div className="dv-sub"><span>{busy?'Loading…':scene.fx?.visual?.layers.length+' layers'}</span>
        <button className="dv-btn primary" disabled={busy||!scene.fx} onClick={()=>scene.fx&&commit(scene.fx,choices.base.label)}>Apply scene</button></div>
    </div>
  </div>
}
