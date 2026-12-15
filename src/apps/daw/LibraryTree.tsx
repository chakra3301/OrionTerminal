import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { AudioLines, ChartSpline, ChevronDown, ChevronRight, FileCode2, FileMusic, Folder, FolderOpen, Link2, Piano, SlidersVertical, Star, Tags } from 'lucide-react'
import { buildTree, isCurvePreset, isMixerPreset, treeRows, type Library } from './library'
import { defaultFilters, filterEntries, fileKey, libraryKinds, loadTags, saveTags, splitTags, type FileKind } from './librarySearch'
import { usePopup } from './controls'
import { scoreAction } from './editorsMusicLibrary'
import { audioExt } from './persistence'
import { useFavorites } from './useFavorites'
import { PreviewPlayer } from './PreviewPlayer'
import type { FilePreview } from './filePreview'
import type { DawAudio } from './audio'
import './library.css'

export const libraryTransfer='application/x-orion-daw-library'
export type LibraryAction='use'|'preview'|'full'|'target'|'replace'|'insert'|'edit'|'scales'|'stamps'
type Props={
  library:Library;query:string;relink:()=>void;need:number;player:DawAudio;bpm:number;full:boolean
  activate:(index:number,action:LibraryAction)=>void
  preview?:FilePreview
  oneFolder?:boolean; rowHeight?:number; initialKind?:FileKind; clearFilter?:()=>void
}
export function LibraryTree({library,query,activate,preview,need,relink,player,bpm,full,oneFolder,rowHeight=22,initialKind='All files',clearFilter}:Props) {
  const {menu,rename,message}=usePopup()
  const {favorites,toggleFavorite}=useFavorites()
  const [open,expand]=useState(()=>new Set(['']))
  const [selected,pick]=useState(-1)
  const [offset,scroll]=useState(0)
  const [height,resize]=useState(800)
  const [tags,save]=useState(()=>loadTags(library))
  const [filter,set]=useState({...defaultFilters,kind:initialKind})
  const viewport=useRef<HTMLDivElement>(null)
  const tree=useMemo(()=>buildTree(library),[library])
  const stars=useMemo(()=>new Set(favorites),[favorites])
  const rows=useMemo(()=>query.trim()||filter.stars||filter.tags.length||filter.kind!=='All files'?
    filterEntries(library,{...filter,query},tags,stars):treeRows(library,tree,open,''),
    [library,tree,open,query,filter,tags,stars])
  const tagList=useMemo(()=>[...new Set([...tags.values()].flat())].sort(),[tags])
  const first=Math.max(0,Math.floor(offset/rowHeight)-6)
  const visible=rows.slice(first,first+Math.ceil(height/rowHeight)+12)
  const update=(index:number,labels:string[])=>{
    const files=new Map(tags)
    const path=library.entries[index]!.relative
    if(labels.length)files.set(path,labels)
    else files.delete(path)
    save(files)
    if(!saveTags(library,files))message('Tags','Could not store the tags on this device. They will be kept for this session.')
    const remaining=new Set([...files.values()].flat())
    set({...filter,tags:filter.tags.filter(t=>remaining.has(t))})
  }
  useLayoutEffect(()=>{
    const node=viewport.current!
    const observer=new ResizeObserver(()=>resize(node.clientHeight))
    observer.observe(node)
    return ()=>observer.disconnect()
  },[])
  useEffect(()=>{viewport.current!.scrollTop=0;scroll(0);pick(-1)},[query,library,filter])
  const toggle=(path:string)=>expand(current=>{
    const next=new Set(current)
    if(next.has(path))next.delete(path)
    else {
      if(oneFolder)for(const name of next)if(!path.startsWith(name+'/'))next.delete(name)
      next.add(path)
    }
    return next
  })
  const audition=(index:number,all=false)=>{
    const file=library.entries[index]!
    if(audioExt.test(file.name)||/\.(?:mid|midi|fsc|fst|orionmix|gmsynth|dmpatch|tbio|mrp)$/i.test(file.name))activate(index,full||all?'full':'preview')
  }
  function openFile(index:number){
    const entry=library.entries[index]
    if(entry)activate(index,scoreAction(entry.relative)??'use')
  }
  function move(key:string) {
    if(key==='Enter'&&selected!==-1){openFile(selected);return}
    const jump=key==='ArrowUp'?-1:1
    let next=rows.findIndex(r=>'index' in r&&r.index===selected)
    if(next===-1&&jump===-1)next=rows.length
    do next+=jump; while(next>=0&&next<rows.length&&!('index' in rows[next]!))
    const target=rows[next]
    if(!target||!('index' in target))return
    if(next*rowHeight<offset)viewport.current!.scrollTop=next*rowHeight
    else if(next*rowHeight+rowHeight>offset+height)viewport.current!.scrollTop=(next+1)*rowHeight-height
    pick(target.index)
    audition(target.index)
  }
  const peek=preview&&library.entries[preview.index]
  return <>
    <div className="dw-folder-heading">
      <button title="Collapse folders and clear filters" onClick={()=>{expand(new Set(['']));set(defaultFilters);clearFilter?.()}}>
        {rows.some(r=>'path' in r)?library.entries.length.toLocaleString():rows.length.toLocaleString()} files
      </button>
      {!!need&&<button title="Find missing samples in this folder" onClick={relink}><Link2 size={12}/> Link {need}</button>}
    </div>
    <div className="dw-file-filters">
      <select aria-label="File type" value={filter.kind} onChange={e=>set({...filter,kind:e.target.value as FileKind})}>
        {libraryKinds.map(k=><option key={k}>{k}</option>)}
      </select>
      <button title="Filter by tags" aria-pressed={!!filter.tags.length} onClick={e=>menu(e,[
        {text:'All tags',checked:!filter.tags.length,run:()=>set({...filter,tags:[]})},
        {text:'Match all selected tags',checked:filter.all,run:()=>set({...filter,all:!filter.all})},null,
        ...tagList.map(t=>({text:t,checked:filter.tags.includes(t),run:()=>set({...filter,tags:filter.tags.includes(t)?filter.tags.filter(x=>x!==t):filter.tags.concat(t)})})),
        ...(!tagList.length?[{text:'Right-click a file to add tags',disabled:true,run:()=>{}}]:[]),
      ])}><Tags size={13}/></button>
      <button title="Show starred files" aria-pressed={filter.stars} onClick={()=>set({...filter,stars:!filter.stars})}><Star size={13}/></button>
    </div>
    <div ref={viewport} className="dw-library-tree files" onScroll={e=>scroll(e.currentTarget.scrollTop)}
      onKeyDown={e=>{
        if(e.key==='Enter'&&selected!==-1||e.key==='ArrowDown'||e.key==='ArrowUp') {
          e.preventDefault()
          move(e.key)
        }
      }} tabIndex={0}>
      <div style={{height:rowHeight*rows.length,paddingTop:first*rowHeight}}>
        {visible.map(row=>{
          const style={height:rowHeight,paddingLeft:Math.min(56,3+row.depth*10)}
          if('path' in row){
            const active=open.has(row.path)
            const Symbol=active?FolderOpen:Folder
            return <button className="dw-folder" key={row.path} aria-expanded={active} title={row.name} style={style}
              onClick={()=>toggle(row.path)}>
              {active?<ChevronDown size={11}/>:<ChevronRight size={11}/>}<span><Symbol size={14}/></span><b>{row.name}</b>
            </button>
          }
          const {index}=row
          const file=library.entries[index]!
          const preset=/\.(?:fst|orionmix|gmsynth|dmpatch|tbio|mrp)$/i.test(file.name)
          const audio=audioExt.test(file.name)
          const score=/\.(?:fsc|mid|midi)$/i.test(file.name)
          const script=/\.(?:pyscript|orionscript)$/i.test(file.name)
          const slot=preset&&isMixerPreset(file.relative)
          const curve=preset&&isCurvePreset(file.relative)
          const Icon=script?FileCode2:audio?AudioLines:slot?SlidersVertical:curve?ChartSpline:preset?Piano:FileMusic
          const id=fileKey(library,file),labels=tags.get(file.relative)
          return <button className={'dw-browser-item'+(selected===index?' selected':'')} title={file.relative+(labels?' · '+labels.join(', '):'')} style={style} key={index}
            draggable onDragStart={e=>{e.dataTransfer.setData(libraryTransfer,String(index));e.dataTransfer.effectAllowed='copy'}}
            onClick={e=>{pick(index);if(e.detail===0)openFile(index);else if(e.detail===1)audition(index,e.altKey)}}
            onDoubleClick={()=>openFile(index)}
            onContextMenu={e=>{pick(index);menu(e,[
              ...(audio||score||preset?[{text:'Preview',run:()=>audition(index,true)}]:[]),
              ...(score?[{text:'Preview with selected channel',run:()=>activate(index,'target')}]:[]),
              {text:script?'Preview in Piano roll scripts…':file.kind==='mixer-track'?'Load on selected mixer track…':slot?'Add to selected mixer insert':curve?'Load automation clip…':audio||preset?'Add to Channel rack':'Open',run:()=>activate(index,'use')},
              ...(!slot&&!curve&&(audio||preset)?[{text:'Replace selected channel',run:()=>activate(index,'replace')}]:[]),
              ...(audio?[{text:'Edit audio as a new channel',run:()=>activate(index,'edit')}]:[]),
              ...(score?[{text:'Insert into current project',run:()=>activate(index,'insert')}]:[]),
              ...(/\.fsc$/i.test(file.name)?[
                {text:'Use as reference scale…',run:()=>activate(index,'scales')},
                {text:'Use as note stamp…',run:()=>activate(index,'stamps')},
              ]:[]),null,
              {text:'Favorite',checked:stars.has(id),run:()=>toggleFavorite(id)},
              {text:labels?'Edit tags…':'Add tags…',run:()=>rename({title:'File tags · separate with commas',value:labels?.join(', ')??'',save:text=>update(index,splitTags(text))})},
              ...(labels?[{text:'Remove tags',run:()=>update(index,[])}]:[]),
            ])}}>
            <Icon size={13}/><span>{file.name}</span>
            {labels&&<Tags size={10}/>}
            {stars.has(id)&&<Star size={10} color="#efbc70" fill="#efbc70"/>}
          </button>
        })}
        {!rows.length&&<small className="dw-browser-tip">No matches in {library.name}</small>}
      </div>
    </div>
    {peek&&<PreviewPlayer key={preview.index} preview={preview} name={peek.name} player={player} bpm={bpm} activate={activate}/>}
  </>
}
