import { useEffect, useMemo, useRef, useState, type MouseEvent, type PointerEvent } from 'react'
import { Cable, ChevronDown, CircleDot, Focus, Layers, Maximize, Minus, Network, Plus, Settings2,
  SlidersHorizontal, Trash2, Workflow } from 'lucide-react'
import { controllerLimit, matches, setController, type Target } from './automation'
import { controllerId } from './controllerBus'
import { controlDestination, controlSource, inputList, moduleList, nodeWidth, parameterGraph, parameterY,
  traceControl, type ControlNode, type Input, type Origin, type Output } from './controlGraph'
import { useControlViewport } from './controlViewport'
import { drag, Tool, usePopup, type MenuItem } from './controls'
import { effects } from './effectNames'
import { setEffect } from './Mixer'
import { makeInsert, type EffectType, type InternalLink } from './model'
import { addChannel } from './project'
import { channelId, curve, emptySlot, fxId, type Point } from './routingGraph'
import { trackLabel, type PatchBayProps } from './routingWidgets'
import './parameters.css'

type Props=PatchBayProps&{start:string;back:()=>void;layers:()=>void}
type Socket={id:string;origin?:Origin;target?:Target;name:string}
type Draw={start:Socket;at:Point;over?:string}
const types=['surface','formula','xyctrl','xyzctrl','peak'] as const
function split(items:MenuItem[]):MenuItem[]{
  if(items.length<=24)return items
  return Array.from({length:Math.ceil(items.length/20)},(_,i)=>({
    text:(i*20+1)+'–'+Math.min(items.length,i*20+20),children:items.slice(i*20,i*20+20),
  }))
}
function meterValue(t:Origin,audio:Props['audio']){
  const v=audio.controller?.(t.source,t.slot,t.output,t.channel)
  return v===undefined?'—':(v*100).toFixed(1)+'%'
}
function Readout({origin,playing,audio}:{origin:Origin;playing:boolean;audio:Props['audio']}) {
  const ref=useRef<HTMLOutputElement>(null)
  useEffect(()=>{
    const update=()=>{if(ref.current)ref.current.value=playing?meterValue(origin,audio):'—'}
    update()
    if(!playing)return
    const timer=window.setInterval(update,60)
    return ()=>window.clearInterval(timer)
  },[playing,audio,origin])
  return <output aria-label="Controller output value" ref={ref}/>
}
export function ParameterPanel(props:Props){
  const {project:p,projectId,edit,openChannel,openMixer,link,back,layers}=props
  const {menu,menuAt}=usePopup()
  const start=props.start
  const [id,choose]=useState(start)
  const [edge,focus]=useState<string>()
  const [pins,pin]=useState(()=>new Set([start]))
  const [exposed,expose]=useState<Target[]>([])
  const [hidden,hide]=useState(new Set<string>())
  const [expanded,expand]=useState(new Set<string>())
  const [trace,setTrace]=useState(false)
  const [armed,arm]=useState<Socket>()
  const [drawing,draw]=useState<Draw>()
  const [hint,report]=useState('')
  const modules=useMemo(()=>moduleList(p),[p.channels,p.inserts])
  const scene=useMemo(()=>parameterGraph(p,modules,pins,exposed,expanded,hidden),[p,modules,pins,exposed,expanded,hidden])
  const {board,nodes,visible,camera,lo,hi,pan,zoom,fit,arrange,reveal,relocate,point}=useControlViewport(projectId+'.parameters',scene.nodes)
  const selected=nodes.get(id)??nodes.values().next().value
  const traced=useMemo(()=>trace?traceControl(scene.edges,selected?.id??''):undefined,[trace,selected?.id,scene])
  const cable=scene.edges.find(w=>w.id===edge)
  const surface=[...nodes.values()].filter(n=>n.slot!==undefined&&p.inserts[n.insert]?.effects[n.slot]?.type==='surface')
  const byId=useMemo(()=>{
    const sockets=new Map<string,Socket>()
    for(const n of nodes.values())for(const port of [...n.inputs,...n.outputs])sockets.set(port.id,port)
    return sockets
  },[nodes])

  useEffect(()=>{
    pin(prev=>new Set(prev).add(start))
    choose(start)
    focus(undefined)
    if(start!=='bus:0'&&scene.nodes.size>6)reveal(start)
  },[start])
  const editModule=(m:ControlNode)=>m.channel?openChannel(m.channel):openMixer(m.insert,m.slot)
  function select(value:string,find=false) {
    choose(value)
    focus(undefined)
    arm(undefined)
    report('')
    if(find){pin(prev=>new Set(prev).add(value));reveal(value)}
  }
  function disconnect(t:Target){
    edit(d=>{setController(d,t)})
    focus(undefined)
    report('Link removed')
  }
  function connect(origin:Origin,target:Target) {
    const current=p.controllers?.find(t=>matches(t,target))
    if(!current&&(p.controllers?.length??0)>=controllerLimit){
      report('Use up to '+controllerLimit+' internal links.')
      return
    }
    if(current&&(current.source!==origin.source||current.slot!==origin.slot||current.channel!==origin.channel||current.output!==origin.output)){
      link?.({target,from:origin})
      return
    }
    if(!current)edit(d=>{setController(d,target,origin)})
    choose(controlDestination(target))
    focus(controllerId(target))
    report('Linked')
  }
  function activate(target:Target) {
    expose(prev=>prev.some(t=>matches(t,target))?prev:[...prev,target])
    const dest=controlDestination(target)
    hide(prev=>{const keep=new Set(prev);keep.delete(dest);return keep})
    pin(prev=>new Set(prev).add(dest))
    choose(dest)
    expand(prev=>new Set(prev).add(dest))
    focus(undefined)
  }
  function inputs(n:ControlNode,origin?:Origin):MenuItem[] {
    return split(inputList(p,n).map(i=>({
      text:i.name,checked:n.inputs.some(existing=>existing.id===i.id),
      run:()=>{activate(i.target);if(origin)connect(origin,i.target)},
    })))
  }
  function outputs(n:ControlNode,target?:Target):MenuItem[]{
    return split(n.outputs.map(o=>({text:o.name,run:()=>{
      if(target)connect(o.origin,target)
      else {arm(o);if(n.outputs.indexOf(o)>=n.rows)expand(prev=>new Set(prev).add(n.id))}
    }})))
  }
  function toggle(n:ControlNode){
    expand(prev=>{const next=new Set(prev);if(!next.delete(n.id))next.add(n.id);return next})
  }
  function moduleMenu(e:MouseEvent,n:ControlNode){
    select(n.id)
    menu(e,[
      {text:'Open '+n.name,run:()=>editModule(n)},
      {text:'Activate input',children:inputs(n)},
      n.outputs.length?{text:'Link output',children:outputs(n)}:null,
      {text:'Trace connections',checked:trace,run:()=>setTrace(!trace)},
      {text:'Disconnect module',disabled:!scene.edges.some(w=>w.from===n.id||w.to===n.id),run:()=>{
        edit(d=>{
          const keep=d.controllers?.filter(t=>controlSource(t)!==n.id&&controlDestination(t)!==n.id)
          d.controllers=keep?.length?keep:undefined
        })
      }},
    ])
  }
  function addEffect(type:EffectType){
    let insert=selected?.insert??0
    let slot=emptySlot(p.inserts[insert]!)
    if(slot<0){
      insert=p.inserts.findIndex((r,i)=>!!i&&!r.effects.some(Boolean))
      if(insert===-1)insert=p.inserts.length
      slot=0
    }
    if(insert>500){report('No free slots.');return}
    edit(d=>{
      if(insert===d.inserts.length)d.inserts.push(makeInsert(insert))
      setEffect(d,insert,slot,type)
    })
    select(fxId(insert,slot),true)
  }
  function add(e:MouseEvent) {
    menu(e,[
      ...types.map(type=>({text:effects[type],run:()=>addEffect(type)})),
      null,
      ...(['keyctrl','envctrl'] as const).map(kind=>{
        const text=kind==='keyctrl'?'Keyboard Controller':'Envelope Controller'
        return {text,disabled:p.channels.length>=512,run:()=>{
          const id=crypto.randomUUID()
          edit(d=>{addChannel(d,kind,text).id=id})
          select(channelId(id),true)
        }}
      }),
    ])
  }
  function show(e:MouseEvent) {
    if(!surface.length)return addEffect('surface')
    if(surface.length===1)return editModule(surface[0]!)
    menu(e,surface.map(n=>({text:n.label,run:()=>editModule(n)})))
  }
  function pair(a:Socket,b:Socket) {
    const from=a.origin??b.origin,t=a.target??b.target
    if(!from||!t){report('Connect a red output to a parameter input.');return}
    connect(from,t)
    arm(undefined)
  }
  function click(port:Socket) {
    if(armed&&port.id!==armed.id)pair(armed,port)
    else {
      arm(armed?undefined:port)
      focus(port.target?port.id:undefined)
      choose(port.origin?controlSource(port.origin):controlDestination(port.target!))
    }
  }
  function patch(e:PointerEvent,port:Socket){
    if(e.button!==0)return
    e.stopPropagation()
    board.current!.focus({preventScroll:true})
    let pos:Point|undefined
    const drop=()=>document.elementFromPoint(pos!.x,pos!.y)?.closest<HTMLElement>('[data-pm-socket],[data-pm-node]')
    drag(e,(dx,dy,ev)=>{
      if(!pos&&Math.abs(dx)+Math.abs(dy)<4)return
      pos={x:ev.clientX,y:ev.clientY}
      const over=drop()?.dataset
      draw({start:port,at:point(pos.x,pos.y),over:over?.pmSocket??over?.pmNode})
    },()=>{
      draw(undefined)
      if(!pos){click(port);return}
      const el=drop()?.dataset
      const dest=el?.pmSocket?byId.get(el.pmSocket):undefined
      const mod=nodes.get(el?.pmNode??'')
      if(dest)pair(port,dest)
      else if(mod){
        const choices=port.origin?inputs(mod,port.origin):outputs(mod,port.target)
        if(choices.length)menuAt?.(pos,choices)
        else report('No compatible connectors on this module.')
      }
      arm(undefined)
    })
  }
  function menuPort(e:MouseEvent,port:Socket) {
    e.stopPropagation()
    const connected=!!port.target&&p.controllers?.some(t=>matches(t,port.target!))
    menu(e,[
      {text:connected?'Edit link…':'Link to controller…',run:()=>link?.({from:port.origin,target:port.target})},
      connected?{text:'Disconnect',run:()=>disconnect(port.target!)}:null,
      port.target&&!connected?{text:'Hide input',run:()=>{
        hide(prev=>new Set(prev).add(controlDestination(port.target!)))
        expose(rows=>rows.filter(t=>!matches(t,port.target!)))
        arm(undefined)
      }}:null,
    ])
  }
  function portColumn(n:ControlNode,list:Input[]|Output[],input:boolean) {
    const overflow=list.length>n.rows
    const count=overflow?n.rows-1:n.rows
    return <div className={input?'pm-input':'pm-output'}>
      {list.slice(0,count).map(port=>{
        const active=armed?.id===port.id
        const valid=!!(drawing?.start??armed)&&input===!!(drawing?.start??armed)?.origin
        const label=n.name+' · '+(input?'Input':'Output')+' · '+port.name
        return <button key={port.id} type="button" data-pm-socket={port.id} aria-label={label} title={label}
          aria-pressed={active} className={(valid?'compatible ':'')+(drawing?.over===port.id?'over':'')}
          onPointerDown={e=>patch(e,port)} onClick={e=>{if(!e.detail)click(port)}}
          onMouseEnter={()=>report(label)} onMouseLeave={()=>report('')} onContextMenu={e=>menuPort(e,port)}><span>{port.name}</span></button>
      })}
      {overflow&&<button className="pm-more" onClick={()=>toggle(n)}>+{list.length-count} more</button>}
    </div>
  }
  const side=(n:ControlNode,port:number,output:boolean)=>({x:n.x+(output?nodeWidth:0),y:parameterY(n,port)})
  const pending=()=>{
    if(!drawing)return
    const {start,at}=drawing
    const node=nodes.get(start.origin?controlSource(start.origin):controlDestination(start.target!))
    if(!node)return
    const list=start.origin?node.outputs:node.inputs
    const pos=side(node,list.findIndex(k=>k.id===start.id),!!start.origin)
    return <path className="pm-pending" d={start.origin?curve(pos,at):curve(at,pos)}/>
  }
  const openLink=(target?:Target)=>link?.({target})
  const description=(t:InternalLink)=>{
    const from=nodes.get(controlSource(t)),to=nodes.get(controlDestination(t))
    const out=from?.outputs.find(o=>o.origin.output===t.output)?.name
    const input=to?.inputs.find(v=>matches(v.target,t))?.name
    return from?.name+' · '+out+' → '+to?.name+' · '+input
  }
  const modulesMenu=useMemo(()=>[...modules.values()].map(m=>
    <option key={m.id} value={m.id}>{m.name} · {m.label}</option>),[modules])
  const linksMenu=useMemo(()=>scene.edges.map(w=>{
    const from=scene.nodes.get(w.from)!,to=scene.nodes.get(w.to)!
    return <option key={w.id} value={w.id}>{from.name} · {from.outputs[w.out]?.name} → {to.name} · {to.inputs[w.input]?.name}</option>
  }),[scene])
  const toolbar=<div className="route-toolbar">
    <Tool title="Mixer routing map" onClick={back}><Workflow size={14}/> Map</Tool>
    <Tool title="Instrument layers" onClick={layers}><Layers size={13}/> Layers</Tool>
    <span><Cable size={13}/> Parameters</span>
    <Tool title="Open control surface" onClick={show}><SlidersHorizontal size={13}/> Surface</Tool>
    <Tool title="Add a controller" onClick={add}><Plus size={13}/> Controller</Tool>
    <select aria-label="Show module" value="" onChange={e=>select(e.target.value,true)}>
      <option value="" disabled>Find module…</option>
      {modulesMenu}
    </select>
    <Tool title="Trace parameter signal" active={trace} onClick={()=>setTrace(!trace)}><Network size={13}/> Trace</Tool>
    <Tool title="Auto-arrange parameters" onClick={arrange}><Focus size={14}/></Tool>
    <Tool title="Fit parameter map" onClick={fit}><Maximize size={13}/></Tool>
    <Tool title="Zoom out" onClick={()=>zoom(1/1.2)}><Minus size={13}/></Tool>
    <button className="route-zoom" onClick={()=>zoom(1/camera.scale)}>{Math.round(camera.scale*100)}%</button>
    <Tool title="Zoom in" onClick={()=>zoom(1.2)}><Plus size={13}/></Tool>
  </div>
  return <div className="daw-patch dw-pm" onContextMenu={e=>e.preventDefault()}>
    {toolbar}
    <div className={'route-board'+(drawing?' wiring':'')} tabIndex={0} aria-label="Parameter routing map" ref={board}
      onContextMenu={e=>{if(e.target===e.currentTarget)add(e)}}
      onPointerDown={e=>{
        if(e.button===0||e.button===1){focus(undefined);arm(undefined);pan(e)}
      }}
      onKeyDown={e=>{
        if(e.key==='Escape'){arm(undefined);draw(undefined);focus(undefined)}
        else if(e.key==='Home')fit()
        else if(e.key==='+'||e.key==='=')zoom(1.25)
        else if(e.key==='-')zoom(.8)
        else if(cable&&(e.key==='Delete'||e.key==='Backspace'))disconnect(cable.link)
        else if(cable&&e.key==='Enter')openLink(cable.link)
        else return
        e.preventDefault()
        e.stopPropagation()
      }}>
      <svg className="pm-lines" width="100%" height="100%">
        <g transform={'translate('+camera.x+' '+camera.y+') scale('+camera.scale+')'}>
          {scene.edges.map(w=>{
            const from=nodes.get(w.from)!,to=nodes.get(w.to)!
            const a=side(from,w.out,true),b=side(to,w.input,false)
            if(Math.max(a.y,b.y)<lo.y||Math.min(a.y,b.y)>hi.y||
              Math.max(a.x,b.x)+70<lo.x||Math.min(a.x,b.x)-70>hi.x)return null
            const path=curve(a,b)
            const active=w.id===edge
            const faded=traced&&(!traced.has(w.from)||!traced.has(w.to))
            const related=w.from===id||w.to===id
            return <g key={w.id} data-pm-cable={w.id} className={active?'active':faded?'fade':related?'related':''}
              onPointerDown={e=>{
                e.stopPropagation()
                board.current?.focus({preventScroll:true})
                arm(undefined)
                choose(w.from)
                focus(w.id)
              }}
              onDoubleClick={()=>openLink(w.link)}
              onMouseEnter={()=>report(description(w.link))} onMouseLeave={()=>report('')}
              onContextMenu={e=>menu(e,[{text:'Edit link…',run:()=>openLink(w.link)},{text:'Disconnect',run:()=>disconnect(w.link)}])}>
              <path className="hit" d={path}/><path className="outline" d={path}/><path className="wire" d={path}/>
            </g>
          })}
          {pending()}
        </g>
      </svg>
      <div className="pm-modules" style={{transform:'translate('+camera.x+'px,'+camera.y+'px) scale('+camera.scale+')'}}>
        {visible.map(n=>{
          const large=Math.max(n.inputs.length,n.outputs.length)>6
          const current=n.id===selected?.id
          const faded=traced&&!traced.has(n.id)
          return <div key={n.id} data-pm-node={n.id}
            className={'pm-module'+(current?' current':'')+(n.on?'':' off')+(faded?' fade':'')+(drawing?.over===n.id?' over':'')}
            style={{left:n.x,top:n.y,width:nodeWidth,height:n.height}}
            onPointerDown={e=>{
              e.stopPropagation()
              if(e.button!==0||(e.target as Element).closest('button'))return
              board.current?.focus({preventScroll:true})
              select(n.id)
              relocate(e,n)
            }} onDoubleClick={e=>{if(!(e.target as Element).closest('button'))editModule(n)}} onContextMenu={e=>moduleMenu(e,n)}>
            <div className="pm-head" title={n.name+' · '+n.label+' · Double-click to open'}>
              <CircleDot size={11}/><div><b>{n.name}</b><small>{n.label}</small></div>
              {large&&<button title="Expand or collapse connectors" onClick={()=>toggle(n)}><ChevronDown size={12}/></button>}
              <button title={'Activate input for '+n.name} onClick={e=>menu(e,inputs(n))}><Plus size={13}/></button>
            </div>
            <div className="pm-ports">{portColumn(n,n.inputs,true)}{portColumn(n,n.outputs,false)}</div>
          </div>
        })}
      </div>
    </div>
    <div className="route-inspector">
      {cable?<><div className="pm-selected"><small>{cable.link.mapping??'Input'}</small><b title={description(cable.link)}>{description(cable.link)}</b></div>
        <Readout origin={cable.link} audio={props.audio} playing={props.playing}/>
        <Tool title="Edit parameter link" onClick={()=>openLink(cable.link)}><Settings2 size={13}/> Edit link</Tool>
        <Tool title="Disconnect parameter" onClick={()=>disconnect(cable.link)}><Trash2 size={13}/> Disconnect</Tool>
      </>:selected&&<>
        <button className="pm-selected" onClick={()=>editModule(selected)}><small>{selected.label}</small><b>{selected.name}</b></button>
        <Tool title="Activate parameter input" onClick={e=>menu(e,inputs(selected))}><Plus size={13}/> Input</Tool>
        {!!selected.outputs.length&&<Tool title="Choose controller output" onClick={e=>menu(e,outputs(selected))}><CircleDot size={13}/> Output</Tool>}
        <Tool title="Open parameter module" onClick={()=>editModule(selected)}><Settings2 size={13}/> Open</Tool>
        <Tool title="Link a parameter" onClick={()=>link?.({from:armed?.origin??selected.outputs[0]?.origin,target:armed?.target})}><Cable size={13}/> Link…</Tool>
      </>}
      <select aria-label="Find parameter link" value={cable?.id??''} onChange={e=>{
        const w=scene.edges.find(row=>row.id===e.target.value)
        if(w){select(w.to,true);focus(w.id)}
      }}>
        <option disabled value="">Find link…</option>
        {linksMenu}
      </select>
    </div>
    <div className="route-status"><span>{hint||(armed?'Choose a connector for '+armed.name:
      'Drag a red output to an input or module. Right-click a module to activate parameters.')}</span>
      {selected&&<small>{trackLabel(p,selected.insert)}</small>}
      <i/>{scene.edges.length} {scene.edges.length===1?'link':'links'}
    </div>
  </div>
}
