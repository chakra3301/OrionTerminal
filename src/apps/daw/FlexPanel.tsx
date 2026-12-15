import { useEffect, useMemo, useRef, useState, type MouseEvent, type ReactNode } from 'react'
import { invoke, isTauri } from '@tauri-apps/api/core'
import { ChevronLeft, ChevronRight, FolderOpen, Library, Lock, Search, Star, Unlock, Volume2 } from 'lucide-react'
import { chTarget, matches } from './automation'
import { mixerLevel, type MixerControls } from './MixerLevel'
import { defaultFlex, flexFilterNames, flexLabelAt, flexMacros, flexNames, flexTone, type FlexPack } from './flex'
import { flexDirectory } from './flexPack'
import { Knob, Tool, usePopup } from './controls'
import { uid, type Automation, type Channel } from './model'
import type { Edit } from './project'
import './flex.css'

type Props={
  channel:Channel; controls:MixerControls; lanes:Automation[]; edit:Edit
  preview:(ch:Channel)=>void
}
type Draw=(value:number,set:(x:number,g?:string)=>void,menu:(e:MouseEvent)=>void)=>ReactNode
type Entry={pack:string;preset:string}
const groups=['Macros','Envelope','Filter','Delay','Room','Output']
const favoritesKey='orion.studio.flex.favorites'
const key=(s:Entry)=>s.pack+'/'+s.preset
const imported=new Map<string,FlexPack>()
function remembered():string[] {
  try{
    const entries=JSON.parse(localStorage.getItem(favoritesKey)??'[]')
    return Array.isArray(entries)?entries.filter(k=>typeof k==='string').slice(-1024):[]
  }catch{return []}
}
function withCurrent(packs:FlexPack[],current:Entry) {
  const all=[...packs.flatMap(({pack,presets})=>presets.map(preset=>({pack,preset})))]
  if(!all.some(r=>key(r)===key(current)))all.unshift({pack:current.pack,preset:current.preset})
  return all
}

export function FlexPanel({channel:c,controls,lanes,edit,preview}:Props) {
  const patch=c.flex??defaultFlex()
  const [page,setPage]=useState(0)
  const [browser,browse]=useState(false)
  const [locked,lock]=useState(false)
  const [pack,showPack]=useState('')
  const [find,query]=useState('')
  const [stars,setStars]=useState(remembered)
  const [onlyStarred,filterStars]=useState(false)
  const [local,setLocal]=useState<FlexPack[]>([])
  const [selected,setSelected]=useState<FlexPack[]>(()=>[...imported.values()])
  const {message}=usePopup()
  const input=useRef<HTMLInputElement>(null)
  const gesture=useRef<string|undefined>(undefined)
  useEffect(()=>{
    if(!isTauri())return
    let closed=false
    invoke<FlexPack[]>('daw_flex_catalog').then(packs=>{if(!closed)setLocal(packs)}).catch(()=>{})
    return ()=>{closed=true}
  },[])
  const packs=useMemo(()=>[...new Map([...local,...selected].map(s=>[s.pack,s])).values()],[local,selected])
  const items=useMemo(()=>withCurrent(packs,patch),[packs,patch.pack,patch.preset])
  const shown=useMemo(()=>{
    const favor=new Set(stars),search=find.trim().toLowerCase()
    return items.filter(s=>(!pack||s.pack===pack)&&(!onlyStarred||favor.has(key(s)))&&
      (!search||(s.pack+' '+s.preset+' '+flexTone(s)).toLowerCase().includes(search)))
  },[stars,pack,items,onlyStarred,find])
  const index=shown.findIndex(item=>key(patch)===key(item))
  const starred=stars.includes(key(patch))
  const choose=(item?:Entry)=>{
    if(!item)return
    if(key(item)===key(patch)){preview(c);return}
    const flex=defaultFlex(item.pack,item.preset)
    if(locked)flex.values=patch.values.slice()
    edit(p=>{
      const channel=p.channels.find(r=>r.id===c.id)
      if(channel)channel.flex=flex
    })
    preview({...c,flex})
  }
  const next=(d:number)=>choose(shown[(index<0?d>0?0:shown.length-1:(index+d+shown.length)%shown.length)])
  const favorite=()=>{
    const updated=starred?stars.filter(v=>v!==key(patch)):[...stars,key(patch)].slice(-1024)
    setStars(updated)
    try{localStorage.setItem(favoritesKey,JSON.stringify(updated))}catch{}
  }
  const add=async(file?:File)=>{
    if(!file)return
    try{
      const data=await flexDirectory(file)
      imported.set(data.pack,data)
      if(imported.size>32)imported.delete(imported.keys().next().value!)
      setSelected([...imported.values()])
      showPack(data.pack)
      filterStars(false)
      query('')
      browse(true)
    }catch(e){message('Unable to read FLEX names',e instanceof Error?e.message:String(e))}
  }
  const initial=defaultFlex(patch.pack,patch.preset).values
  const control=(i:number,draw:Draw)=>{
    const t={insert:c.insert,target:chTarget(c.id,`flex${i}`)}
    return mixerLevel(patch.values[i]!,lanes.find(a=>matches(a,t)),controls,
      v=>draw(v,(n,g)=>controls.change(t,n,g),e=>controls.menu(e,t)))
  }
  const dial=(i:number,name=flexNames[i]!.split(' ').at(-1)!)=>control(i,(v,set,menu)=>
    <label className="dw-flx-dial"><span>{name}</span>
      <Knob title={'FLEX '+flexNames[i]} size={32} value={v} set={set} menu={menu} reset={initial[i]}
        step={i===39?1/48:i===24?1/3:i===43?1/15:.001} display={x=>flexLabelAt(i,x)}/>
      <output>{flexLabelAt(i,v)}</output>
    </label>)
  const toggle=(i:number)=>control(i,(v,set,menu)=>
    <button type="button" className="dw-flx-switch" aria-pressed={v>=.5} onContextMenu={menu} onClick={()=>set(v<.5?1:0)}>
      <i/>{flexNames[i]}</button>)
  const bar=(i:number,name:string)=><div className="dw-flx-bar" key={i}>
    {control(i,(v,set,menu)=><>
      <span>{name}</span>
      <input type="range" aria-label={'FLEX '+flexNames[i]} title={name+' · '+flexLabelAt(i,v)} min={0} max={1} step={.001}
        value={v} onPointerDown={()=>{gesture.current=uid()}} onPointerUp={()=>{gesture.current=undefined}}
        onBlur={()=>{gesture.current=undefined}} onDoubleClick={()=>set(initial[i]!)}
        onChange={e=>set(+e.target.value,gesture.current)} onContextMenu={menu}/>
      <output>{flexLabelAt(i,v)}</output>
    </>)}
  </div>
  const env=(i:number)=>['A','H','D','S','R'].map((label,j)=>bar(i+j,label))
  return <div className="dw-flx">
    <header>
      <Tool title="Browse FLEX presets" active={browser} onClick={()=>browse(!browser)}><Library size={14}/></Tool>
      <Tool title="Previous FLEX preset" disabled={!shown.length} onClick={()=>next(-1)}><ChevronLeft size={14}/></Tool>
      <button className="dw-flx-name" onClick={()=>browse(!browser)} title="Browse packs">
        <strong>{patch.preset||'Untitled'}</strong><small>{patch.pack||'FLEX'}</small>
      </button>
      <Tool title="Next FLEX preset" disabled={!shown.length} onClick={()=>next(1)}><ChevronRight size={14}/></Tool>
      <Tool title="Favorite this FLEX preset" active={starred} onClick={favorite}><Star size={14} fill={starred?'currentColor':'none'}/></Tool>
      <Tool title="Keep controls when changing presets" active={locked} onClick={()=>lock(!locked)}>
        {locked?<Lock size={13}/>:<Unlock size={13}/>}
      </Tool>
      <Tool title="Preview Orion sound" onClick={()=>preview(c)}><Volume2 size={15}/></Tool>
    </header>
    <input hidden type="file" ref={input} accept=".flexpack" onChange={e=>{void add(e.target.files?.[0]);e.target.value=''}}/>
    {browser?<section className="dw-flx-library">
      <div className="dw-flx-search">
        <select aria-label="FLEX pack" value={pack} onChange={e=>showPack(e.target.value)}>
          <option value="">All packs</option>{packs.map(row=><option key={row.pack}>{row.pack}</option>)}
        </select>
        <Tool title="Open FLEX pack directory" onClick={()=>input.current?.click()}><FolderOpen size={14}/></Tool>
        <label><Search size={12}/><input type="search" placeholder="Find a sound" aria-label="Find FLEX preset"
          value={find} onChange={e=>query(e.target.value)} onKeyDown={e=>{if(e.key==='Enter')choose(shown[0])}}/></label>
        <Tool active={onlyStarred} title="Only favorites" onClick={()=>filterStars(!onlyStarred)}><Star size={12}/></Tool>
      </div>
      <div className="dw-flx-list">
        {!packs.length&&<button className="dw-flx-open" onClick={()=>input.current?.click()}>Open a .flexpack to browse local preset names</button>}
        {!shown.length&&<span>No matching sounds</span>}
        {shown.map(item=><button title={item.pack+' / '+item.preset} key={key(item)} aria-pressed={key(item)===key(patch)}
          onClick={()=>choose(item)} onDoubleClick={()=>browse(false)}><span>{stars.includes(key(item))?'★ ':''}{item.preset||'Untitled'}</span>
          <small>{flexTone(item)}</small></button>)}
      </div>
      <button className="dw-flx-back" onClick={()=>browse(false)}>Edit sound · {shown.length} presets</button>
    </section>:<>
      <nav>{groups.map((text,i)=><button key={text} aria-pressed={page===i} onClick={()=>setPage(i)}>{text}</button>)}</nav>
      <section className="dw-flx-body">
        {page===0?<div className="dw-flx-sliders">{flexMacros(patch).map((name,k)=>bar(k+10,name))}</div>:
          page===1?<><fieldset><legend>Volume</legend><div className="dw-flx-sliders">{env(0)}</div></fieldset>
           <fieldset><legend>Filter</legend><div className="dw-flx-sliders">{env(5)}</div></fieldset></>:
          page===2?<><fieldset><legend>Voice</legend><div className="dw-flx-dials">{dial(18,'Cutoff')}{dial(19,'Res')}{dial(20,'Env')}</div></fieldset>
            <fieldset><legend>{toggle(40)}</legend><div className="dw-flx-dials">{dial(21,'Cutoff')}{dial(22,'Res')}</div>
             {control(23,(v,set,menu)=><select aria-label="FLEX master filter type" onContextMenu={menu}
               value={Math.round(31*v)} onChange={e=>set(+e.target.value/31)}>
               {flexFilterNames.map((s,i)=><option value={i} key={s}>{s}</option>)}
             </select>)}</fieldset></>:
          page===3?<fieldset><legend>{toggle(37)}</legend><div className="dw-flx-dials">
            {dial(24,'Mode')}{dial(26,'Time')}{dial(27,'Feed')}{dial(28,'Mod')}{dial(29,'Color')}{dial(25,'Mix')}
          </div></fieldset>:
          page===4?<fieldset><legend>{toggle(38)}</legend><div className="dw-flx-dials">
            {dial(32,'Size')}{dial(31,'Decay')}{dial(44,'Color')}{dial(33,'Mod')}{dial(34,'Rate')}{dial(30,'Mix')}
          </div></fieldset>:
          <><fieldset><legend>Tuning</legend><div className="dw-flx-dials">{dial(39,'Pitch')}</div></fieldset>
            <fieldset style={{flex:3}}><legend>{toggle(41)}</legend><div className="dw-flx-dials">
            {dial(43,'Mode')}{dial(35,'Drive')}{dial(42,'Mix')}{dial(36,'Output')}</div></fieldset></>}
      </section>
    </>}
    <footer title="Orion synthesizes a new sound. FL Studio uses the matching pack on export.">
      Orion {flexTone(patch)} · Approximate sound and macros <b>FLEX</b>
    </footer>
  </div>
}
