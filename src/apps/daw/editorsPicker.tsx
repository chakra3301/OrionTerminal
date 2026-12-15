import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type MouseEvent } from 'react'
import { AudioWaveform, ChevronDown, Piano, Plus, Search, Spline } from 'lucide-react'
import { matches, type Target } from './automation'
import { drag, usePopup } from './controls'
import { valueAt } from './audioPlan'
import { clamp, uid, type Automation, type Channel, type Pattern, type Project } from './model'
import { automationTransfer, clipSpan, placementLabels } from './editorsPlacement'
import { audioPattern, pickerUsage, reorderPattern } from './editorsSources'
import type { EditorProps } from './Editors'
import './editorsPicker.css'

export const Score = memo(function Score({path, events, length, offset=0, width, repeat=true}: {path: string; events?:string; length: number; offset?: number; width: number; repeat?:boolean}) {
  const [id] = useState(() => 'score-' + uid())
  if (!path&&!events) return null
  const drawing=<>
    {events&&<path className="daw-ed-events" d={events} fill="currentColor" opacity={path?.27:.6}/>}
    {path&&(path.endsWith('Z') ? <path d={path} fill="currentColor"/> : <path d={path} stroke="currentColor" strokeWidth="7" fill="none"/>)}
  </>
  return <svg aria-hidden="true" className="daw-ed-score" viewBox={offset+' 0 '+width+' 100'} preserveAspectRatio="none">
    {repeat&&offset+width>length+1e-8?<><defs>
      <pattern id={id} width={length} height="100" patternUnits="userSpaceOnUse">{drawing}</pattern>
    </defs>
    <rect x={offset} width={width} height="100" fill={'url(#'+id+')'}/></>:drawing}
  </svg>
})

type Props={
  project:Project; paths:Map<string,string>; envelopes:Map<string,string>; audio:Map<string,Channel>; selected:string
  hear:(a:Pattern,pointer?:number)=>void; playing?:string
  select:EditorProps['selectPattern']; open:EditorProps['openPiano']; add:()=>void
  context:(e:MouseEvent,p:Pattern,c?:undefined,patterns?:Set<string>)=>void; rename:(p:Pattern)=>void
  openWave?:EditorProps['openWave']; edit:EditorProps['edit']
  lane?:Target; focus:(lane?:Target)=>void; source?:string; pick:(a?:Automation)=>void; menuLane:(e:MouseEvent,a:Automation)=>void
}
const tabs=[['Patterns',Piano],['Audio clips',AudioWaveform],['Automation clips',Spline]] as const
type Mode=typeof tabs[number][0]
const orders=['Project order','Name','Color','Mixer track'] as const
type Order=typeof orders[number]
type Source={a:Pattern;count:number;sample?:Channel}
const midiType='application/x-orion-pattern'
export const patternBatch='application/x-orion-pattern-list'

function listLanes(p:Project) {
  return [...placementLabels(p).values()].map(({lane:a,name,color})=>{
    const path:string[]=[]
    const length=clipSpan(a,p)
    for(let x=0;x<=64;x++)path.push(x+','+Math.round(26-24*valueAt(a.points,x*length/64)))
    return {a,name,color,path:path.join(' ')}
  })
}

export const Picker=memo(function Picker({project,paths,envelopes,audio,hear,playing,selected,select,open,add,context,rename,openWave,edit,lane,focus,source,pick,menuLane}:Props){
  const {menu,message}=usePopup()
  const isAudio=audio.has(selected)
  const [tab,setTab]=useState<Mode>(isAudio?'Audio clips':'Patterns')
  const last=useRef<Partial<Record<Mode,string>>>({})
  const [query,setQuery]=useState('')
  const [order,sort]=useState<Order>('Project order')
  const [unused,setUnused]=useState(false)
  const [marked,mark]=useState(new Set<string>())
  const anchor=useRef(selected)
  const [width,resize]=useState<number>()
  const [right,placeRight]=useState(false)
  const [showEmpty,empty]=useState(true)
  const [rearrange,allowRearrange]=useState(true)
  const [numbered,number]=useState(false)
  const list=useRef<HTMLDivElement>(null)
  const automation=tab==='Automation clips'
  const samples=tab==='Audio clips'
  const text=query.trim().toLowerCase()
  const show=(mode:Mode)=>{setTab(mode);setQuery('');setUnused(false)}
  useEffect(()=>{
    const mode=isAudio?'Audio clips':'Patterns'
    anchor.current=selected
    mark(new Set())
    last.current[mode]=selected
    if(source)last.current['Automation clips']=source
    show(source?'Automation clips':mode)
  },[selected,source,isAudio])

  function activate(mode:Mode) {
    mark(new Set())
    show(mode)
    const previous=last.current[mode]
    if(mode==='Automation clips') {
      const target=project.automation.find(a=>a.id===previous)??project.automation[0]
      if(target)pick(target)
      else focus()
      return
    }
    const choices=project.patterns.filter(a=>audio.has(a.id)===(mode==='Audio clips'))
    const target=choices.find(a=>a.id===previous)??choices[0]
    if(target)select(target.id)
  }
  const usage=useMemo(()=>pickerUsage(project),[project.clips,project.alternates])
  const numbers=useMemo(()=>new Map(project.patterns.map((a,i)=>[a.id,i+1])),[project.patterns])
  const sources=useMemo(()=>{
    const rows:Source[]=[]
    for(const a of project.patterns) {
      const sample=audio.get(a.id)
      if(samples!==!!sample||unused&&usage.used.has(a.id))continue
      if(!showEmpty&&!a.notes.length&&!a.events?.length)continue
      if(text.startsWith('#')?String(numbers.get(a.id))!==text.slice(1):!a.name.toLowerCase().includes(text))continue
      rows.push({a,count:usage.current.get(a.id)??0,sample})
    }
    if(order==='Name')rows.sort((a,b)=>a.a.name.localeCompare(b.a.name,undefined,{numeric:true}))
    if(order==='Color')rows.sort((a,b)=>a.a.color.localeCompare(b.a.color))
    if(order==='Mixer track')rows.sort((a,b)=>(a.sample?.insert??0)-(b.sample?.insert??0))
    return rows
  },[usage,numbers,project.patterns,audio,samples,text,unused,order,showEmpty])
  const lanes=useMemo(()=>{
    if(!automation)return []
    const found=listLanes(project).filter(row=>row.name.toLowerCase().includes(text)&&(!unused||!row.a.clips?.length))
    if(order==='Name')found.sort((a,b)=>a.name.localeCompare(b.name,undefined,{numeric:true}))
    if(order==='Color')found.sort((a,b)=>a.color.localeCompare(b.color))
    if(order==='Mixer track')found.sort((a,b)=>a.a.insert-b.a.insert)
    return found
  },[automation,project,text,unused,order])
  // A mounted SVG per hidden pattern multiplied render and scroll costs on
  // large factory projects. Keep only the current page plus a short overscan.
  const total=automation?lanes.length:sources.length
  const [viewport,setViewport]=useState({first:0,size:24})
  const rowSize=31
  const virtual=total>48
  const first=virtual?Math.max(0,Math.min(total-viewport.size,viewport.first)-5):0
  const past=virtual?Math.min(total,first+viewport.size+10):total
  const pendingFocus=useRef<number|undefined>(undefined)
  function refreshWindow() {
    const el=list.current
    if(!el)return
    const first=Math.floor(el.scrollTop/rowSize),size=Math.ceil(el.clientHeight/rowSize)
    setViewport(v=>v.first===first&&v.size===size?v:{first,size})
  }
  useLayoutEffect(()=>{
    const el=list.current!
    const resize=new ResizeObserver(refreshWindow)
    resize.observe(el)
    refreshWindow()
    return ()=>resize.disconnect()
  },[])
  useLayoutEffect(()=>{
    const el=list.current
    if(!el)return
    const index=automation?lanes.findIndex(({a})=>source?source===a.id:!!lane&&matches(a,lane)):sources.findIndex(row=>row.a.id===selected)
    const top=Math.max(0,index)*rowSize+3
    if(top<el.scrollTop||top+rowSize>el.scrollTop+el.clientHeight)
      el.scrollTop=Math.max(0,top-el.clientHeight/2)
    refreshWindow()
  },[tab,selected,lane,source,order,text,unused,total])
  useLayoutEffect(()=>{
    if(pendingFocus.current===undefined)return
    const target=list.current?.querySelector<HTMLButtonElement>('[data-index="'+pendingFocus.current+'"]')
    target?.focus({preventScroll:true})
    if(target)pendingFocus.current=undefined
  })
  function go(index:number) {
    const el=list.current!
    const top=index*rowSize+3
    if(top<el.scrollTop||top+rowSize>el.scrollTop+el.clientHeight)el.scrollTop=Math.max(0,top-el.clientHeight/2)
    const node=el.querySelector<HTMLButtonElement>('[data-index="'+index+'"]')
    if(node)node.focus({preventScroll:true})
    else pendingFocus.current=index
    refreshWindow()
  }
  function markPatterns(mode:Mode,unusedOnly:boolean) {
    const all=project.patterns.filter(a=>audio.has(a.id)===(mode==='Audio clips')&&(!unusedOnly||!usage.used.has(a.id))&&
      (showEmpty||a.notes.length||a.events?.length))
    show(mode)
    if(!all.length)return message('Clip picker',unusedOnly?'All clips here are used in an arrangement.':'No clips match this filter.')
    mark(new Set(all.map(a=>a.id)))
  }
  function sortMenu(e:MouseEvent,mode:Mode=tab) {
    menu(e,[
      ...mode==='Automation clips'?[]:[
        {text:'Select all',hint:'⇧Click',run:()=>markPatterns(mode,false)},
        {text:'Select unused',run:()=>markPatterns(mode,true)},
      ],
      {text:'Show unused only',checked:unused,run:()=>{mark(new Set());setUnused(!unused)}},null,
      ...orders.slice(0,mode==='Patterns'?3:4).map(name=>({text:name,checked:order===name,run:()=>sort(name)})),null,
      {text:'Show on right side',checked:right,run:()=>placeRight(!right)},
      {text:'Show pattern numbers',checked:numbered,run:()=>number(!numbered)},
      {text:'Show empty patterns',checked:showEmpty,run:()=>{mark(new Set());empty(!showEmpty)}},
      {text:'Drag to rearrange',checked:rearrange,run:()=>allowRearrange(!rearrange)},null,
      ...[undefined,100,160,238].map((size,i)=>({text:['Automatic width','Narrow','Medium','Wide'][i]!,
        checked:width===size,run:()=>resize(size)})),
    ])
  }
  function fromRack(e:MouseEvent) {
    const channels=project.channels.filter(c=>c.sample&&c.duration)
    if(!channels.length)return message('Audio clips','Drop audio onto a Playlist track or import a sample into the Channel rack.')
    menu(e,channels.map(c=>({text:c.name,color:c.color,run:()=>{
      const existing=project.patterns.find(a=>audio.get(a.id)?.id===c.id)
      if(existing)return select(existing.id)
      if(project.patterns.length>=1024||project.patterns.reduce((n,a)=>n+a.notes.length,0)>=250000)
        return message('Clip limit','Adding a clip would exceed the pattern or note limit.')
      const a=audioPattern(project,c)
      edit(d=>{d.patterns.push(a)})
      select(a.id)
    }})))
  }
  function changeOrder(from:string,to:string) {
    if(!from||from===to)return
    edit(d=>reorderPattern(d,from,to))
    sort('Project order')
  }
  function itemClick(e:MouseEvent,index:number,a:Pattern) {
    if(e.metaKey||e.ctrlKey||e.altKey) {
      const ids=new Set(marked.size?marked:sources.some(s=>s.a.id===selected)?[selected]:[])
      const start=sources.findIndex(s=>s.a.id===anchor.current)
      if(e.shiftKey&&start>=0) {
        for(let j=Math.min(index,start);j<=Math.max(index,start);j++)ids.add(sources[j]!.a.id)
      } else {
        if(ids.has(a.id))ids.delete(a.id)
        else ids.add(a.id)
        anchor.current=a.id
      }
      mark(ids)
      return
    }
    if(e.shiftKey)return rename(a)
    anchor.current=a.id
    mark(new Set())
    select(a.id)
  }
  function batch(a:Pattern) {
    if(!marked.has(a.id))return new Set([a.id])
    return new Set(sources.filter(s=>marked.has(s.a.id)).map(s=>s.a.id))
  }
  return <div className={'daw-ed-picker'+(right?' right':'')} style={{width}}>
    <div className="daw-ed-picker-head">
      {tabs.map(([name,Icon])=><button key={name} title={name+' · Right-click to filter and sort'+
        (name==='Patterns'?' · Ctrl or Cmd-click multiple patterns to stack or render':'')}
        aria-label={name} aria-pressed={tab===name} onClick={e=>e.shiftKey&&name!=='Automation clips'?markPatterns(name,false):activate(name)}
        onContextMenu={e=>{if(tab!==name){mark(new Set());show(name)}sortMenu(e,name)}}><Icon size={15}/></button>)}
      <button title="Filter and sort" aria-label="Filter and sort" onClick={e=>sortMenu(e)}
        aria-pressed={unused||order!=='Project order'}><ChevronDown size={11}/></button>
    </div>
    <label className="daw-picker-search"><Search size={11}/>
      <input type="search" value={query} title="Search by name or #pattern number" placeholder={unused?'Unused':tab} aria-label="Search clip picker"
        onChange={e=>{mark(new Set());setQuery(e.currentTarget.value)}}
        onKeyDown={e=>{
          if(e.key==='Escape'){setQuery('');e.currentTarget.blur()}
          if(e.key==='Enter'){
            if(automation&&lanes[0])pick(lanes[0].a)
            else if(!automation&&sources[0])select(sources[0].a.id)
            e.currentTarget.blur()
          }
        }}/>
      {marked.size>0&&<button type="button" title="Clear pattern selection" onClick={()=>mark(new Set())}>{marked.size} ×</button>}
    </label>
    <div ref={list} className="daw-ed-picker-list" onScroll={refreshWindow} onKeyDown={e=>{
      const index=Number((e.target as HTMLElement).dataset.index)
      if(!automation&&(e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==='a') {
        e.preventDefault()
        e.stopPropagation()
        mark(new Set(sources.map(s=>s.a.id)))
        return
      }
      if(!Number.isInteger(index)||!total||e.metaKey||e.ctrlKey||e.altKey)return
      const step=e.key==='ArrowDown'?1:e.key==='ArrowUp'?-1:e.key==='PageDown'?viewport.size:
        e.key==='PageUp'?-viewport.size:e.key==='Home'?-total:e.key==='End'?total:0
      if(step) {
        e.preventDefault()
        e.stopPropagation()
        go(clamp(index+step,0,total-1))
      }
    }}>
      {!!first&&<div aria-hidden="true" style={{height:first*rowSize}}/>}
      {automation?lanes.slice(first,past).map(({a,name,path,color},i)=><button type="button" key={a.id} data-index={first+i} className="daw-ed-pattern automation"
        style={{'--clip':color} as CSSProperties} draggable
        onDragStart={e=>{e.dataTransfer.setData(automationTransfer,a.id);e.dataTransfer.effectAllowed='copy'}}
        title={name+' · Click to edit or drag into the Playlist'} aria-pressed={source?source===a.id:!!lane&&matches(a,lane)}
        onClick={()=>pick(a)} onContextMenu={e=>menuLane(e,a)}>
        <svg viewBox="0 0 64 28" preserveAspectRatio="none" aria-hidden="true" className="daw-ed-score">
          <polyline points={path} fill="none" stroke="currentColor" strokeWidth="2"/>
        </svg>
        <span>{name}</span>{a.clips&&<small aria-hidden="true">{a.clips.length}</small>}
      </button>):sources.slice(first,past).map(({a,sample,count},i)=>
        <button type="button" key={a.id} data-index={first+i} className={'daw-ed-pattern'+(marked.has(a.id)?' marked':'')}
          style={{'--clip':a.color} as CSSProperties} title={a.name+' · #'+numbers.get(a.id)+' · Alt+right-hold to audition · Shift+C to locate'}
          data-preview={playing===a.id||undefined}
          onPointerDown={e=>{
            if(e.button===2&&e.altKey) {
              e.preventDefault()
              e.stopPropagation()
              hear(a,e.pointerId)
            }
          }}
          onKeyDown={e=>{
            if(e.key==='Enter'&&e.altKey){e.preventDefault();e.stopPropagation();if(!e.repeat)hear(a)}
          }}
          aria-description="Ctrl or Cmd-click to select several. Drag to stack. Alt-drop to change a pattern source."
          draggable onDragStart={e=>{
            const ids=batch(a)
            if(ids.size>1)e.dataTransfer.setData(patternBatch,JSON.stringify([...ids]))
            e.dataTransfer.setData(midiType,a.id)
            e.dataTransfer.effectAllowed='copyMove'
          }}
          onDragOver={e=>{if(rearrange&&e.dataTransfer.types.includes(midiType)){e.preventDefault();e.dataTransfer.dropEffect='move'}}}
          onDrop={e=>{e.preventDefault();e.stopPropagation();if(rearrange)changeOrder(e.dataTransfer.getData(midiType),a.id)}}
          onWheel={e=>{
            if(!e.shiftKey)return
            const destination=sources[first+i+Math.sign(e.deltaY||e.deltaX)]
            if(destination)changeOrder(a.id,destination.a.id)
          }}
          onContextMenu={e=>e.altKey?e.preventDefault():context(e,a,undefined,batch(a))} onClick={e=>itemClick(e,first+i,a)}
          onDoubleClick={()=>sample&&openWave?openWave(sample):open(a.id,a.notes[0]?.channel)} aria-pressed={selected===a.id}>
          <Score path={paths.get(a.id)??''} events={envelopes.get(a.id)} length={a.length} width={a.length}/>
          {numbered&&<strong>{numbers.get(a.id)}</strong>}<span>{a.name}</span>
          {count>0&&<small aria-hidden="true">{count}</small>}
        </button>)}
      {past<total&&<div aria-hidden="true" style={{height:(total-past)*rowSize}}/>}
      {!total&&<div className="daw-picker-empty">
        {text||unused?'No matches':automation?'No automation':samples?'Drop audio onto a track or add it from the rack.':'No patterns'}
      </div>}
    </div>
    <button type="button" title={automation?'Show automation controls':samples?'Create audio clip from rack':'New pattern'}
      className="daw-ed-add" onClick={e=>automation?focus():samples?fromRack(e):add()}><Plus size={14}/></button>
    <div className="daw-picker-width" title="Drag to resize picker · Double-click to reset" onDoubleClick={()=>resize(undefined)}
      onPointerDown={e=>{
        const parent=e.currentTarget.parentElement!
        const base=parent.offsetWidth
        const max=parent.parentElement!.offsetWidth*.45
        drag(e,dx=>resize(clamp(base+dx*(right?-1:1),88,Math.min(max,360))))
      }}/>
  </div>
})
