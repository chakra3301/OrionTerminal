import { useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import { Check, ChevronRight, Headphones, LayoutGrid, ListMusic, Play, Search, Square, Star, X } from 'lucide-react'
import { usePopup } from './controls'
import { useFavorites } from './useFavorites'
import { plugins, projectCatalog, searchCatalog, type Pick } from './catalog'
import type { Project } from './model'
import type { DawAudio } from './audio'
import { wheelTab } from './pickerPreview'
import { canPreview, usePickerPreview } from './usePickerPreview'
import { PickerThumb } from './PickerThumb'
import './picker.css'

type Props={
  player?:DawAudio;project:Project;native:boolean;projectMode:boolean;close:()=>void;switchMode:()=>void
  choose:(item:Pick,where?:{x:number;y:number}|'replace'|'edit')=>void
}
type Drag={id:number;x:number;y:number;item:Pick;moved:boolean}
export function Picker({player,project,native,projectMode,close,switchMode,choose}:Props) {
  const {menu}=usePopup()
  const {favorites,toggleFavorite}=useFavorites()
  const [query,search]=useState('')
  const [tab,select]=useState('All')
  const [active,focus]=useState('')
  const [visible,show]=useState<Set<string>>()
  const grid=useRef<HTMLDivElement>(null)
  const bar=useRef<HTMLInputElement>(null)
  const surface=useRef<HTMLElement>(null)
  const cursor=useRef<HTMLDivElement>(null)
  const drag=useRef<Drag|undefined>(undefined)
  const {entries,connections}=useMemo(()=>projectMode?projectCatalog(project):
    {entries:plugins(native),connections:new Map<string,Set<string>>()},[native,project,projectMode])
  const categories=useMemo(()=>{
    const groups=[...new Set(entries.map(item=>item.group))]
    const tags=[...new Set(entries.map(item=>item.category))].filter(c=>!groups.some(g=>g===c))
    return ['All',...groups,...tags.sort(),'Favorites']
  },[entries])
  const items=useMemo(()=>searchCatalog(entries,query,tab,favorites),[entries,query,tab,favorites])
  const chosen=items.find(i=>i.id===active)??items[0]
  const preview=usePickerPreview(projectMode?player:undefined,project,chosen)
  const now=preview.active&&entries.find(t=>t.id===preview.active)
  const lastWheel=useRef(0)
  useLayoutEffect(()=>{
    const root=surface.current
    if(!root||!projectMode)return
    function wheel(e:WheelEvent) {
      if(e.ctrlKey||e.metaKey||e.altKey||drag.current)return
      const value=e.deltaY||e.deltaX
      if(!value)return
      const panel=grid.current
      if(panel&&panel.scrollHeight>panel.clientHeight+1&&!e.shiftKey&&panel.contains(e.target as Node))return
      const stamp=performance.now()
      e.preventDefault()
      if(stamp-lastWheel.current<165)return
      lastWheel.current=stamp
      focus('')
      select(old=>wheelTab(old,value,categories))
    }
    root.addEventListener('wheel',wheel,{passive:false})
    return ()=>root.removeEventListener('wheel',wheel)
  },[projectMode,categories])
  const related=connections.get(chosen?.id??'')
  const left=items.filter(i=>i.group==='Generators'||i.group==='Patterns')
  const right=items.filter(i=>i.group!=='Generators'&&i.group!=='Patterns')
  const title=projectMode?'Project picker':'Plugin picker'
  const large=items.length>120
  useLayoutEffect(()=>{
    const parent=grid.current
    if(!parent)return
    parent.scrollTop=0
    if(!large||!window.IntersectionObserver)return
    const observer=new IntersectionObserver(rows=>show(previous=>{
      const next=new Set(previous)
      for(const row of rows){
        const id=(row.target as HTMLElement).dataset.tile!
        if(row.isIntersecting)next.add(id)
        else next.delete(id)
      }
      return next
    }),{root:parent,rootMargin:'96px'})
    parent.querySelectorAll('[data-tile]').forEach(node=>observer.observe(node))
    return ()=>observer.disconnect()
  },[items,large])
  function press(e:KeyboardEvent) {
    if(e.key==='Escape'){e.preventDefault();close();return}
    if(e.key==='F8'){
      e.preventDefault()
      if((e.ctrlKey||e.metaKey)===projectMode)close()
      else switchMode()
      return
    }
    if(projectMode&&player&&chosen&&e.code==='Space'&&(e.ctrlKey||e.metaKey||e.altKey)){
      e.preventDefault()
      if(!e.repeat)preview.toggle(chosen)
      return
    }
    if(e.key==='Enter'&&chosen&&(e.target===bar.current||!(e.target as Element).closest('button'))) {
      e.preventDefault()
      choose(chosen,e.shiftKey?'replace':undefined)
      return
    }
    if(e.key==='*'&&chosen){e.preventDefault();toggleFavorite(chosen.id);return}
    if(!chosen||!grid.current)return
    if(!e.key.startsWith('Arrow')&&!['Home','End'].includes(e.key)) {
      if(e.key.length===1&&!e.altKey&&!e.ctrlKey&&!e.metaKey&&e.target!==bar.current) {
        e.preventDefault()
        bar.current?.focus()
        search(query+e.key)
      }
      return
    }
    const nodes=Array.from(grid.current.querySelectorAll<HTMLElement>('[data-tile]'))
    const here=nodes.find(n=>n.dataset.tile===chosen.id)
    if(!here)return
    e.preventDefault()
    let next=here
    if(e.key==='Home'||e.key==='End')next=nodes[e.key==='Home'?0:nodes.length-1]!
    else {
      const vertical=e.key==='ArrowDown'||e.key==='ArrowUp'
      const sign=e.key==='ArrowUp'||e.key==='ArrowLeft'?-1:1
      let best=Infinity
      for(const n of nodes) {
        const dx=n.offsetLeft-here.offsetLeft,dy=n.offsetTop-here.offsetTop
        const forward=sign*(vertical?dy:dx)
        const score=forward+4*Math.abs(vertical?dx:dy)
        if(forward>2&&score<best){next=n;best=score}
      }
    }
    focus(next.dataset.tile!)
    next.scrollIntoView({block:'nearest',inline:'nearest'})
    if(e.target!==bar.current)next.focus({preventScroll:true})
  }
  function reset(){
    drag.current=undefined
    surface.current?.classList.remove('dragging')
  }
  function move(e:PointerEvent) {
    const d=drag.current
    if(!d||e.pointerId!==d.id||!surface.current||!cursor.current)return
    if(!d.moved&&Math.hypot(e.clientX-d.x,e.clientY-d.y)<5)return
    if(!d.moved)preview.stop()
    d.moved=true
    surface.current.classList.add('dragging')
    const rect=surface.current.getBoundingClientRect()
    cursor.current.style.transform='translate('+(e.clientX-rect.left+9)+'px,'+(e.clientY-rect.top+9)+'px)'
    cursor.current.textContent=d.item.name
  }
  function up(e:PointerEvent) {
    const d=drag.current
    if(!d||d.id!==e.pointerId)return
    if(d.moved){
      // Hit test before the overlay starts intercepting the pointer again.
      const target=document.elementFromPoint(e.clientX,e.clientY)
      if(target?.closest('.daw')===surface.current?.closest('.daw'))choose(d.item,{x:e.clientX,y:e.clientY})
      else close()
    }else choose(d.item,e.shiftKey?'replace':undefined)
    reset()
  }
  function tile(item:Pick) {
    const picked=chosen===item,checked=favorites.includes(item.id)
    const linked=related?.has(item.id)
    const audible=projectMode&&player&&canPreview(item)
    const listening=preview.active===item.id
    return <button type="button" key={item.id} data-tile={item.id}
      className={'dw-pick-tile'+(picked?' current':'')+(linked?' linked':'')+(listening?' playing':'')}
      aria-label={item.name} aria-pressed={picked} title={item.name+' · '+item.category+(audible?' · Alt-right-click to preview':'')}
      tabIndex={picked?0:-1}
      onPointerDown={e=>{
        if(audible&&e.button===1){e.preventDefault();preview.toggle(item);return}
        if(e.button||drag.current)return
        e.preventDefault()
        e.currentTarget.setPointerCapture(e.pointerId)
        drag.current={x:e.clientX,y:e.clientY,item,moved:false,id:e.pointerId}
        focus(item.id)
      }} onPointerEnter={()=>{if(!drag.current)focus(item.id)}}
      onFocus={()=>focus(item.id)}
      onContextMenu={e=>{
        if(audible&&e.altKey){e.preventDefault();preview.toggle(item);return}
        menu(e,[
        {text:item.group==='Generators'?'Open in new channel':item.group==='Effects'?'Add to mixer insert':'Select',run:()=>choose(item)},
        ...(audible?[{text:listening?'Stop preview':'Preview',hint:'Ctrl+Space',run:()=>preview.toggle(item)}]:[]),
        ...(item.group==='Generators'&&!['native','font'].includes(item.voice)?
          [{text:'Replace selected channel',run:()=>choose(item,'replace')}]:[]),
        ...(item.group==='Patterns'||item.group==='Channels'?[{text:item.group==='Patterns'&&item.sample&&player?'Open audio editor':'Open Piano roll',run:()=>choose(item,'edit')}]:[]),
        null,{text:'Favorite',checked,run:()=>toggleFavorite(item.id)},
      ])}}
      onClick={e=>{if(e.detail===0)choose(item)}}>
      <div>{(!large||!window.IntersectionObserver||visible?.has(item.id))&&<PickerThumb item={item}/>}
        {listening&&<div className="dw-pick-elapsed" ref={preview.elapsed}/>}
        {linked&&<Check size={18} strokeWidth={3.5}/>}
        {checked&&<Star size={11} fill="currentColor"/>}
      </div>
      <span>{item.name}</span>
    </button>
  }
  return <section className="dw-picker" aria-label={title} role="dialog" ref={surface} onKeyDown={press}
    onContextMenu={e=>{if(!(e.target as Element).closest('button,input')){e.preventDefault();close()}}}
    onPointerMove={move} onPointerUp={up} onPointerCancel={reset} onLostPointerCapture={reset}>
    <div className="dw-pick-ghost" ref={cursor}/>
    <div className="dw-pick-head">
      <button title="Plugin picker (F8)" aria-pressed={!projectMode} onClick={()=>{if(projectMode)switchMode()}}><LayoutGrid size={15}/>Plugins</button>
      <button title="Project picker (⌘F8)" aria-pressed={projectMode} onClick={()=>{if(!projectMode)switchMode()}}><ListMusic size={16}/>Project</button>
      <label><Search size={15}/><input type="search" ref={bar} aria-label={'Search '+(projectMode?'project':'plugins')}
        autoFocus placeholder={projectMode?'Search clips & channels':'Type a plugin name'} value={query} onChange={e=>{search(e.target.value);focus('')}}/></label>
      {projectMode&&<button aria-label="Preview on hover" title={player?'Preview built-in sounds on hover · up to 8 seconds':'Preview unavailable during recording'} aria-pressed={preview.automatic} disabled={!player} onClick={preview.auto}><Headphones size={16}/></button>}
      <span>{items.length} / {entries.length}</span>
      <button title="Close picker" onClick={close}><X size={16}/></button>
    </div>
    <div className="dw-pick-grid" data-sparse={projectMode&&Math.max(left.length,right.length)<=10} ref={grid} onPointerDown={e=>{if(e.target===e.currentTarget)close()}}>
      {!!left.length&&<div><h4>{projectMode?'Patterns & audio clips':'Generators'}</h4><div>{left.map(tile)}</div></div>}
      {!!right.length&&<div><h4>{projectMode?'Channels & automation':'Effects'}</h4><div>{right.map(tile)}</div></div>}
      {!items.length&&<p>{tab==='Favorites'&&!query?'Right-click an item to add a favorite.':'No matches'}</p>}
    </div>
    <div className="dw-pick-info">
      {projectMode&&chosen&&<button className="dw-pick-hear" title={player?'Preview built-in sounds (Ctrl+Space) · Alt-right-click or middle-click a tile':'Preview unavailable during recording'}
        disabled={!player||!now&&!canPreview(chosen)} onClick={()=>now?preview.stop():preview.toggle(chosen)}>
        {now?<Square size={10} fill="currentColor"/>:<Play size={12} fill="currentColor"/>}{now?preview.pending?'Rendering…':'Stop':'Preview'}
      </button>}
      {preview.warning?<span role="alert">{preview.warning}</span>:chosen&&<>
        <button aria-label="Favorite" aria-pressed={favorites.includes(chosen.id)} title="Favorite (*)" onClick={()=>toggleFavorite(chosen.id)}><Star size={14}/></button>
        <strong>{chosen.name}</strong><ChevronRight size={12}/><span>{chosen.category}</span>
        <small>{now?'Preview · '+now.name:projectMode?chosen.hint:'Click to open or drag to a channel, mixer track or effect slot'}</small>
      </>}
    </div>
    <div className="dw-pick-tabs" title={projectMode?"Wheel to change category · Shift-wheel over a scrolling grid":undefined}>{categories.map(c=><button key={c} aria-pressed={c===tab}
      onClick={()=>{select(c);focus('');bar.current?.focus()}}>{c==='Favorites'&&<Star size={11}/>}{c}</button>)}</div>
  </section>
}
