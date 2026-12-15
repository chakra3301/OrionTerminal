import { useMemo, useState, type PointerEvent as Pointer } from 'react'
import { drag } from './controls'
import { clamp, uid, type AutomationPoint, type Pattern, type Project } from './model'
import type { Curve } from './curve'
import type { TimeRange } from './audioPlan'
import { changed, dragShape, dragTension, geometry, hitPoint, pointValue } from './editorsCurves'
import { EditPoint } from './editorsAutomationGraph'
import { drawEvents, eraseEvents, eventRange, interpolateEvents, withBaseline, type EventInfo, type EventTool } from './editorsEvents'
import { useSnapGrid } from './editorsSnapView'
import { meterMap } from './editorsMeter'
import './editorsEvent.css'

type Props={
  project:Project;pattern:Pattern;spec:EventInfo;points:Curve
  x:number;width:number;px:number;height:number;snap:number
  tool:EventTool;range?:TimeRange;select:(range?:TimeRange)=>void
  write:(points:Curve,id?:string)=>void;status?:(at:number,value:number)=>void
  head:number|null;notes?:boolean;preview?:Curve;auto?:boolean;background?:React.ReactNode
  cell?:boolean;segments?:number
}

export function EventGraph(props:Props) {
  const {project,pattern,spec,points,x,width,px,height,snap,tool,range,select,write,status,head,preview}=props
  const projectMeter=useMemo(()=>meterMap(project,pattern.id),[project.markers,project.signature,project.ppq,pattern.id])
  const meter=useSnapGrid()?.map??projectMeter
  const grid=snap||1
  const segments=props.segments??0
  const [region,mark]=useState<TimeRange>()
  const [index,inspect]=useState<number>()
  const [hover,track]=useState<{x:number;y:number}>()
  const area=useMemo(()=>({x,width,px,height}),[x,width,px,height])
  const {d,dots,handles}=useMemo(()=>{
    const data=withBaseline(preview??points,spec.initial)
    const g=geometry(data,spec.initial,area,tool!=='Edit'||!!preview)
    if(data!==points&&!preview) {
      g.dots=g.dots.filter(n=>n.index>0).map(n=>({...n,index:n.index-1}))
      g.handles=g.handles.filter(n=>n.index>0).map(n=>({...n,index:n.index-1}))
    }
    return g
  },[points,spec.initial,area,tool,preview])
  const gridlines=useMemo(()=>{
    const spacing=(step:number,min:number)=>step*px>=min
    function vertical(step:number,start:number,end:number) {
      let path=''
      for(let i=Math.max(0,Math.ceil((x/px-start)/step));i*step+start<end;i++)
        path+='M'+Math.round((i*step+start)*px-x)+' 0V'+height
      return path
    }
    let fine='',beats='',bars='',stripes=''
    for(const {start,end,bar,beat,index} of meter.sections(x/px,(x+width)/px)) {
      if(segments&&spacing(bar*segments,3)) {
        const period=segments*2
        const current=index+Math.max(0,Math.floor((x/px-start)/bar))
        for(let i=Math.floor(current/period)*period+segments;i<index+(end-start)/bar;i+=period) {
          const left=Math.max(start,start+(i-index)*bar)
          const right=Math.min(end,start+(i-index+segments)*bar)
          if(left<right)stripes+='M'+Math.round(left*px-x)+' 0H'+Math.round(right*px-x)+'V'+height+'H'+Math.round(left*px-x)+'Z'
        }
      }
      const unit=meter.interval(start,grid)
      if(unit<beat&&spacing(unit,5))fine+=vertical(unit,start,end)
      if(beat<bar&&spacing(beat,6))beats+=vertical(beat,start,end)
      bars+=vertical(bar*2**Math.max(0,Math.ceil(Math.log2(8/(bar*px)))),start,end)
    }
    let rows=''
    const count=height<120?4:height<250?10:20
    for(let i=0;i<=count;i++)rows+='M0 '+Math.round(6+(height-12)*i/count)+'H'+width
    return <>
      {stripes&&<path d={stripes} fill="#0d202f" opacity=".19"/>}
      <path d={rows} stroke="#91aab8" opacity=".23"/>
      {fine&&<path d={fine} stroke="#213842" opacity=".55"/>}
      {beats&&<path d={beats} stroke="#243844"/>}
      <path d={bars} stroke="#192b37"/>
    </>
  },[width,height,x,px,meter,grid,segments])
  const score=useMemo(()=>{
    if(!props.notes)return
    const levels=new Map<number,number>()
    for(const n of pattern.notes)if(!n.muted&&!n.slide&&n.start*px>=x&&n.start*px<=x+width) {
      const time=Math.round(n.start*px-x)
      levels.set(time,Math.max(n.velocity,levels.get(time)??0))
    }
    let path=''
    for(const [dx,value] of levels)path+='M'+dx+' '+(height-6)+'v-'+Math.round(value*(height-12))
    return <path d={path} stroke="#bbe7d3" opacity=".31" strokeWidth={Math.min(3,px/4)}/>
  },[props.notes,pattern.notes,px,x,height,width])
  const band=(span:TimeRange,className:string)=><div className={className} style={{
    left:(span.start*px-x),width:Math.max(1,(span.end-span.start)*px),
  }}/>
  const length=pattern.length
  const stepAt=(at:number,quantum:number)=>clamp(meter.quantize((x+at)/px,quantum,props.cell),0,length)
  const locate=(e:{clientX:number;clientY:number},rect:DOMRect)=>({
    dx:clamp(e.clientX-rect.left,0,width),dy:clamp(e.clientY-rect.top,0,height),
    value:pointValue(e.clientY-rect.top,height),
  })
  function gesture(e:Pointer<HTMLDivElement>) {
    if(preview||e.button!==0&&e.button!==2)return
    e.preventDefault()
    const el=e.currentTarget
    el.focus({preventScroll:true})
    const rect=el.getBoundingClientRect(),first=locate(e,rect)
    const id=uid(),active=e.metaKey||e.ctrlKey?'Select':tool
    const tick=e.altKey||active==='Paint'?0:snap
    const start=stepAt(first.dx,tick)
    const size=tick?meter.interval(start,tick):1/meter.ticksPerStep
    if(active==='Select'||active==='Erase'||active==='Interpolate') {
      let span=eventRange(start,start,size,length)
      mark(span)
      return drag(e,(_dx,_dy,p)=>{
        span=eventRange(start,stepAt(locate(p,rect).dx,p.altKey?0:tick),size,length)
        mark(span)
      },()=>{
        mark(undefined)
        if(active==='Select')select(span)
        else write(active==='Erase'?eraseEvents(points,span,length,spec.initial):
          interpolateEvents(points,span,spec.initial,e.button===2||props.auto),id)
      })
    }
    if(active==='Edit') {
      const dot=hitPoint(points,area,first.dx,first.dy)
      if(dot>=0) {
        if(e.button===2)return write(points.filter((_,i)=>i!==dot),id)
        const original=points[dot]!
        return drag(e,(dx,dy,p)=>{
          const step=Math.abs(dx)<3||p.shiftKey?original.step:clamp(meter.quantize(original.step+dx/px,p.altKey?0:tick,props.cell),0,length)
          write(changed(points,dot,{step,value:clamp(original.value-dy/(height-12),0,1)},1/meter.ticksPerStep),id)
        })
      }
      const handle=handles.find(h=>(h.x-first.dx)**2+(h.y-first.dy)**2<=42)
      if(handle) {
        const i=handle.index
        if(e.button===2)return write(changed(points,i,{shape:'linear',tension:0}),id)
        const a=points[i]!,b=points[i+1]!
        return drag(e,(_dx,_dy,p)=>write(changed(points,i,{
          tension:dragTension(a,b,_dy,locate(p,rect).value),shape:dragShape(a),
        }),id))
      }
    }
    const straight=active==='Line'||e.button===2
    const shape=props.auto?'smooth' as const:!straight&&active==='Draw'&&tick?'hold' as const:'linear' as const
    const origin:AutomationPoint={step:start,value:first.value,shape}
    let last=origin,stroke:Curve=[origin]
    write(drawEvents(points,stroke,spec.initial),id)
    drag(e,(_dx,_dy,p)=>{
      const here=locate(p,rect)
      const step=stepAt(here.dx,p.altKey?0:tick)
      const value=p.shiftKey?first.value:here.value
      const current={step,value,shape}
      if(last.step===step&&last.value===value)return
      if(straight)stroke=step===start?[current]:step<start?[current,origin]:[origin,current]
      else if(active==='Edit')stroke=[current]
      else {
        const from=Math.min(last.step,step),to=Math.max(last.step,step)
        const next:Curve=[]
        // Draw preserves snapped cells. Paint and unsnapped freehand keep
        // their recorded vertices and interpolate between pointer reports.
        if(tick&&!p.altKey&&to-from<=4096*tick) {
          const a=last.step<step?last:current,b=a===last?current:last
          for(let i=1;from+i*tick<to-1e-7;i++)next.push({
            step:from+i*tick,value:a.value+(b.value-a.value)*i*tick/(to-from),shape,
          })
        }
        if(from<to)next.push(last)
        next.push(current)
        next.sort((a,b)=>a.step-b.step)
        stroke=stroke.filter(n=>n.step<from-1e-8).concat(next,stroke.filter(n=>n.step>to+1e-8))
      }
      last=current
      write(drawEvents(points,stroke,spec.initial),id)
    })
  }
  const center=spec.center?height/2:height-6
  return <div className={'daw-event-graph event-'+tool} aria-label={spec.name+' events'} tabIndex={0}
    style={{height}} onContextMenu={e=>e.preventDefault()} onPointerDown={gesture}
    onDoubleClick={e=>{
      if(tool!=='Edit'||preview)return
      const {dx,dy}=locate(e,e.currentTarget.getBoundingClientRect())
      const i=hitPoint(points,area,dx,dy)
      if(i>=0)inspect(i)
    }}
    onPointerMove={e=>{
      const {dx,dy,value}=locate(e,e.currentTarget.getBoundingClientRect())
      const step=stepAt(dx,e.altKey||tool==='Paint'?0:snap)
      track({x:step*px-x,y:dy})
      status?.(step,value)
    }} onPointerLeave={()=>track(undefined)}>
    {range&&band(range,'event-selection')}
    {region&&band(region,'event-preview')}
    {props.background&&<div className="event-wave" style={{left:-x}}>{props.background}</div>}
    <svg width={width} height={height}>
      <g shapeRendering="crispEdges">{gridlines}</g>
      {score}
      {spec.center&&<path d={'M0 '+center+'H'+width} stroke="#adc3cd" strokeDasharray="4 3"/>}
      <path d={d+' V'+center+'H-7Z'} fill="currentColor" opacity={preview?.65:.49}/>
      <path d={d} fill="none" stroke="currentColor" strokeWidth={1.6}/>
      {dots.map(p=><circle key={p.index} cx={p.x} cy={p.y} r="4" fill="currentColor" stroke="#25363e"/>)}
      {handles.map(p=><circle key={p.index} cx={p.x} cy={p.y} r="3.5" fill="#364650" stroke="currentColor"/>)}
      {hover&&<path d={'M'+hover.x+' 0V'+height+' M0 '+hover.y+'H'+width} stroke="#d2e7fa" opacity=".6" strokeDasharray="4 2"/>}
    </svg>
    {head!==null&&<i className="event-head" style={{left:head*px-x}}/>}
    {index!==undefined&&points[index]&&<EditPoint point={points[index]} close={()=>inspect(undefined)}
      apply={point=>{write(changed(points,index,{...point,step:Math.min(length,point.step)},1/meter.ticksPerStep));inspect(undefined)}}/>}
  </div>
}
