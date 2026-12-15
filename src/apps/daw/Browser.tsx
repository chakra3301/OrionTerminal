import type { DawAudio } from './audio'
import type { FilePreview } from './filePreview'
import { useFavorites } from './useFavorites'
import { memo, useState, useEffect, useMemo, useRef, type MouseEvent, type ReactNode, type CSSProperties } from 'react'
import { Archive, AudioLines, ChevronDown, ChevronRight, ChevronsDownUp, Database, FileAudio, FileCode2, FileMusic, Folder, FolderOpen, Headphones,
  History, Library, ListMusic, Music2, Package, Piano, Plug, Scissors, Search, SlidersVertical, Star, Tags, X } from 'lucide-react'
import { drag, usePopup } from './controls'
import { kits, synths } from './project'
import { clamp, makeChannel, type Channel, type EffectType, type Project, type Voice } from './model'
import type { Recent } from './persistence'
import { LibraryTree, type LibraryAction } from './LibraryTree'
import { isMissing, nativeLibrary, type Library as MusicLibrary } from './library'
import { searchExpression, type FileKind } from './librarySearch'
import { plugins, type Pick } from './catalog'
import { browserPrefs, saveBrowserPrefs } from './browserPrefs'
import { auditionTone, factoryTones, mixerPresets, soundTransfer, userPresetEvent, userTones, type Sound } from './tones'

type Props={
  project:Project; recent:Recent[]; width:number; setWidth:(w:number)=>void; hide:()=>void
  preview:(c:Channel)=>void; add:(voice:Voice,name:string)=>void; chooseChannel:(id:string)=>void; choosePattern:(id:string)=>void
  chooseProject:(id:string)=>void; apply:(kind:EffectType)=>void; sample:()=>void; open:()=>void
  demo:()=>void; replace:(voice:Voice,name:string)=>void; loadFolder:(factory?:boolean)=>void; library?:MusicLibrary
  relink:()=>void; activate:(index:number,action:LibraryAction)=>void
  libraryPreview?:FilePreview; player:DawAudio
  useSound:(item:Sound,target?:'replace')=>void; pickItem:(item:Pick)=>void
  libraries:MusicLibrary[];switchLibrary:(library:MusicLibrary)=>void;showProjects:()=>void
}
type Row = {
  id:string; text:string; icon?:ReactNode; color?:string; action:()=>void; detail?:string; preview?:boolean
  pattern?:string; add?:()=>void; replace?:()=>void; drag?:['voice'|'effect'|'sound', string]
}
type Group={name:string;icon:ReactNode;color:string;rows:Row[];category?:string}
const tabs=[['All',<AudioLines size={15}/>],['Projects',<Folder size={14}/>],['Plugins',<Plug size={14}/>],['Sounds',<Headphones size={14}/>],['Favorites',<Star size={14}/>]] as const
const audio=<AudioLines size={12}/>
const folder=<FolderOpen size={13}/>
const plug=<Plug size={12}/>

export const Browser=memo(function Browser(props:Props) {
  const {menu}=usePopup()
  const [filter,setFilter]=useState('')
  const [prefs,setPrefs]=useState(browserPrefs)
  const [tab,setTab]=useState('All')
  const [kind,setKind]=useState<FileKind>('All files')
  const need=props.project.channels.filter(isMissing).length
  const [expanded,show]=useState<string[]>(['Packs'])
  const [selected,pick]=useState<string>()
  const [custom,refresh]=useState(userTones)
  const {favorites,toggleFavorite}=useFavorites()
  const browser=useRef<HTMLElement>(null)
  const field=useRef<HTMLInputElement>(null)
  const previous=useRef(181)
  const instruments=useMemo(()=>plugins(nativeLibrary&&/Mac/i.test(navigator.platform)),[])
  const change=(patch:Partial<typeof prefs>)=>setPrefs(p=>({...p,...patch}))

  useEffect(()=>{
    const read=()=>refresh(userTones())
    window.addEventListener(userPresetEvent,read)
    window.addEventListener('storage',read)
    return ()=>{window.removeEventListener(userPresetEvent,read);window.removeEventListener('storage',read)}
  },[])
  useEffect(()=>{saveBrowserPrefs(prefs)},[prefs])
  useEffect(()=>{
    const node=browser.current!
    function zoom(e:WheelEvent) {
      if(!e.shiftKey||!(e.deltaY||e.deltaX))return
      e.preventDefault()
      setPrefs(p=>({...p,size:clamp(p.size-Math.sign(e.deltaY||e.deltaX),17,36)}))
    }
    node.addEventListener('wheel',zoom,{passive:false})
    return ()=>node.removeEventListener('wheel',zoom)
  },[])
  function switchTab(next:string) {
    setTab(next);setFilter('');pick(undefined)
    if(next==='Files')setKind('All files')
  }
  useEffect(()=>{if(props.library)switchTab('Files')},[props.library])
  function files(next:FileKind) {
    if(!props.library){props.loadFolder();return}
    switchTab('Files');setKind(next)
  }
  const voiceRows=(list:[Voice,string][])=>list.map(([voice,text]):Row=>({
    id:voice,text,icon:audio,drag:['voice',voice],preview:voice!=='midiout',
    action:()=>voice==='midiout'?props.add(voice,text):props.preview(makeChannel(voice,text,0)),
    ...(voice==='midiout'?{}:{add:()=>props.add(voice,text)}),replace:()=>props.replace(voice,text),
    detail:instruments.find(p=>p.id===voice)?.hint,
  }))
  const soundRows=(library:Sound[])=>library.map((item):Row=>({
    id:item.id,text:item.name,detail:item.instrument,icon:item.kind==='tone'?audio:plug,drag:['sound',item.id],
    ...(item.kind==='tone'?{action:()=>props.preview(auditionTone(item)),preview:true,
      add:()=>props.useSound(item),replace:()=>props.useSound(item,'replace')}:{action:()=>props.useSound(item)}),
  }))
  const rowContext=(e:MouseEvent,row:Row)=>menu(e,[
    {text:row.preview?'Preview':'Open',run:row.action},
    ...(row.add?[{text:'Open in new channel',run:row.add}]:[]),
    ...(row.replace?[{text:'Replace selected channel',run:row.replace}]:[]),
    null,{text:'Favorite',checked:favorites.includes(row.id),run:()=>toggleFavorite(row.id)},
  ])
  const synthRows=voiceRows(synths)
  const libraryAction=(kind:FileKind):Row=>({id:'files.'+kind,text:props.library?'Browse '+kind.toLowerCase()+'…':'Open music folder…',icon:folder,action:()=>files(kind)})
  const samples=props.project.channels.filter(c=>c.sample).map((c):Row=>({id:'audio'+c.id,text:c.name,icon:audio,preview:true,action:()=>props.preview(c)}))
  const items:Group[]=[
    {name:'Current project',icon:<ListMusic/>,color:'#f8aa76',category:'Projects',rows:[
      ...props.project.channels.map((c):Row=>({id:c.id,text:c.name,color:c.color,icon:audio,preview:true,action:()=>{props.chooseChannel(c.id);props.preview(c)}})),
    ]},
    {name:'Patterns',icon:<Piano/>,color:'#aaceb0',category:'Projects',rows:props.project.patterns.map((a):Row=>({
      id:a.id,pattern:a.id,text:a.name,color:a.color,icon:<Piano size={12}/>,action:()=>props.choosePattern(a.id),
    }))},
    {name:'Recent files',icon:<History/>,color:'#a7c98e',category:'Projects',rows:[
      {id:'open',text:'Open from disk…',icon:folder,action:props.open},
      ...props.recent.map((s):Row=>({id:s.id,text:s.name+(s.temporary?' · Temporary':''),icon:<Music2 size={12}/>,action:()=>props.chooseProject(s.id)})),
    ]},
    {name:'Plugin database',icon:<Plug/>,color:'#90b0d6',category:'Plugins',rows:[
      ...synthRows,...instruments.flatMap((item):Row[]=>item.group==='Generators'&&item.category!=='Synth'&&
        ![...synths,...kits].some(([v])=>v===item.voice)?[{id:item.id,text:item.name,detail:item.hint,
          icon:plug,drag:['voice',item.id],action:()=>props.pickItem(item)}]:[]),
    ]},
    {name:'Plugin presets',icon:<Database/>,color:'#c59cde',category:'Sounds',rows:soundRows(factoryTones)},
    {name:'Channel presets',icon:<Tags/>,color:'#d99ba6',category:'Sounds',rows:[libraryAction('Generators'),...soundRows(custom)]},
    {name:'Mixer presets',icon:<SlidersVertical/>,color:'#e0a8bf',category:'Plugins',rows:[libraryAction('Effects'),...soundRows(mixerPresets)]},
    {name:'Mixer effects',icon:<Plug/>,color:'#db8996',category:'Plugins',
      rows:instruments.flatMap((item):Row[]=>item.group==='Effects'?[{id:item.id,text:item.name,detail:item.hint,
        icon:plug,action:()=>props.apply(item.fx),drag:['effect',item.fx]}]:[])},
    {name:'Scores',icon:<FileMusic/>,color:'#9fc8dc',category:'Projects',rows:[libraryAction('Scores'),{id:'open-fsc',text:'Open MIDI or FSC…',icon:folder,action:props.open}]},
    {name:'Piano roll scripts',icon:<FileCode2/>,color:'#9ac9b6',category:'Projects',rows:[libraryAction('Scripts')]},
    {name:'Backup',icon:<Archive/>,color:'#ada9a1',category:'Projects',rows:[{id:'versions',text:'Project versions…',icon:<History size={12}/>,action:props.showProjects}]},
    {name:'Instruments',icon:<Piano/>,color:'#bba1d5',category:'Sounds',rows:synthRows},
    {name:'Packs',icon:<Package/>,color:'#dcc38d',category:'Sounds',rows:voiceRows(kits)},
    {name:'Projects',icon:<Library/>,color:'#8eb6d2',category:'Projects',rows:[
      {id:'afterglow',text:'Afterglow',icon:<Music2 size={12}/>,action:props.demo},libraryAction('Projects'),
    ]},
    {name:'Sliced beats',icon:<Scissors/>,color:'#90c3ac',category:'Sounds',rows:[
      {id:'addslice',text:'Add Slicer…',icon:plug,action:()=>props.pickItem(instruments.find(p=>p.id==='slicer')!)},
      ...props.project.channels.filter(c=>c.slices).map((c):Row=>({id:'slice'+c.id,text:c.name,icon:audio,action:()=>props.chooseChannel(c.id)})),
    ]},
    {name:'Soundfonts',icon:<Piano/>,color:'#8ab6ce',category:'Sounds',rows:[
      {id:'sf2',text:'Open SoundFont 2…',icon:plug,action:()=>props.pickItem(instruments.find(p=>p.id==='font')!)},libraryAction('SoundFonts'),
    ]},
    {name:'User samples',icon:<FileAudio/>,color:'#8dbecc',category:'Sounds',rows:[
      {id:'import',text:'Import audio…',icon:<FileAudio size={12}/>,action:props.sample},
      {id:'folder',text:'Open music folder…',icon:folder,action:()=>props.loadFolder()},
      ...(props.library?[libraryAction('Samples')]:[]),
      ...(nativeLibrary?[{id:'factory',text:'FL Studio library',icon:<Package size={12}/>,action:()=>props.loadFolder(true)}]:[]),
      ...(need?[{id:'relink',text:'Link '+need+' missing samples…',icon:<FileAudio size={12}/>,action:props.relink}]:[]),
      ...samples,
    ]},
    ...props.libraries.map((lib,i)=>({name:lib.name,icon:<Folder/>,color:'#e5bd89',category:'Files',rows:[
      {id:'lib.'+i,text:'Open '+lib.name,icon:folder,action:()=>lib===props.library?files('All files'):props.switchLibrary(lib)},
    ]})),
  ]
  const search=filter.trim()
  const match=searchExpression(search)
  const seen=new Set<string>()
  const list=items.flatMap(({rows,...group},index)=>{
    if(tab!=='Favorites'&&tab!=='All'&&tab!==group.category)return []
    const matches=rows.filter(row=>{
      if((tab==='Favorites'&&!favorites.includes(row.id))||((tab==='Favorites'||search)&&seen.has(row.id)))return false
      if(search&&!match([row.text,row.detail,group.name].join(' ')))return false
      seen.add(row.id)
      return true
    })
    if(!matches.length)return []
    const key=group.category==='Files'?group.name+index:group.name
    return [{...group,key,rows:matches,open:!!search||expanded.includes(key)}]
  })
  const active=list.flatMap(group=>group.open?group.rows:[])
  function step(key:string) {
    const tree=browser.current?.querySelector<HTMLElement>('.dw-library-tree')
    if(!tree)return
    if(tab==='Files'){
      tree.dispatchEvent(new KeyboardEvent('keydown',{key,bubbles:true}))
      return
    }
    const index=active.findIndex(row=>row.id===selected)
    const next=key==='Enter'?Math.max(0,index):key==='ArrowUp'?(index<=0?active.length-1:index-1):(index+1)%active.length
    const row=active[next]
    if(!row)return
    pick(row.id)
    tree.querySelectorAll<HTMLElement>('.dw-browser-item')[next]?.scrollIntoView({block:'nearest'})
    if(key==='Enter')(row.add??row.action)()
    else if(row.preview)row.action()
  }
  const options=(e:MouseEvent)=>menu(e,[
    {text:'Find…',hint:'⌘F',run:()=>{field.current?.focus();field.current?.select()}},
    {text:'Collapse all',run:()=>{show([]);switchTab('All')}},
    {text:'Expand all',run:()=>{show(list.map(g=>g.key));change({one:false})}},null,
    {text:'Show only one folder',checked:prefs.one,run:()=>{if(!prefs.one)show(a=>a.slice(-1));change({one:!prefs.one})}},
    {text:'Full sample preview',checked:prefs.full,run:()=>change({full:!prefs.full})},
    {text:'Auto-hide',checked:prefs.autoHide,run:()=>change({autoHide:!prefs.autoHide})},
    {text:'Dock on right',checked:prefs.right,run:()=>change({right:!prefs.right})},
    {text:'Reset item size',hint:'⇧ Scroll',run:()=>change({size:22})},null,
    {text:'Choose music folder…',run:()=>props.loadFolder()},
    ...(nativeLibrary?[{text:'FL Studio library',run:()=>props.loadFolder(true)}]:[]),
    ...props.libraries.map(lib=>({text:lib.name,checked:lib===props.library,run:()=>lib===props.library?files('All files'):props.switchLibrary(lib)})),
  ])
  function swapWidth() {
    const target=previous.current===props.width&&props.width===181?266:previous.current
    previous.current=props.width
    props.setWidth(target)
  }
  return <aside ref={browser} className={'dw-browser'+(prefs.right?' right':'')+(prefs.autoHide?' auto':'')}
    style={{width:props.width,'--dw-item-size':prefs.size+'px'} as CSSProperties} aria-label="Browser"
    onKeyDown={e=>{
      if(e.target instanceof HTMLSelectElement)return
      if(e.key==='Escape'){if(filter)setFilter('');else (e.target as HTMLElement).blur();e.preventDefault();return}
      const key=e.key==='F3'?e.shiftKey?'ArrowUp':'ArrowDown':e.key
      if(tab==='Files'&&e.target!==field.current&&e.key!=='F3')return
      if(key!=='ArrowDown'&&key!=='ArrowUp'&&!(key==='Enter'&&e.target===field.current))return
      e.preventDefault()
      step(key)
    }}>
    <div className="dw-cap">
      <button title="Browser options" onClick={options}><ChevronDown size={14}/></button>
      <button title="Collapse all" onClick={()=>{show([]);switchTab('All')}}><ChevronsDownUp size={13}/></button>
      <b onContextMenu={options} title="Browser · drag to either side" onPointerDown={e=>{
        if(e.button!==0)return
        const bounds=browser.current!.parentElement!.getBoundingClientRect()
        drag(e,(dx,_,ev)=>{if(Math.abs(dx)>12)change({right:ev.clientX>bounds.left+bounds.width/2})})
      }}>Browser</b>
      <button title="Open music folder" onClick={()=>props.loadFolder()}><FolderOpen size={14}/></button>
      <button title="Hide Browser" onClick={props.hide}><X size={13}/></button>
    </div>
    <div className="dw-library-tabs">{tabs.map(([name,icon])=><button key={name} title={name} aria-label={name} aria-pressed={tab===name}
      onClick={()=>{switchTab(name);if(name!=='All')show(prefs.one?[]:items.map(i=>i.name))}}>{icon}</button>)}
      {props.library&&<button title={props.library.name} aria-pressed={tab==='Files'} onClick={()=>switchTab('Files')} onContextMenu={options}><FolderOpen size={14}/></button>}
    </div>
    {props.library&&tab==='Files'?<LibraryTree key={(props.library.root??props.library.name)+kind} library={props.library} player={props.player} full={prefs.full}
      rowHeight={prefs.size} oneFolder={prefs.one} initialKind={kind} clearFilter={()=>setFilter('')} bpm={props.project.bpm} query={filter}
      relink={props.relink} need={need} activate={props.activate} preview={props.libraryPreview}/>:<div className="dw-library-tree">
      {list.map(({name,icon,rows,color,key,open})=><div key={key}>
          <button className="dw-folder" style={{color}} aria-expanded={open} onClick={()=>{
            if(search)setFilter('')
            show(a=>open?a.filter(n=>n!==key):prefs.one?[key]:a.concat(key))
          }}>
            {open?<ChevronDown size={11}/>:<ChevronRight size={11}/>}
            <span style={{color}}>{icon}</span>{name}
          </button>
          {open&&rows.map(row=><button key={row.id} className={'dw-browser-item'+(row.id===selected?' selected':'')} style={{color:row.color}}
            draggable={!!(row.drag||row.pattern)} title={[row.text,row.detail,row.add?'Click to preview, double-click to add':''].filter(Boolean).join(' · ')}
            onDragStart={e=>{
              if(row.drag)e.dataTransfer.setData(row.drag[0]==='sound'?soundTransfer:'application/x-daw-'+row.drag[0],row.drag[1])
              if(row.pattern)e.dataTransfer.setData('application/x-orion-pattern',row.pattern)
            }}
            onClick={e=>{pick(row.id);if(e.detail<=1)row.action()}}
            onDoubleClick={row.add} onContextMenu={e=>rowContext(e,row)}>
            {row.icon}<span>{row.text}</span>{favorites.includes(row.id)&&<Star size={10} fill="#efbc70"/>}
          </button>)}
        </div>)}
      {!list.length&&<small className="dw-browser-tip">{tab==='Favorites'?'Right-click a sound to add it here.':'No matches'}</small>}
    </div>}
    <label className="dw-search"><Search size={14}/><input ref={field} type="search" aria-label="Search browser" placeholder="Search"
      title="Find · AND, OR, NOT and * · F3 finds next" value={filter} onChange={e=>{setFilter(e.target.value);pick(undefined)}}/></label>
    <div className="dw-browser-grab" title="Resize Browser" onContextMenu={swapWidth} onDoubleClick={()=>props.setWidth(181)} onPointerDown={e=>{
      if(e.button!==0)return
      previous.current=props.width
      drag(e,dx=>props.setWidth(props.width+(prefs.right?-dx:dx)))
    }}/>
  </aside>
})
