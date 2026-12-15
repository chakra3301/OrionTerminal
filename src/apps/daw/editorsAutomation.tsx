import { useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type MouseEvent } from 'react'
import { AudioWaveform, ChevronsDownUp, ChevronsUpDown, ChevronRight, Paintbrush, Pencil, Plus, Rows3, Slash, Trash2, X } from 'lucide-react'
import { AutomationLfoDialog } from './AutomationLfoDialog'
import { clamp, stepsPerBeat, uid, type Automation } from './model'
import { matches, targets, type Target } from './automation'
import { valueAt, type Curve } from './audioPlan'
import { drag, Tool, usePopup } from './controls'
import { shapeLabels, shapes, type Shape } from './editorsCurves'
import { AutomationGraph, type GraphTool } from './editorsAutomationGraph'
import { PlacedLaneGraph } from './editorsPlacementGraph'
import { curveColors as colors, placementName } from './editorsPlacement'
import type { EditorProps } from './Editors'
import './editorsAutomation.css'

type Props=EditorProps&{x:number;width:number;px:number;mainHeight:number;headX:number;close:()=>void;highlight:(lane:Target)=>void
  place:(lane:Target)=>void;flatten:(lane:Automation)=>void;lfo:(lane:Target)=>void}
type Row={key:string;item:Target;lane?:Automation;top:number;height:number;compact:boolean}
type Spec=ReturnType<typeof targets>[number]
const keyOf=(t:Target)=>t.insert+'|'+t.target
const empty:Curve=[]

export function AutomationLanes(props:Props) {
  const {project:p,edit,x,width,px,mainHeight,headX,snap,close,automationFocus}=props
  const list=useRef<HTMLDivElement>(null)
  const {menu,message}=usePopup()
  const [selection,select]=useState<Target>(()=>automationFocus??p.automation[0]??{insert:0,target:'volume'})
  const [folded,fold]=useState(()=>new Set(p.automation.slice(3).map(keyOf)))
  const [requested,resize]=useState<number>()
  const [scroll,setScroll]=useState(0)
  const [tool,setTool]=useState<GraphTool>('point')
  const [lfoId,showLfo]=useState<string>()
  const lfoLane=lfoId&&p.automation.find(a=>a.id===lfoId)
  const [shape,setShape]=useState<Shape>('linear')
  const [reveal,setReveal]=useState<string>()
  const copy=useRef<Curve|undefined>(undefined)
  const insert=p.inserts[selection.insert]?selection.insert:0
  const specs=useMemo(()=>{
    const cache=new Map<number,Spec[]>()
    return (index:number)=>{
      if(!cache.has(index))cache.set(index,targets(p,index))
      return cache.get(index)!
    }
  },[p])
  const options=specs(insert)
  const target=options.find(s=>s.target===selection.target)??options[0]!
  const current={insert,target:target.target}
  const key=keyOf(current)
  useLayoutEffect(()=>props.highlight(current),[key])
  const lane=p.automation.find(a=>matches(a,current))
  const total=p.automation.length+(lane?0:1)
  const height=clamp(requested??Math.min(266,total===1?138:mainHeight*.43),72,Math.max(72,mainHeight-92))
  const viewport=height-36
  const rows=useMemo(()=>{
    const result:Row[]=[]
    const expanded=total-p.automation.reduce((n,a)=>n+Number(folded.has(keyOf(a))),0)
    const openHeight=clamp(Math.floor((viewport-25*Math.min(total-expanded,2))/Math.max(1,Math.min(expanded,3))),59,Math.max(84,viewport))
    let top=0
    function row(item:Target,lane?:Automation) {
      const id=keyOf(item)
      const compact=!!lane&&folded.has(id)
      const size=compact?25:openHeight
      result.push({key:id,item,lane,top,height:size,compact})
      top+=size
    }
    for(const a of p.automation)row(a,a)
    if(!lane)row(current)
    return {items:result,height:top}
  },[p.automation,lane,key,total,folded,viewport])
  const activeInserts=useMemo(()=>new Set(p.automation.map(a=>a.insert)),[p.automation])
  const assigned=useMemo(()=>new Set(p.automation.map(keyOf)),[p.automation])
  function expand(t:Target,show=true) {
    const id=keyOf(t)
    select({insert:t.insert,target:t.target})
    fold(prev=>{
      if(!prev.has(id))return prev
      const next=new Set(prev);next.delete(id);return next
    })
    if(show)setReveal(id)
  }
  useLayoutEffect(()=>{if(automationFocus)expand(automationFocus)},[automationFocus])
  useLayoutEffect(()=>{
    const el=list.current!
    if(reveal) {
      const row=rows.items.find(r=>r.key===reveal)
      if(row&&row.top<el.scrollTop)el.scrollTop=row.top
      else if(row&&row.top+row.height>el.scrollTop+viewport)el.scrollTop=row.top+row.height-viewport
      setReveal(undefined)
    }
    if(scroll!==el.scrollTop)setScroll(el.scrollTop)
  },[rows,reveal,viewport])
  function write(t:Target,points:Curve,id=uid()) {
    if(points.length>50000)return message('Automation limit','A lane can hold 50,000 points.')
    if(p.automation.length>=1024&&!assigned.has(keyOf(t)))return message('Automation limit','A project can hold 1,024 automation lanes.')
    edit(d=>{
      const existing=d.automation.find(a=>matches(a,t))
      if(!points.length)d.automation=d.automation.filter(a=>!matches(a,t))
      else if(existing)existing.points=points
      else if(d.automation.length<1024)d.automation.push({id,insert:t.insert,target:t.target,points})
    },id)
  }
  function rowMenu(e:MouseEvent,row:Row,spec:Spec) {
    const points=row.lane?.points??empty
    menu(e,[
      {text:row.compact?'Expand lane':'Collapse lane',disabled:!row.lane,
        run:()=>row.compact?expand(row.item):fold(new Set([...folded,row.key]))},
      {text:row.lane?.clips?.length?'Show Playlist clip':'Place in Playlist',run:()=>props.place(row.item)},
      {text:'Clip LFO settings…',disabled:!row.lane,run:()=>showLfo(row.lane?.id)},
      {text:'Generate LFO points…',hint:'⌥O',run:()=>props.lfo(row.item)},
      ...(row.lane?.clips?[{text:'Convert to continuous lane',run:()=>props.flatten(row.lane!)}]:[]),
      ...(props.curvePreset?[
        {text:'Import FL automation clip…',run:()=>props.curvePreset?.(row.item,false)},
        {text:'Export FL automation clip…',disabled:!points.length,run:()=>props.curvePreset?.(row.item,true)},
      ]:[]),
      {text:'Copy curve',disabled:!points.length,run:()=>{copy.current=points}},
      {text:'Paste curve',disabled:!copy.current,run:()=>write(row.item,copy.current!.map(n=>({...n})))},
      {text:'Invert levels',disabled:!points.length,run:()=>write(row.item,points.map(n=>({...n,value:1-n.value})))},
      {text:'Reset to current level',run:()=>write(row.item,[{step:0,value:spec.initial}])},
      {text:'Delete lane',disabled:!points.length,run:()=>write(row.item,[])},
    ])
  }
  function renderRow(row:Row,index:number) {
    const {item,key:id,lane:a,top,height,compact}=row
    const spec=specs(item.insert).find(s=>s.target===item.target)??{target:item.target,name:'Unavailable · '+item.target,center:false,initial:0}
    const track=p.inserts[item.insert]?.name??'Insert '+item.insert
    const parts=spec.name.split(' · ')
    const parameter=parts.pop()!
    const source=parts.length?parts.join(' · '):track
    const points=a?.points??empty
    const at=props.mode==='song'?props.step:0
    const value=points.length&&!a?.clips?valueAt(points,at):spec.initial
    const readout=a?.clips?a.clips.length+' clip'+(a.clips.length===1?'':'s'):Math.round(value*100)+'%'
    const selected=id===key
    const title=placementName(track,spec.name)
    const show=()=>expand(item,false)
    return <div className={'daw-auto-row'+(selected?' selected':'')+(compact?' compact':'')} key={id}
      style={{height,top,'--curve':colors[index%colors.length]} as CSSProperties}>
      <div className="daw-auto-label" onContextMenu={e=>rowMenu(e,row,spec)}>
        <button title={(compact?'Expand ':'Collapse ')+title} disabled={!a} onClick={()=>{
          if(compact)expand(item)
          else fold(new Set([...folded,id]))
        }}><ChevronRight size={12}/></button>
        <button title={title+' · Right-click for options'} aria-pressed={selected} onClick={()=>expand(item)}>
          {!compact&&<span>{source}</span>}
          <b>{compact?item.insert+' · '+parameter:parameter}</b>
          {!compact&&<small>{readout} · {points.length} pts{a?.lfo?.enabled?' · LFO':''}</small>}
        </button>
      </div>
      {a?.clips?<PlacedLaneGraph project={p} lane={a} edit={edit} x={x} width={width} height={height-1} px={px}
        headX={headX} baseline={spec.initial} center={spec.center} compact={compact} snap={snap}
        name={title} focus={show} tool={tool} shape={shape}/>:
      <AutomationGraph lfo={a?.lfo} beat={stepsPerBeat(p)} points={points} x={x} width={width} height={height-1} px={px} headX={headX} baseline={spec.initial}
        center={spec.center} compact={compact} snap={snap} name={title} focus={show} tool={tool} shape={shape}
        write={(points,id)=>write(item,points,id)}/>}
    </div>
  }
  return <div className="daw-ed-automation" style={{height}}>
    {lfoLane&&<AutomationLfoDialog lane={lfoLane} project={p} edit={edit} close={()=>showLfo(undefined)}/>}

    <div className="daw-ed-splitter" title="Resize automation lanes" onPointerDown={e=>drag(e,(_,dy)=>
      resize(clamp(height-dy,72,Math.max(72,mainHeight-92))))}/>
    <div className="daw-auto-tools">
      <select aria-label="Automation insert" value={insert} onChange={e=>{
        const index=Number(e.target.value)
        const next=specs(index).find(s=>s.target===target.target)
        expand({insert:index,target:next?.target??'volume'})
        e.currentTarget.blur()
      }}>
        {p.inserts.map((s,i)=><option key={i} value={i}>{activeInserts.has(i)?'• ':''}{i?i+' · ':''}{s.name}</option>)}
      </select>
      <select aria-label="Control parameter" value={current.target} onChange={e=>{
        expand({insert,target:e.currentTarget.value as Target['target']})
        e.currentTarget.blur()
      }}>
        {options.map(t=><option key={t.target} value={t.target}>
          {assigned.has(keyOf({insert,target:t.target}))?'• ':''}{t.name}
        </option>)}
      </select>
      <Tool title="Add automation lane" disabled={!!lane} onClick={()=>write(current,[{step:0,value:target.initial}])}><Plus size={14}/></Tool>
      <Tool title={lane?.clips?.length?'Show Playlist automation clip':'Place automation in Playlist'} onClick={()=>props.place(current)}><Rows3 size={13}/></Tool>
      <Tool title="Point tool" active={tool==='point'} onClick={()=>setTool('point')}><Pencil size={13}/></Tool>
      <Tool title="Line tool" active={tool==='line'} onClick={()=>setTool('line')}><Slash size={13}/></Tool>
      <Tool title="Paint automation" active={tool==='paint'} onClick={()=>setTool('paint')}><Paintbrush size={13}/></Tool>
      <Tool title="Clip LFO settings" disabled={!lane} active={lane?.lfo?.enabled} onClick={()=>showLfo(lane?.id)}><span style={{fontSize:9}}>LFO</span></Tool>
      <Tool title="Automation LFO (Alt+O)" onClick={()=>props.lfo(current)}><AudioWaveform size={14}/></Tool>
      <select aria-label="New segment shape" value={shape} onChange={e=>{setShape(e.currentTarget.value as Shape);e.currentTarget.blur()}}>
        {shapes.map(s=><option key={s} value={s}>{shapeLabels[s]}</option>)}
      </select>
      <Tool title="Collapse lanes" disabled={!p.automation.length} onClick={()=>fold(new Set(assigned))}><ChevronsDownUp size={14}/></Tool>
      <Tool title="Expand lanes" disabled={!folded.size} onClick={()=>{fold(new Set());setReveal(key)}}><ChevronsUpDown size={14}/></Tool>
      <Tool title="Delete automation" disabled={!lane} onClick={()=>write(current,[])}><Trash2 size={13}/></Tool>
      <small>{p.automation.length} {p.automation.length===1?'lane':'lanes'}</small>
      <Tool title="Hide automation lanes" onClick={close}><X size={14}/></Tool>
    </div>
    <div className="daw-auto-list" ref={list} onScroll={e=>setScroll(e.currentTarget.scrollTop)}>
      <div style={{position:'relative',height:rows.height}}>
        {rows.items.map((row,i)=>row.top+row.height<scroll-80||row.top>scroll+viewport+80?null:renderRow(row,i))}
      </div>
    </div>
  </div>
}
