import { useLayoutEffect, useMemo, useState, type KeyboardEvent, type MouseEvent, type PointerEvent as Pointer } from 'react'
import { AudioWaveform, ChartNoAxesColumn, ChevronRight, Slash, Spline } from 'lucide-react'
import { clamp, uid, type Channel, type Note } from './model'
import { drag, usePopup } from './controls'
import { compactItems } from './editorsTimeline'
import { drawProperty, noteColor, properties, propertyLabels, propertyLevel, propertyText, type Property } from './editorsParameters'
import type { EditorProps } from './Editors'
import { level, type Target } from './automation'
import { EventGraph } from './editorsEventGraph'
import { useAppearance } from './editorsAppearance'
import {
  drawEvents, eraseEvents, eventClipboard, eventId, eventLane, eventLimits, eventSlice, pasteEvents, setEventData,
  shiftEvents, smoothEvents, usedTargets, type EventInfo, type EventTool,
} from './editorsEvents'
import { adjacentRange } from './editorsSelection'
import type { TimeRange } from './audioPlan'
import type { Curve } from './curve'

// Batch passive velocity stems and piano ghosts. Pointer hit-testing in
// the editor uses score coordinates, independent of these display layers.
function denseStems(lengths:boolean,stems:Note[],x:number,px:number,width:number,height:number,base:number,parameter:Property,palette:string[]) {
  const paths=new Map<string,string>()
  for(const n of stems) {
    const left=Math.round(n.start*px-x)+1.5
    const end=Math.min(width+4,left+Math.max(3,Math.round(n.length*px-1)))
    const y=Math.round((1-propertyLevel(n,parameter))*(height-12))+6.5
    const color=noteColor(n,palette)
    const d='M'+left+' '+base+'V'+y+(lengths?'H'+end:'')+'M'+(left-2)+' '+y+'h4'
    paths.set(color,(paths.get(color)??'')+d)
  }
  return <svg aria-hidden="true" width={width} height={height} className="daw-ed-passive" opacity=".2" fill="none">
    {[...paths].map(([color,d])=><path key={color} stroke={color} strokeWidth={2} d={d}/>)}
  </svg>
}

export function denseGhosts(notes:Note[],px:number,x:number,width:number,y:number,height:number,top:(n:Note)=>number,row:number,channels?:Map<string,Channel>) {
  const paths=new Map<string,{active:string;muted:string}>()
  for(const n of notes) {
    const left=Math.max(-2,Math.round(n.start*px-x))+.5
    const length=Math.min(width+3-left,Math.max(1,Math.round((n.start+n.length)*px-x-left)-1))
    const d='M'+left+' '+(top(n)-y+.5)+'h'+length+'v'+(row-1)+'h-'+length+'Z'
    const color=channels?.get(n.channel)?.color??'#acbfcc'
    let path=paths.get(color)
    if(!path)paths.set(color,path={active:'',muted:''})
    if(n.muted)path.muted+=d
    else path.active+=d
  }
  return <svg aria-hidden="true" width={width} height={height} className="daw-ed-passive" style={{left:x,top:y}}
    stroke="#243c48" fillOpacity=".4">
    {[...paths].map(([color,{active,muted}])=><g key={color} fill={color}>
      <path d={active}/>{muted&&<path d={muted} opacity=".5"/>}
    </g>)}
  </svg>
}

type LaneProps = EditorProps & {
  selected: Set<string>
  showing:Note[]
  repeats:Note[]
  loops:Map<string,number>
  x: number
  width: number
  px: number
  headX: number
  mainHeight: number
  parameter:Property
  setParameter:(key:Property)=>void
  lfo:()=>void
  close:()=>void
  eventTarget?:Target
  above:boolean
  reveal:(range:TimeRange)=>void
  chooseEvent:(target?:Target)=>void
  channelEvents:EventInfo[]
  eventTool:EventTool
  setEventTool:(tool:EventTool)=>void
}

export function ControlLane(props: LaneProps) {
  const {notes:palette,lengths}=useAppearance()
  const {pattern,channel,selected,x,width,px,edit,headX,mainHeight,parameter,setParameter,showing,repeats,loops,lfo,close,
    project,eventTarget,chooseEvent,openEvents,channelEvents,eventTool,setEventTool}=props
  const {message,menu}=usePopup()
  const lanes=useMemo(()=>usedTargets(project,pattern),[project,pattern])
  const ready=useMemo(()=>channelEvents.filter(t=>!eventLane(pattern,t)),[channelEvents,pattern])
  const event=eventTarget&&(lanes.find(t=>eventId(t)===eventId(eventTarget))??ready.find(t=>eventId(t)===eventId(eventTarget)))
  const [auto,smoothing]=useState(false)
  const [pending,afterPaste]=useState<TimeRange>()
  const points=event&&eventLane(pattern,event)?.points||[]
  const full={start:0,end:pattern.length}
  const area=props.range??full
  function focus(range?:TimeRange){
    props.setRange?.(range,'pattern')
    if(range)props.reveal(range)
  }
  useLayoutEffect(()=>{
    // The transport bounds its loop against the committed pattern length.
    if(!pending)return
    afterPaste(undefined)
    if(pattern.length>=pending.end)focus(pending)
  },[pending,pattern.length])
  function write(points:Curve,id?:string,length?:number){
    if(!event)return false
    const limit=eventLimits(project,pattern,event,points)
    if(limit||length&&length>1e6){
      message('Pattern events',limit??'The edit exceeds the pattern length limit.')
      return false
    }
    edit(d=>setEventData(d,pattern.id,event,points,length),id)
    return true
  }
  function command(key:string) {
    if(!event)return
    const initial=event.initial
    if(key==='v'||key==='b'){
      if(key==='b'&&!points.length)return
      const source=key==='v'?eventClipboard.current:eventSlice(project,points,area,initial)
      if(!source)return
      const next=pasteEvents(project,points,source,key==='v'?area.start:area.end,initial)
      if(typeof next==='string')return message('Paste events',next)
      if(write(next.points,undefined,next.length))afterPaste(next.range)
    }else if(key==='x'||key==='c'||key==='erase'){
      if(!points.length)return
      if(key!=='erase')eventClipboard.current=eventSlice(project,points,area,initial)
      if(key!=='c')write(eraseEvents(points,area,pattern.length,initial))
    }else if(key==='insert'||key==='delete'){
      if(!props.range||!points.length)return
      const next=shiftEvents(points,area,key==='insert')
      write(next,undefined,next.at(-1)?.step)
    }else if(key==='arrowup'||key==='arrowdown'){
      const choices=[...lanes,...ready]
      const i=choices.indexOf(event)
      chooseEvent(choices[(i+choices.length+(key==='arrowup'?-1:1))%choices.length])
    }else if(key==='arrowleft'||key==='arrowright')focus(adjacentRange(area,pattern.length,key==='arrowleft'?-1:1))
    else if(key==='a')focus(full)
    else if(key==='d')focus()
    else if(key==='i')write(drawEvents(points,[{step:area.start,value:initial,shape:'hold'}],initial))
  }
  function eventKeys(e:KeyboardEvent<HTMLDivElement>){
    if(!event||!props.active||e.defaultPrevented||e.nativeEvent.isComposing||e.altKey||e.shiftKey||
      !(e.target instanceof Element&&e.target.matches('.daw-event-graph')))return
    const key=e.key.toLowerCase()
    const operation=e.ctrlKey||e.metaKey?key:key==='delete'||key==='backspace'?'erase':''
    if(['x','c','v','b','erase','insert','delete','a','d','i','arrowup','arrowdown','arrowleft','arrowright'].includes(operation)){
      e.preventDefault()
      command(operation)
    }
  }
  function eventMenu(e:MouseEvent){
    if(!event)return
    menu(e,[
      {text:'Cut events',hint:'⌘X',disabled:!points.length,run:()=>command('x')},
      {text:'Copy events',hint:'⌘C',disabled:!points.length,run:()=>command('c')},
      {text:'Paste events',hint:'⌘V',disabled:!eventClipboard.current,run:()=>command('v')},
      {text:'Duplicate events',hint:'⌘B',disabled:!points.length,run:()=>command('b')},
      {text:'Delete events',hint:'⌫',disabled:!points.length,run:()=>command('erase')},
      null,
      {text:'Insert current controller value',hint:'⌘I',run:()=>command('i')},
      {text:'Auto smoothing',checked:auto,run:()=>smoothing(!auto)},
      {text:'Smooth events',disabled:!points.length,run:()=>write(smoothEvents(points,props.range))},
      {text:'Scale levels…',hint:'⌥X',disabled:!points.length||!openEvents,run:()=>openEvents?.(event,'Scale levels')},
      {text:'LFO…',hint:'⌥O',disabled:!openEvents,run:()=>openEvents?.(event,'LFO')},
      {text:'Turn into automation clip…',disabled:!points.length||!openEvents,run:()=>openEvents?.(event,'Automation clip')},
      null,
      {text:'Previous controller',hint:'⌘↑',run:()=>command('arrowup')},
      {text:'Next controller',hint:'⌘↓',run:()=>command('arrowdown')},
    ])
  }
  const [requested,setHeight] = useState<number>()
  const height = Math.min(requested ?? Math.min(93,Math.max(42,Math.floor(mainHeight*.25))),Math.max(32,mainHeight-96))
  const [lineMode,setLine] = useState(false)
  const center=parameter==='pan'||parameter==='fine'
  const [hint,setHint]=useState('')
  const notes = useMemo(() => pattern.notes.filter(n =>
    (n.channel === channel.id||selected.has(n.id)) && n.start*px >= x-8 && n.start*px <= x+width+8),
    [pattern.notes,channel.id,selected,px,x,width])
  const graph = useMemo(()=>{
    const ordinate = (value: number) => (1-value)*(height-12)+6
    const background=showing.filter(n=>n.channel!==channel.id&&!selected.has(n.id)&&
      n.start*px>=x-8&&n.start*px<=x+width+8)
    const repeated=new Set(repeats)
    const dense=background.length>80
    const stems=compactItems(dense?repeats:[...background,...repeats],px,selected,true)
    return <>
      {dense&&denseStems(lengths,compactItems(background,px,selected,true),x,px,width,height,center?height/2:height,parameter,palette)}
      {[...stems,...compactItems(notes,px,selected,true)].map(n => {
      const v = propertyLevel(n,parameter)
      const y = ordinate(v)
      const base = center ? height/2 : height
      return <div key={n.id} className={'daw-ed-stem'+(selected.has(n.id)?' selected':n.channel!==channel.id?' ghost':repeated.has(n)?' repeat':
        n.start>=(loops.get(n.channel)??Infinity)-1e-8?' ghost':'')}
        title={propertyLabels[parameter]+' · '+propertyText(parameter,v)}
        style={{left:n.start*px-x, top:Math.min(base,y), height:Math.abs(base-y),color:selected.has(n.id)?undefined:noteColor(n,palette)}}>
        <i style={{top:Math.max(0,y-base),width:lengths?Math.max(3,n.length*px-1):0}}/>
      </div>
      })}
    </>
  },[notes,x,px,height,center,parameter,selected,showing,channel.id,width,repeats,loops,palette,lengths])

  function gesture(e: Pointer<HTMLDivElement>) {
    if (e.button !== 0 && e.button !== 2) return
    const rect = e.currentTarget.getBoundingClientRect()
    const group = uid()
    const point = (ev: {clientX:number;clientY:number}) => ({
      step: Math.max(0,(ev.clientX-rect.left+x)/px),
      value: clamp(1-(ev.clientY-rect.top-6)/(rect.height-12),0,1)
    })
    const origin = point(e)
    const line = (lineMode || e.shiftKey) && e.button===0
    let last = origin.step
    const original = new Map(notes.map(n=>[n.id,n]))
    let previous = new Set<string>()
    const draw = (ev: {clientX:number;clientY:number}) => {
      const {step,value} = point(ev)
      const start = Math.min(last,step)-5/px
      const end = Math.max(last,step)+5/px
      if (!line) last = step
      const hits = notes.filter(n => n.start >= start && n.start <= end && (!selected.size || selected.has(n.id)))
      if (!hits.length && !previous.size) return
      const ids = new Set(hits.map(n => n.id))
      const reset = previous
      previous = line ? ids : new Set()
      edit(d => {
        const active = d.patterns.find(a => a.id === pattern.id)
        for (const n of active?.notes ?? []) {
          if (!ids.has(n.id)) {
            if (reset.has(n.id)) {
              const before = original.get(n.id)!
              Object.assign(n,{[parameter]:before[parameter]})
            }
            continue
          }
          const fraction = step===origin.step ? 1 : clamp((n.start-origin.step)/(step-origin.step),0,1)
          const level = line ? origin.value+(value-origin.value)*fraction : value
          drawProperty(n,parameter,e.button===2?null:level)
        }
      },group)
    }
    draw(e)
    return drag(e,(_dx,_dy,ev)=>draw(ev))
  }

  function changeParameter(value:string){
    const lane=lanes.find(t=>eventId(t)===value)??ready.find(t=>eventId(t)===value)
    chooseEvent(lane)
    setHint('')
    if(!lane)setParameter(value as Property)
  }
  return <div className="daw-ed-control" onKeyDown={eventKeys} style={{height:height+9}}>
    <div className="daw-ed-splitter" title="Resize control editor · Right-click to reset height or hide · Shift+Enter to toggle" onPointerDown={e => {
      if(e.button===2&&requested!==undefined)return setHeight(undefined)
      if(e.button===2)return close()
      const max = Math.max(44,(e.currentTarget.parentElement?.parentElement?.clientHeight ?? 300)-125)
      drag(e,(_dx,dy) => setHeight(clamp(height + (props.above?dy:-dy),44,max)))
    }}/>
    <div className={'daw-ed-param'+(event?' event':'')+(height<90?' compact':'')}>
      <select aria-label="Control parameter" title={(event?'Edit events · '+event.name:'Cycle note controls (Shift+F)')+' · Scroll to switch targets'}
        value={event?eventId(event):parameter} onChange={e=>{changeParameter(e.target.value);e.currentTarget.blur()}}
        onWheel={e=>{
          if(!e.deltaY)return
          const {selectedIndex,options}=e.currentTarget
          const next=(selectedIndex+Math.sign(e.deltaY)+options.length)%options.length
          changeParameter(options[next]!.value)
        }}>
        {properties.map(key=><option key={key} value={key}>{propertyLabels[key]}</option>)}
        {!!lanes.length&&<optgroup label="Pattern events">
          {lanes.map(t=><option key={eventId(t)} value={eventId(t)}>{project.inserts[t.insert]?.name} · {t.name}</option>)}
        </optgroup>}
        {!!ready.length&&<optgroup label="Channel controls">
          {ready.map(t=><option key={eventId(t)} value={eventId(t)}>{t.name}</option>)}
        </optgroup>}
      </select>
      {event?<select onContextMenu={eventMenu} aria-label="Pattern event tool" title="Draw (P) · Paint (B) · Line (L) · Interpolate (I) · Edit (V) · Erase (D) · Select (E)" value={eventTool}
        onChange={e=>{setEventTool(e.target.value as EventTool);e.currentTarget.blur()}}>
        {(['Draw','Paint','Line','Interpolate','Edit','Erase','Select'] as const).map(t=><option key={t}>{t}</option>)}
      </select>:<>
      <button type="button" title="Draw a straight line (Shift-drag)" aria-label="Line tool" aria-pressed={lineMode}
        onClick={()=>setLine(!lineMode)}><Slash size={12}/></button>
      <button type="button" title="Draw freehand" aria-label="Draw freehand" aria-pressed={!lineMode}
        onClick={()=>setLine(false)}><ChartNoAxesColumn size={12}/></button></>}
      {event&&<button type="button" aria-label="Pattern event menu" title="Event commands · Focus the event lane to edit with shortcuts"
        aria-pressed={auto} onClick={eventMenu} onContextMenu={eventMenu}><ChevronRight size={13} fill="currentColor"/></button>}
      <button type="button" title="LFO (Alt+O)" aria-label={event?'Event LFO':'Note property LFO'} onClick={()=>event?openEvents?.(event,'LFO'):lfo()}><AudioWaveform size={13}/></button>
      {openEvents&&<button type="button" className="daw-open-events" title="Edit pattern events" aria-label="Edit pattern events"
        onClick={()=>openEvents(event)}><Spline size={12}/><span>Events</span></button>}
      {hint&&<output>{hint}</output>}
    </div>
    {event?<EventGraph project={project} pattern={pattern} spec={event} points={points} auto={auto}
      width={width} height={height} px={px} x={x} tool={eventTool} snap={props.snap}
      status={(_,value)=>setHint(String(Number(level(event.target,value).toFixed(3))))}
      head={headX<0?null:(x+headX)/px} range={props.range} select={r=>props.setRange?.(r,'pattern')}
      write={write}/>:<div className="daw-ed-graph" style={{backgroundPositionX:-x}} onPointerDown={gesture}
      onPointerMove={e=>{
        setHint(propertyText(parameter,clamp(1-(e.clientY-e.currentTarget.getBoundingClientRect().top-6)/(height-12),0,1)))
      }} onPointerLeave={()=>setHint('')}
      title="Drag to edit notes · Shift-drag for a line · Right-click to reset">
      {center && <div className="daw-ed-centre"/>}
      {graph}
      <div className="daw-ed-head" style={{left:headX}}/>
    </div>}
  </div>
}
