import { useLayoutEffect, useMemo, useRef, useState, type MouseEvent, type PointerEvent as Pointer } from 'react'
import { Spline, X } from 'lucide-react'
import { drag, usePopup } from './controls'
import { clipLfoOscillator } from './automationLfo'
import { afterStep, type Curve } from './audioPlan'
import { clamp, uid, type AutomationLfo, type AutomationPoint } from './model'
import { slidePoint, stepStroke } from './editorsStepCurve'
import { useSnapGrid } from './editorsSnapView'
import { changed, defaultTension, dragShape, dragTension, geometry, hitPoint, pointStep, pointValue, ramp, shapeLabels, shapes, type Shape } from './editorsCurves'

export type GraphTool='point'|'line'|'paint'|'step'
type Props={
  points:Curve; x:number; width:number; height:number; px:number; headX:number
  placed?:boolean;origin?:number;slide?:boolean;inlineEdit?:boolean;lfo?:AutomationLfo;beat?:number
  baseline:number; center:boolean; compact:boolean; snap:number; name:string
  focus:()=>void; tool:GraphTool; shape:Shape; write:(points:Curve,id?:string,slide?:boolean)=>void
}
type Pick={x:number;y:number;step:number;value:number;dot:number;handle:number}

export function EditPoint({point,close,apply}:{point:AutomationPoint;close:()=>void;apply:(p:AutomationPoint)=>void}) {
  const ref=useRef<HTMLDialogElement>(null)
  const [shape,setShape]=useState<Shape>(point.shape??'linear')
  const [tension,setTension]=useState(point.tension??0)
  const curved=shape!=='linear'&&shape!=='hold'
  useLayoutEffect(()=>{
    const dialog=ref.current!
    dialog.showModal()
    return ()=>dialog.close()
  },[])
  return <dialog ref={ref} aria-label="Automation point" className="daw-note-props daw-auto-dialog"
    onPointerDown={e=>e.stopPropagation()} onDoubleClick={e=>e.stopPropagation()} onContextMenu={e=>e.stopPropagation()}
    onCancel={e=>{e.preventDefault();close()}} onKeyDown={e=>e.stopPropagation()}>
    <form onSubmit={e=>{
      e.preventDefault()
      const data=new FormData(e.currentTarget)
      apply({step:Number(data.get('step')),value:Number(data.get('level'))/100,shape,tension:curved?tension:0})
    }}>
      <header><Spline size={15}/><b>Automation point</b><span/><button title="Close" type="button" onClick={close}><X size={14}/></button></header>
      <section>
        <label>Step<input name="step" type="number" step="any" min={0} max={1_000_000} defaultValue={point.step} required/></label>
        <label>Level (%)<input name="level" type="number" step="any" min={0} max={100} defaultValue={point.value*100} required/></label>
        <label>Following segment<select aria-label="Following segment" value={shape} onChange={e=>setShape(e.target.value as Shape)}>
          {shapes.map(s=><option key={s} value={s}>{shapeLabels[s]}</option>)}
        </select></label>
        <label>Tension <output>{Math.round(tension*100)}%</output>
          <input aria-label="Tension" type="range" min={-1} max={1} step={.001} value={tension} disabled={!curved} onChange={e=>setTension(+e.target.value)}/>
        </label>
      </section>
      <footer><button type="button" onClick={close}>Cancel</button><button type="submit">Accept</button></footer>
    </form>
  </dialog>
}

export function AutomationGraph(props:Props) {
  const {points,x,width,height,px,headX,baseline,center,compact,snap,name,focus,tool,shape,write}=props
  const {menu}=usePopup()
  const grid=useSnapGrid()
  const spacing=1/(grid?.map.ticksPerStep??24)
  const offset=props.origin??0
  const snapped=(step:number,tick:number)=>grid?
    clamp(grid.map.quantize(step+offset,tick)-offset,0,1_000_000):pointStep(step,tick)
  const [index,inspect]=useState<number>()
  const [value,read]=useState('')
  const area=useMemo(()=>({x,width,height,px}),[x,width,height,px])
  const {d,dots,handles}=useMemo(()=>geometry(points,baseline,area,compact),[points,baseline,area,compact])
  const modulation=useMemo(()=>{
    if(!props.lfo?.enabled||!points.length||!(width>0)||!(px>0))return
    const osc=clipLfoOscillator(props.lfo,props.beat??4,4/spacing)
    const n=Math.min(2048,Math.ceil(width))
    return Array.from({length:n+1},(_,i)=>{
      const screen=i*width/n
      const step=Math.max(0,(screen+x)/px)
      const value=osc.value(points,props.placed?step:Math.min(step,points.at(-1)!.step))
      return (i?'L':'M')+screen.toFixed(1)+' '+(6+(height-12)*(1-value)).toFixed(2)
    }).join('')
  },[points,width,height,px,x,props.placed,props.lfo,props.beat,spacing])
  const ordinate=(ev:{clientY:number},rect:DOMRect)=>pointValue(ev.clientY-rect.top,height)
  function locate(e:MouseEvent<HTMLDivElement>):Pick {
    const rect=e.currentTarget.getBoundingClientRect()
    const dx=e.clientX-rect.left,dy=e.clientY-rect.top
    const dot=hitPoint(points,area,dx,dy)
    const handle=dot>=0?-1:handles.find(h=>(h.x-dx)**2+(h.y-dy)**2<=42)?.index??-1
    return {x:dx,y:dy,dot,handle,value:ordinate(e,rect),step:Math.max(0,(dx+x)/px)}
  }
  const remove=(index:number)=>write(points.filter((_,i)=>i!==index))
  function context(e:MouseEvent<HTMLDivElement>) {
    e.preventDefault()
    focus()
    if(compact)return
    const {dot,handle,step}=locate(e)
    if(dot>=0&&!e.shiftKey)return remove(dot)
    if(handle>=0&&!e.shiftKey)return write(changed(points,handle,{shape:'linear',tension:0}))
    const i=dot>=0?dot:handle>=0?handle:Math.max(0,afterStep(points,step)-1)
    const first=points[i]
    if(!first)return
    if(props.inlineEdit)return inspect(i)
    menu(e,[
      {text:'Point properties…',run:()=>inspect(i)},
      {text:'Reset level',run:()=>write(changed(points,i,{value:baseline}))},
      {text:'Delete point',run:()=>remove(i)},null,
      ...shapes.map(s=>({text:shapeLabels[s],checked:(first.shape??'linear')===s,run:()=>{
        write(changed(points,i,{shape:s,tension:defaultTension(s)}))
      }})),
    ])
  }
  function gesture(e:Pointer<HTMLDivElement>) {
    if(e.button!==0||props.placed&&(e.altKey||e.metaKey||e.ctrlKey))return
    e.preventDefault()
    focus()
    if(compact)return
    const rect=e.currentTarget.getBoundingClientRect()
    const id=uid()
    const {step,value,dot,handle}=locate(e)
    const line=tool==='line'||e.shiftKey&&tool!=='step'&&dot<0
    if(handle>=0&&!line&&tool==='point') {
      const a=points[handle]!,b=points[handle+1]!
      return drag(e,(_,dy,ev)=>{
        const tension=dragTension(a,b,dy,ordinate(ev,rect),ev.ctrlKey||ev.metaKey)
        write(changed(points,handle,{shape:dragShape(a),tension}),id)
        read('Tension '+Math.round(tension*100)+'%')
      },()=>read(''))
    }
    if(dot>=0&&!line&&tool==='point') {
      const original=points[dot]!
      return drag(e,(dx,dy,ev)=>{
        const position=Math.abs(dx)<3||ev.shiftKey&&!e.shiftKey?original.step:snapped(original.step+dx/px,ev.altKey?0:snap)
        const value=e.shiftKey?original.value:clamp(original.value-dy/(height-12),0,1)
        write(props.slide?slidePoint(points,dot,position,value,spacing):changed(points,dot,{step:position,value},spacing),id,props.slide)
      })
    }
    const field=(step:number,value:number):AutomationPoint=>({step,value,shape,tension:defaultTension(shape)})
    const origin=field(snapped(step,e.altKey?0:snap),value)
    let painted=points
    let last=origin
    const advance=(step:number)=>{
      const at=step+offset
      const size=grid?.map.interval(at,snap)??snap
      return grid?Math.min(at+size,grid.map.at(at).next)-offset:step+size
    }
    const stroke=(point:AutomationPoint,pulse=e.shiftKey)=>{
      if(line)write(ramp(points,baseline,origin,point),id)
      else if(tool==='step'){
        const next=stepStroke(painted,baseline,last,point,advance,pulse)
        if(!next){read('50,000 point limit · choose a larger snap');return}
        painted=next
        last=point
        write(next,id)
      }else if(tool==='paint') {
        painted=ramp(painted,baseline,last,point)
        last=point
        write(painted,id)
      } else write(ramp(points,baseline,point,point),id)
    }
    stroke(origin)
    drag(e,(dx,_dy,ev)=>stroke(field(snapped(step+dx/px,ev.altKey?0:snap),ordinate(ev,rect)),ev.shiftKey),()=>read(''))
  }

  return <div aria-label={name+' automation curve'} className="daw-ed-graph daw-auto-graph"
    style={{backgroundPositionX:-x,height}} onPointerDown={gesture}
    onPointerMove={e=>{if(!compact&&!e.buttons)read(Math.round(ordinate(e,e.currentTarget.getBoundingClientRect())*100)+'%')}}
    onPointerLeave={()=>read('')}
    onDoubleClick={e=>{const {dot}=locate(e);if(dot>=0&&!compact)inspect(dot)}}
    onContextMenu={context}
    title={compact?'Open lane':tool==='step'?'Step · Draw per snap interval · Shift for pulses':props.slide?'Slide · Drag to move following points · Hold Shift before grabbing to preserve level':'Drag points to edit · Drag hollow handles for tension · Right-click a segment for shapes or a point to delete'}>
    {center&&<div className="daw-ed-centre"/>}
    <svg width={width} height={height}>
      <path d={d+' V'+height+' H-7Z'} fill="currentColor" opacity={compact?.13:.22}/>
      <path d={d} fill="none" stroke="currentColor" strokeWidth={compact?1:1.5}/>
      {modulation&&<path d={modulation} fill="none" stroke="#ffda99" opacity=".9" strokeWidth="1.2"/>}
      {handles.map(p=><circle className="daw-auto-tension" key={p.index} cx={p.x} cy={p.y} r="3.4">
        <title>Curve tension · Drag vertically · Right-click to reset</title>
      </circle>)}
      {dots.map(p=><circle className="daw-auto-point" key={p.index} cx={p.x} cy={p.y} r="4">
        <title>Step {Number(points[p.index]!.step.toFixed(3))} · {Math.round(points[p.index]!.value*100)}% · Double-click to edit</title>
      </circle>)}
    </svg>
    {value&&!compact&&<output>{value}</output>}
    <div className="daw-ed-head" style={{left:headX}}/>
    {index!==undefined&&points[index]&&<EditPoint point={points[index]} close={()=>inspect(undefined)}
      apply={point=>{write(changed(points,index,point,spacing));inspect(undefined)}}/>}
  </div>
}
