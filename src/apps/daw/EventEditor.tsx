import { useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent as Pointer } from 'react'
import {
  AudioWaveform, ChartNoAxesColumn, Check, ChevronRight, ClipboardPaste, Copy, Eraser, FileMusic, Gauge, Magnet, MoveHorizontal,
  Paintbrush, PanelLeft, Pause, Pencil, Play, Redo2, Scan, Scissors, Slash, SlidersHorizontal, Sparkles, Spline, Trash2,
  Undo2, X, ZoomIn, ZoomOut,
} from 'lucide-react'
import { level, matches, type Target } from './automation'
import type { TimeRange } from './audioPlan'
import { drag, Tool, usePopup, type MenuItem } from './controls'
import { afterStep, type Curve } from './curve'
import { rhythmsFor } from './editorsCompose'
import { adjacentRange } from './editorsSelection'
import { EventGraph } from './editorsEventGraph'
import {
  currentTarget, drawEvents, eraseEvents, eventClips, eventId, eventLane, eventLimits, eventRange, eventSlice, eventSnap,
  eventTargets, interpolateEvents, replaceEvents, scaleEvents, setEventData, shiftEvents, smoothEvents, usedTargets,
  eventClipboard, pasteEvents, type EventSnap, type EventTool,
} from './editorsEvents'
import { lfoPoints, oscillator } from './editorsLfo'
import { LfoControls } from './editorsLfoControls'
import { controllerNames, mapControl, midiControls, midiFromEvents, midiSettings, type MidiControl, type MidiDestination } from './editorsMidiEvents'
import { writeExport } from './persistence'
import { useWaveReference } from './editorsReference'
import { useRuler } from './editorsRuler'
import { meterMap } from './editorsMeter'
import { clamp, stepsPerBar, stepsPerBeat } from './model'
import { neutral, type Curve as LevelCurve } from './routingVfx'
import { useStep, type EditorSession, type Transport } from './session'
import './editorsEvent.css'

type Props={session:EditorSession;transport:Transport;target?:Target;initialTool?:'LFO'|'Scale levels'|'Automation clip';close:()=>void}
const tools=[
  ['Draw','P',Pencil],['Paint','B',Paintbrush],['Line','L',Slash],['Erase','D',Eraser],
  ['Interpolate','I',MoveHorizontal],['Select','E',Scan],['Edit','V',Spline],
] as const
const tips:Record<EventTool,string>={
  Draw:'Drag to draw · Right-drag a line · Shift locks the level · Alt bypasses snap',
  Paint:'Freehand without snap · Right-drag a line · Shift locks the level',
  Line:'Drag between two levels · Shift for a constant value',
  Erase:'Drag a range to reset it to the starting level',
  Interpolate:'Drag for linear interpolation · Right-drag for a smooth curve',
  Select:'Drag a range to edit, copy or loop events',
  Edit:'Drag points and tension handles · Double-click for properties · Right-click to reset',
}
type Panel='LFO'|'Scale levels'|'Automation clip'|'Import MIDI'|'Export MIDI'
type Position='clips'|'start'|'playhead'
const percent=(v:number)=>Math.round(v*1000)/10+'%'
function valueLabel(spec:Target&{center:boolean},v:number) {
  const raw=level(spec.target,v)
  const target=spec.target
  if(target==='tempo')return +raw.toFixed(2)+' BPM'
  if(target==='masterPitch'||target.endsWith(':bend'))return +raw.toFixed(2)+' st'
  if(target.endsWith(':cutoff'))return Math.round(raw)+' Hz'
  if(target==='pan'||target.endsWith(':pan'))return Math.abs(raw)<.005?'Center':percent(Math.abs(raw))+(raw<0?' L':' R')
  return percent(spec.center?2*v-1:v)
}
const empty:Curve=[]

export function EventEditor(props:Props) {
  return <Editor key={props.session.pattern.id} {...props}/>
}

function Editor({session,transport:t,target,initialTool,close}:Props) {
  const {project:p,pattern,channel,history,undo,redo,edit,mode}=session
  const {menu}=usePopup()
  const [choice,pick]=useState<Target>(()=>target??currentTarget(pattern,channel))
  const [tool,setTool]=useState<EventTool>('Draw')
  const [snapSetting,setSnap]=useState<EventSnap>('main')
  const [segments,shade]=useState(4)
  const [sidebar,show]=useState(true)
  const [auto,smoothing]=useState(false)
  const [relocate,ripple]=useState(false)
  const [notes,showNotes]=useState(true)
  const [selection,setSelection]=useState<TimeRange|undefined>(t.patternRange)
  const [panel,open]=useState<Panel|undefined>(initialTool)
  const [wave,adjust]=useState(()=>oscillator(p))
  const [scale,shape]=useState(neutral)
  const [anchor,position]=useState<Position>(()=>p.clips.some(c=>c.pattern===pattern.id)?'clips':'start')
  const [remove,replace]=useState(false)
  const [selectedOnly,partial]=useState(!!t.patternRange)
  const [tolerance,simplify]=useState(0)
  const [message,report]=useState('')
  const [hover,read]=useState<{at:number;value:number}>()
  const [clip,copied]=useState(eventClipboard.current)
  const [size,resize]=useState({width:720,height:375})
  const [zoom,magnify]=useState(1)
  const [offset,scroll]=useState(0)
  const [filter,search]=useState('')
  const file=useRef<HTMLInputElement>(null)
  const [midi,load]=useState<MidiControl[]>([])
  const [index,switchSource]=useState(0)
  const [stretch,time]=useState(false)
  const [linear,blend]=useState(false)
  const [destination,output]=useState(()=>midiSettings(choice.target))
  const [saving,save]=useState(false)
  const graph=useRef<HTMLDivElement>(null)
  const dialog=useRef<HTMLDivElement>(null)
  const reference=useWaveReference(p,pattern,true,graph)
  const bar=stepsPerBar(p)
  const meter=useMemo(()=>meterMap(p,pattern.id),[p.markers,p.signature,p.ppq,pattern.id])
  const length=pattern.length
  const step=useStep(t.cursor)
  const head=mode==='pattern'?clamp(step,0,length):null
  const playlistPosition=useRef(mode==='song'?t.step:0)
  const snapOptions=useMemo(()=>rhythmsFor(p,session.snap),[bar,p.signature,session.snap])
  const insert=p.inserts[choice.insert]?choice.insert:0
  const options=useMemo(()=>eventTargets(p,insert,pattern),[p,insert,pattern])
  const active=useMemo(()=>usedTargets(p,pattern),[p,pattern])
  const assigned=useMemo(()=>new Set(active.map(eventId)),[active])
  const query=filter.trim().toLowerCase()
  const searchPool=useMemo(()=>query?p.inserts.flatMap((_,i)=>eventTargets(p,i,pattern)):active,[p,!!query,active,pattern])
  const results=useMemo(()=>query?searchPool.filter(t=>(
    t.insert+' '+p.inserts[t.insert]!.name+' '+t.name
  ).toLowerCase().includes(query)):active,[query,p,searchPool,active])
  const spec=options.find(o=>matches(o,choice))??options[0]!
  const route=p.inserts[insert]!.name
  const title=spec.name.startsWith(route+' · ')?spec.name:route+' · '+spec.name
  const lane=eventLane(pattern,spec)
  const points=lane?.points??empty
  const range=selection&&selection.start<length?{start:selection.start,end:Math.min(length,selection.end)}:undefined
  const all={start:0,end:length}
  const area=range??all
  const span=range??{start:0,end:Math.min(length,meter.at(0).next)}
  const view=size.width
  const maxZoom=Math.max(1,Math.min(32_000_000/view,length*160/view))
  const width=view*clamp(zoom,1,maxZoom)
  const x=clamp(offset,0,width-view)
  const px=width/length
  const snap=eventSnap(snapSetting,session.snap,px,stepsPerBeat(p),bar)
  const cell=snapSetting==='cell'
  const bars=meter.labels(x/px,(x+view)/px,px)
  const hasClips=useMemo(()=>p.clips.some(c=>c.pattern===pattern.id),[p.clips,pattern.id])
  const selectionSize=range?afterStep(points,range.end)-afterStep(points,range.start-1e-8):points.length
  const markers=useRuler({project:p,pattern,piano:true,range,setRange:select,seek:t.seek,edit,snap},
    {meter,total:length,head,px,x,width:view,selecting:tool==='Select'},[],{
      select:()=>{},reveal:step=>{if(step*px<x||step*px>x+view-4)scroll(Math.max(0,step*px-view/4))},
    })
  useLayoutEffect(()=>{
    const el=graph.current!
    const ro=new ResizeObserver(()=>{
      resize({width:Math.max(10,el.clientWidth),height:Math.max(24,el.clientHeight)})
    })
    ro.observe(el)
    dialog.current?.focus({preventScroll:true})
    return ()=>ro.disconnect()
  },[])
  function activate(next:Target) {
    open(undefined)
    report('')
    pick({insert:next.insert,target:next.target})
    search('')
    dialog.current?.focus({preventScroll:true})
  }
  function cycleTarget(delta:number) {
    if(!active.length)return
    const i=active.findIndex(t=>matches(t,spec))
    activate(active[i<0?delta<0?active.length-1:0:(i+delta+active.length)%active.length]!)
  }
  async function importMidi(source:File) {
    try {
      if(source.size>32*1024*1024)throw Error('Choose a MIDI file smaller than 32 MB.')
      const choices=midiControls(new Uint8Array(await source.arrayBuffer()))
      load(choices)
      switchSource(0)
      time(!!range||choices[0]!.length>length)
      blend(false)
      report('')
      open('Import MIDI')
    } catch(e){report(e instanceof Error?e.message:'Unable to import controller data.')}
    dialog.current?.focus({preventScroll:true})
  }
  async function exportMidi() {
    if(saving)return
    save(true)
    try {
      const result=midiFromEvents(title,points,area,spec.initial,destination)
      const written=await writeExport(pattern.name+' · '+title,'mid',new Blob([result.bytes],{type:'audio/midi'}))
      if(written) {
        report('Saved '+result.count+' MIDI changes · '+result.ppq+' PPQ')
        closePanel()
      }
    } catch(e) {
      report(e instanceof Error?e.message:'Unable to export controller data.')
    } finally {
      save(false)
    }
  }
  function select(next?:TimeRange) {
    setSelection(next)
    if(!next||next.end<=pattern.length)t.setRange(next,'pattern')
  }
  function write(next:Curve,group?:string,extend?:number) {
    const issue=eventLimits(p,pattern,spec,next)
    if(issue||extend&&extend>1e6){report(issue??'The edit exceeds the pattern length limit.');return false}
    edit(d=>setEventData(d,pattern.id,spec,next,extend),group)
    report('')
    return true
  }
  function showPanel(value:Panel) {
    if(panel===value){open(undefined);return}
    report('')
    if(value==='Export MIDI')output(midiSettings(spec.target))
    if(value==='Automation clip') {
      position(hasClips?'clips':'start')
      partial(!!range)
      replace(false)
      simplify(0)
    }
    open(value)
  }
  const imported=useMemo(()=>midi[index]&&panel==='Import MIDI'?mapControl(midi[index],area,stretch,linear):undefined,
    [index,midi,panel,area.start,area.end,stretch,linear])
  const preview=useMemo(()=>{
    if(imported)return drawEvents(points,imported.points,spec.initial)
    if(panel==='Scale levels')return scaleEvents(p,points,scale,spec.initial,range)
    if(panel==='LFO') {
      const generated=lfoPoints(wave,span)
      if(generated)return replaceEvents(p,points,span,generated,spec.initial)
    }
  },[panel,points,p,scale,wave,spec,range?.start,range?.end,span.start,span.end,imported])
  const converted=useMemo(()=>panel==='Automation clip'?eventClips(p,pattern,spec,{
    anchor:anchor==='clips'?'clips':anchor==='start'?0:playlistPosition.current,
    remove,span:selectedOnly?range:undefined,tolerance:tolerance/10000,
  }):undefined,[panel,p,pattern,spec,anchor,remove,selectedOnly,range?.start,range?.end,tolerance])
  const issue=imported&&imported.end>1e6?'Fit this MIDI track to a shorter range.':typeof converted==='string'?converted:panel==='LFO'&&!preview?
    'Choose a shorter range or longer period.':preview?eventLimits(p,pattern,spec,preview):undefined
  function apply() {
    if(issue)return
    if(panel==='Export MIDI')return void exportMidi()
    if(converted&&typeof converted!=='string') {
      edit(converted.apply)
      report('Created '+converted.count+' automation '+(converted.count===1?'clip':'clips')+' on Track '+(converted.track+1))
    } else if(preview?.length)write(preview,undefined,imported?.end)
    open(undefined)
  }
  function erase() {
    if(points.length)write(relocate&&range&&range.end-range.start<length?
      shiftEvents(points,area,false):eraseEvents(points,area,length,spec.initial))
  }
  function copy(cut=false) {
    if(!points.length)return
    eventClipboard.current=eventSlice(p,points,area,spec.initial)
    copied(eventClipboard.current)
    if(cut)erase()
    report(cut?'Cut events':'Copied events')
  }
  function paste(duplicate=false) {
    const source=duplicate?eventSlice(p,points,area,spec.initial):eventClipboard.current
    if(!source)return
    const result=pasteEvents(p,points,source,duplicate?area.end:area.start,spec.initial,relocate)
    if(typeof result==='string')return report(result)
    if(write(result.points,undefined,result.length))select(result.range)
  }
  function fill() {
    const stamp=[{step:area.start,value:spec.initial,shape:'hold' as const}]
    write(drawEvents(points,stamp,spec.initial))
  }
  function shift(insert:boolean) {
    if(!range)return
    const next=shiftEvents(points,range,insert)
    write(next,undefined,next.at(-1)?.step)
  }
  function move(direction:number) {
    if(!range)return
    const next=adjacentRange(range,length,direction)
    select(next)
    if(next.start*px<x||next.end*px>x+view)scroll(next.start*px)
  }
  function setZoom(next:number,anchor=view/2) {
    const amount=clamp(next,1,maxZoom)
    magnify(amount)
    scroll(clamp((x+anchor)*amount/(width/view)-anchor,0,view*(amount-1)))
  }
  function fit() {
    if(!range)return
    const amount=clamp(length/(area.end-area.start),1,maxZoom)
    magnify(amount);scroll(area.start*amount*view/length)
  }
  function center() {
    scroll(clamp((head??0)*px-view/2,0,width-view))
  }
  function play() {
    if(t.playing)t.stop(true)
    else void t.play(range?.start??head??0,'pattern',0,range?{range,loop:true}:undefined)
  }
  function ruler(e:Pointer<HTMLDivElement>) {
    e.preventDefault()
    if(panel)return
    if((e.target as HTMLElement).dataset.edge)return markers.rulerPointer(e)
    const rect=e.currentTarget.getBoundingClientRect()
    const at=(n:number)=>clamp(meter.quantize((x+n-rect.left)/px,e.altKey?0:snap,cell),0,length)
    const from=at(e.clientX)
    let moved=false
    const selecting=e.ctrlKey||e.metaKey||tool==='Select'||e.button===2
    let span:TimeRange|undefined
    drag(e,(dx)=>{
      if(Math.abs(dx)>2)moved=true
      if(moved)setSelection(span=eventRange(from,at(e.clientX+dx),e.altKey||!snap?1/meter.ticksPerStep:meter.interval(from,snap),length))
    },()=>{
      if(span)select(span)
      else {
        if(selecting)select(undefined)
        else t.seek(Math.min(length-1e-7,from),'pattern')
      }
    })
  }
  const commands=():MenuItem[]=>[
    {text:'Import MIDI controller data…',hint:'⌘M',run:()=>file.current?.click()},
    {text:'Export MIDI controller data…',hint:'⌘⇧M',disabled:!points.length,run:()=>showPanel('Export MIDI')},null,
    {text:'Cut',hint:'⌘X',disabled:!points.length,run:()=>copy(true)},
    {text:'Copy',hint:'⌘C',disabled:!points.length,run:()=>copy()},
    {text:'Paste',hint:'⌘V',disabled:!clip,run:()=>paste()},
    {text:'Duplicate',hint:'⌘B',disabled:!points.length,run:()=>paste(true)},
    {text:'Delete events',hint:'Del',disabled:!points.length,run:erase},null,
    {text:'Select all',hint:'⌘A',run:()=>select(all)},
    {text:'Deselect',hint:'⌘D',run:()=>select(undefined)},
    {text:'Insert space',hint:'⌘Ins',disabled:!range,run:()=>shift(true)},
    {text:'Delete space',hint:'⌘Del',disabled:!range,run:()=>shift(false)},
    {text:'Insert current controller value',hint:'⌘I',run:fill},null,
    {text:'Scale levels…',hint:'⌥X',disabled:!points.length,run:()=>showPanel('Scale levels')},
    {text:'LFO…',hint:'⌥O',run:()=>showPanel('LFO')},
    {text:'Smooth events',disabled:!points.length,run:()=>write(smoothEvents(points,range))},
    {text:'Interpolate range',disabled:!range,run:()=>write(interpolateEvents(points,area,spec.initial,auto))},
    {text:'Auto smoothing',checked:auto,run:()=>smoothing(!auto)},
    {text:'Relocate events on cut, paste and delete',checked:relocate,run:()=>ripple(!relocate)},
    {text:'Turn into automation clip…',disabled:!points.length,run:()=>showPanel('Automation clip')},
    null,
    {text:'Previous target',hint:'⌘↑',disabled:!active.length,run:()=>cycleTarget(-1)},
    {text:'Next target',hint:'⌘↓',disabled:!active.length,run:()=>cycleTarget(1)},
    {text:'Center playhead',hint:'⇧0',disabled:head===null,run:center},
    {text:'Add auto marker',hint:'⌘T',run:markers.auto},
    null,...reference.menu(head),
  ]
  function controls(e:React.KeyboardEvent|KeyboardEvent) {
    if(e.defaultPrevented||('nativeEvent'in e?e.nativeEvent:e).isComposing)return
    if(e.target instanceof Element&&e.target.closest('input,select,textarea,dialog,[role=menu]')&&e.key!=='Escape')return
    const key=e.altKey&&e.code.startsWith('Key')?e.code.slice(3).toLowerCase():e.key.toLowerCase()
    const mod=e.metaKey||e.ctrlKey
    const next=tools.find(([,k])=>k.toLowerCase()===key)
    if(key==='escape')panel?closePanel():range?select(undefined):close()
    else if(key===' ')play()
    else if(key==='enter'&&panel)apply()
    else if(mod&&key==='z')e.shiftKey?redo():undo()
    else if(mod&&key==='y')redo()
    else if(key==='pageup'||key==='pagedown')setZoom(zoom*(key==='pageup'?1.5:2/3),
      hover?clamp(hover.at*px-x,0,view):view/2)
    else if(e.shiftKey&&e.code==='Digit0')center()
    else if(e.shiftKey&&e.code==='Digit4')setZoom(1)
    else if(e.shiftKey&&e.code==='Digit5')fit()
    else if(e.shiftKey&&/^Digit[123]$/.test(e.code))setZoom(2**Number(e.code.at(-1)))
    else if(panel)return
    else if(mod&&e.shiftKey&&key==='m'&&points.length)showPanel('Export MIDI')
    else if(mod&&key==='m')file.current?.click()
    else if(mod&&key==='t')markers.auto()
    else if(mod&&(key==='arrowup'||key==='arrowdown'))cycleTarget(key==='arrowup'?-1:1)
    else if(e.altKey&&key==='n')reference.toggle()
    else if(e.altKey&&key==='t')e.shiftKey?markers.signature():markers.add()
    else if(e.altKey&&(key==='arrowleft'||key==='arrowright'))markers.cycle(key==='arrowleft'?-1:1)
    else if(mod&&(key==='x'||key==='c'))copy(key==='x')
    else if(mod&&key==='v')paste()
    else if(mod&&key==='b'&&points.length)paste(true)
    else if(mod&&key==='i')fill()
    else if(mod&&key==='a')select(all)
    else if(mod&&key==='d')select(undefined)
    else if(mod&&(key==='delete'||key==='insert'))shift(key==='insert')
    else if(mod&&(key==='arrowleft'||key==='arrowright'))move(key==='arrowleft'?-1:1)
    else if(key==='delete'||key==='backspace')erase()
    else if(e.altKey&&key==='o')showPanel('LFO')
    else if(e.altKey&&key==='x'&&points.length)showPanel('Scale levels')
    else if(next&&!mod&&!e.altKey)setTool(next[0])
    else return
    e.preventDefault()
    e.stopPropagation()
  }
  // WebKit can leave focus on document.body after a mouse click on a
  // button or a dismissed menu. Keep modal shortcuts active in that case.
  useEffect(()=>{
    function handle(e:KeyboardEvent) {
      if(e.target!==document.body||!dialog.current)return
      const layers=dialog.current.closest('.daw')?.querySelectorAll('.dw-shade')
      if(layers?.length===1)controls(e)
    }
    window.addEventListener('keydown',handle)
    return ()=>window.removeEventListener('keydown',handle)
  })
  function closePanel(){open(undefined);dialog.current?.focus({preventScroll:true})}
  const live=hover??{at:head??0,value:spec.initial}
  return <div className="dw-shade" onPointerDown={e=>{if(e.target===e.currentTarget)close()}}>
    <div ref={dialog} role="dialog" tabIndex={-1} aria-label="Event editor" className="dw-dialog daw-events"
      onKeyDown={controls} onContextMenu={e=>e.preventDefault()}>
      {reference.input}
      <input hidden ref={file} type="file" accept=".mid,.midi" aria-label="Import MIDI file" onChange={e=>{
        const source=e.currentTarget.files?.[0]
        e.currentTarget.value=''
        if(source)void importMidi(source)
      }}/>
      <div className="dw-cap">
        <ChevronRight size={14}/><b>Event editor · {title}</b>
        <select value={pattern.id} aria-label="Event pattern" onChange={e=>session.selectPattern(e.target.value)}>
          {p.patterns.map(a=><option key={a.id} value={a.id}>{a.name}</option>)}
        </select>
        <button title="Close" aria-label="Close event editor" onClick={close}><X size={15}/></button>
      </div>
      <div className="event-tools">
        <Tool title="Event menu" disabled={!!panel} onClick={e=>menu(e,commands().map(item=>item?.run?{
          ...item,run:()=>{item.run();dialog.current?.focus({preventScroll:true})},
        }:item))}><ChevronRight size={14}/></Tool>
        <Tool title="Targets" active={sidebar} onClick={()=>show(!sidebar)}><PanelLeft size={14}/></Tool>
        <Tool title="Play pattern (Space)" active={t.playing} onClick={play}>{t.playing?<Pause size={13}/>:<Play size={13}/>}</Tool>
        <Tool title="Undo" disabled={!history.past.length} onClick={undo}><Undo2 size={14}/></Tool>
        <Tool title="Redo" disabled={!history.future.length} onClick={redo}><Redo2 size={14}/></Tool>
        <label title="Draw snap"><Magnet size={13}/><select value={snapSetting} aria-label="Event snap" onChange={e=>{
          const s=e.target.value
          setSnap(s==='main'||s==='line'||s==='cell'?s:Number(s))
          dialog.current?.focus()
        }}>
          <option value="main">Main</option>
          <option value="line">Line</option>
          <option value="cell">Cell</option>
          <option value={0}>None</option>
          {snapOptions.map(([v,text])=><option value={v} key={v}>{text}</option>)}
        </select></label>
        {tools.map(([name,key,Icon])=><Tool key={name} title={name+' ('+key+')'} active={!panel&&name===tool}
          onClick={()=>{setTool(name);closePanel()}}><Icon size={15}/></Tool>)}
        <i/>
        <Tool title="Cut events" disabled={!points.length||!!panel} onClick={()=>copy(true)}><Scissors size={14}/></Tool>
        <Tool title="Copy events" disabled={!points.length||!!panel} onClick={()=>copy()}><Copy size={14}/></Tool>
        <Tool title="Paste events" disabled={!clip||!!panel} onClick={()=>paste()}><ClipboardPaste size={14}/></Tool>
        <Tool title="Delete events" disabled={!points.length||!!panel} onClick={erase}><Trash2 size={14}/></Tool>
        <Tool title="Smooth events" disabled={!points.length||!!panel} active={auto} onClick={()=>write(smoothEvents(points,range))}
          onContextMenu={()=>smoothing(!auto)}><Sparkles size={14}/></Tool>
        <Tool title="Show note velocities" active={notes} onClick={()=>showNotes(!notes)}><ChartNoAxesColumn size={14}/></Tool>
        <Tool title="Import MIDI (Ctrl+M)" active={panel==='Import MIDI'} onClick={()=>file.current?.click()}><FileMusic size={14}/></Tool>
        <i/>
        <Tool title="Scale levels (Alt+X)" active={panel==='Scale levels'} disabled={!points.length}
          onClick={()=>showPanel('Scale levels')}><SlidersHorizontal size={14}/></Tool>
        <Tool title="LFO (Alt+O)" active={panel==='LFO'} onClick={()=>showPanel('LFO')}><AudioWaveform size={14}/> LFO</Tool>
        <Tool title="Turn into automation clip" disabled={!points.length} active={panel==='Automation clip'}
          onClick={()=>showPanel('Automation clip')}><Spline size={14}/> Clip</Tool>
        <i/>
        <Tool title="Zoom out" onClick={()=>setZoom(zoom/1.4)}><ZoomOut size={14}/></Tool>
        <Tool title="Zoom in" onClick={()=>setZoom(zoom*1.4)}><ZoomIn size={14}/></Tool>
        <Tool title="Zoom to selection" disabled={!range} onClick={fit}><Scan size={14}/></Tool>
        <i/>{markers.controls}
      </div>
      <div className="event-body">
        {sidebar&&!panel&&<aside className="event-list">
          <input aria-label="Filter event targets" placeholder="Find any control" value={filter} onChange={e=>search(e.target.value)}
            onKeyDown={e=>{
              if(e.key==='Enter'&&results[0])activate(results[0])
              if(e.key==='Escape'){e.stopPropagation();search('');dialog.current?.focus()}
            }}/>
          {(query?results.slice(0,120):active).map(o=>
            <button key={eventId(o)} title={p.inserts[o.insert]!.name+' · '+o.name} onClick={()=>activate(o)} aria-pressed={matches(o,spec)}>
              <b>{o.insert||'M'}</b><span>{query&&assigned.has(eventId(o))?'• ':''}{o.name}</span>
            </button>)}
          {query&&!results.length&&<small>No matching controls</small>}
          {query&&results.length>120&&<small>Showing 120 of {results.length}. Refine your search.</small>}
          {!query&&!active.length&&<small>Draw a curve to add this pattern’s first control.</small>}
        </aside>}
        <div className="event-stage">
          <div className="event-target">
            <select aria-label="Event insert" value={insert} onChange={e=>{
              const n=+e.target.value,choices=eventTargets(p,n,pattern)
              activate(choices.find(o=>o.target===spec.target)??choices[0]!)
              dialog.current?.focus()
            }}>
              {p.inserts.map((row,i)=><option key={i} value={i}>{i?i+' · ':''}{row.name}</option>)}
            </select>
            <select aria-label="Event target" value={spec.target} onChange={e=>{
              activate(options.find(o=>o.target===e.target.value)!)
              dialog.current?.focus()
            }}>
              {options.map(t=><option key={t.target} value={t.target}>{assigned.has(eventId(t))?'• ':''}{t.name}</option>)}
            </select>
            <select aria-label="Time segments" title="Shade alternating groups of bars" value={segments}
              onChange={e=>{shade(+e.target.value);dialog.current?.focus()}}>
              {[0,1,2,4,8,16].map(n=><option key={n} value={n}>{n===0?'No shading':n===1?'1 bar':n+' bars'}</option>)}
            </select>
            <output>{meter.label(live.at)} · {valueLabel(spec,live.value)}</output>
          </div>
          <div className={'event-timeline'+(markers.markerCount?' marked':'')}>
            <span className="event-axis"><Gauge size={13}/></span>
            <div className="event-ruler" title="Click to seek · Drag a time range · Double-click to select all" onPointerDown={ruler}
              onDoubleClick={()=>select(range?undefined:all)}>
              {bars.map(n=><b key={n.index} style={{left:n.step*px-x}}>{n.index+1}</b>)}
              {markers.strip}
              {head!==null&&<em style={{left:head*px-x}}/>}
            </div>
            <div className="event-levels">{Array.from({length:11},(_,i)=>
              <span key={i} style={{top:6+i*(size.height-12)/10}}>{spec.center?100-i*20:100-i*10}</span>)}</div>
            <div ref={graph} className="event-host" data-daw-timeline="piano" onPointerLeave={()=>read(undefined)} onWheel={e=>{
              if(e.metaKey||e.ctrlKey)setZoom(zoom*(e.deltaY<0?1.25:.8),e.clientX-e.currentTarget.getBoundingClientRect().left)
              else scroll(clamp(x+(e.deltaX||e.deltaY),0,width-view))
            }}>
              <EventGraph key={eventId(spec)} project={p} pattern={pattern} spec={spec} points={points}
                x={x} width={view} px={px} height={size.height} snap={snap} cell={cell} segments={segments} head={head}
                tool={tool} range={range} select={select} auto={auto} notes={notes} preview={panel?preview??points:undefined}
                background={reference.visual({x,y:0,width:view,height:size.height},px)}
                write={write} status={(at,value)=>{read({at,value});if(message)report('')}}/>
            </div>
            <div className="event-scroll" onPointerDown={e=>{
              const rect=e.currentTarget.getBoundingClientRect()
              const start=(e.clientX-rect.left)*width/rect.width
              const relative=start>=x&&start<=x+view?start-x:view/2
              scroll(clamp(start-relative,0,width-view))
              drag(e,dx=>scroll(clamp(start+dx*width/rect.width-relative,0,width-view)))
            }}>
              <i style={{width:view/width*100+'%',left:x/width*100+'%'}}/>
            </div>
          </div>
        </div>
        {panel&&<aside className="event-panel">
          <header>{panel}<button aria-label="Close tool" onClick={closePanel}><X size={13}/></button></header>
          <div className="daw-note-controls">
            {panel==='LFO'?<LfoControls s={wave} change={patch=>adjust({...wave,...patch})} project={p} length={span.end-span.start}/>:
            panel==='Scale levels'?<LevelSettings scale={scale} set={shape}/>:
            panel==='Export MIDI'?<>
              <label>Output<select aria-label="MIDI output type" value={destination.kind}
                onChange={e=>output({...destination,kind:e.target.value as MidiDestination})}>
                <option value="cc">Control change</option>
                <option value="bend">Pitch bend</option>
                <option value="pressure">Channel pressure</option>
                <option value="key">Key pressure</option>
                <option value="tempo">Tempo</option>
              </select></label>
              {destination.kind!=='tempo'&&<label>Channel<select aria-label="MIDI channel" value={destination.channel}
                onChange={e=>output({...destination,channel:+e.target.value})}>
                {Array.from({length:16},(_,i)=><option key={i}>{i+1}</option>)}
              </select></label>}
              {destination.kind==='cc'&&<label>Controller<select aria-label="MIDI output controller" value={destination.controller}
                onChange={e=>output({...destination,controller:+e.target.value})}>
                {controllerNames.map((name,i)=><option key={i} value={i}>{name}</option>)}
              </select></label>}
              {destination.kind==='key'&&<label>Key<select aria-label="MIDI key" value={destination.pitch}
                onChange={e=>output({...destination,pitch:+e.target.value})}>
                {Array.from({length:128},(_,i)=><option key={i}>{i}</option>)}
              </select></label>}
              <label>Resolution<select aria-label="MIDI resolution" value={destination.resolution}
                onChange={e=>output({...destination,resolution:+e.target.value})}>
                {[0,12,24,48,96,192,480,960].map(n=><option key={n} value={n}>{n?n+' per quarter':'Points only'}</option>)}
              </select></label>
              <p>Exports the {range?'selection':'pattern'} as a controller-only MIDI file. The first event starts at zero.</p>
              <p>{destination.kind==='tempo'?'The full range maps to 10–522 BPM.':
                destination.kind==='bend'?'The center maps to 8192. The receiving instrument controls the bend range.':
                'The full range maps to 0–127.'}</p>
            </>:panel==='Import MIDI'&&imported?<>
              <label>Source<select value={index} aria-label="MIDI controller" onChange={e=>switchSource(+e.target.value)}>
                {midi.map((part,i)=><option key={i} value={i}>{part.name}</option>)}
              </select></label>
              <label><input type="checkbox" checked={stretch} onChange={e=>time(e.target.checked)}/>Fit to {range?'selection':'pattern'}</label>
              <label><input type="checkbox" checked={linear} onChange={e=>blend(e.target.checked)}/>Interpolate between messages</label>
              <p>{imported.points.length} controller changes · {meter.label(area.start)} – {meter.label(imported.end)}</p>
              {imported.end>length&&<p>The pattern and its full-length clips will extend to fit this track.</p>}
            </>:<>
              <label>Position<select value={anchor} aria-label="Clip position" onChange={e=>position(e.target.value as Position)}>
                <option value="clips" disabled={!hasClips}>Follow pattern clips</option>
                <option value="start">Song start</option>
                <option value="playhead">Song playhead</option>
              </select></label>
              <label className="daw-note-range">Simplify<input type="range" min="0" max="100" aria-label="Simplify" value={tolerance}
                onChange={e=>simplify(+e.target.value)}/><output>{tolerance}%</output></label>
              {range&&<label><input type="checkbox" checked={selectedOnly} onChange={e=>partial(e.target.checked)}/>Selection only</label>}
              <label><input type="checkbox" checked={remove} onChange={e=>replace(e.target.checked)}/>Remove converted events</label>
              {remove&&<p role="alert">This removes the events from the pattern in every arrangement. New clips are placed in this arrangement only.</p>}
              {converted&&typeof converted!=='string'&&<p>{converted.count} clips · Track {converted.track+1} · {converted.points} points</p>}
              <p>Playlist automation takes priority in Song mode. Pattern playback uses the events saved here.</p>
            </>}
            {issue&&<p role="alert">{issue}</p>}
          </div>
          <footer><button onClick={()=>{adjust(oscillator(p));shape(neutral);simplify(0);time(!!range);blend(false);output(midiSettings(spec.target))}}>Reset</button><button onClick={closePanel}>Cancel</button>
            <button disabled={!!issue||saving} onClick={()=>{apply();dialog.current?.focus()}}><Check size={13}/> {panel==='Export MIDI'?'Save':'Accept'}</button></footer>
        </aside>}
      </div>
      <footer className="event-status">
        <span>{message||(!panel?tips[tool]:panel==='LFO'?(range?'Apply LFO to selection':'Apply LFO to first bar'):panel)}</span>
        {range&&<button onClick={()=>select(undefined)} title="Clear time selection">{meter.label(area.start)} – {meter.label(area.end)} ×</button>}
        <output>{range?selectionSize+' / ':''}{points.length} events</output>
      </footer>
    </div>
  </div>
}
function LevelSettings({scale,set}:{scale:LevelCurve;set:(v:LevelCurve)=>void}) {
  const fields={center:'Center',gain:'Multiply',timeCurve:'Tension',amount:'Offset'} as const
  return <>
    {(Object.keys(fields) as (keyof typeof fields)[]).map(key=>
      <label key={key} className="daw-note-range">{fields[key]}
        <input type="range" min={key==='gain'?0:-100} max={key==='gain'?200:100}
          aria-label={fields[key]} value={scale[key]} onChange={e=>set({...scale,[key]:+e.target.value})}
          onDoubleClick={()=>set({...scale,[key]:neutral[key]})}/><output>{scale[key]}%</output>
      </label>)}
    <label><input type="checkbox" checked={scale.invert} onChange={e=>set({...scale,invert:e.target.checked})}/>Invert</label>
  </>
}
