import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent as Pointer } from 'react'
import {
  AudioLines, AudioWaveform, Cable as CableIcon, Focus, Layers, ListFilter, Maximize, Minus, Music, Network, Plus,
  SlidersVertical, Speaker, Workflow, X,
} from 'lucide-react'
import { drag, Tool } from './controls'
import { type Channel } from './model'
import { kits, synths } from './project'
import {
  blockedBuses, busId, connect, curve, downstreamBuses, patchGraph, portPosition, routingIssue, size, traceModule, wireId,
  type Cable, type PatchNode, type Point, type Port, type RouteSource,
} from './routingGraph'
import {
  fit, gridPoint, loadCoordinates, localKey, miniMap, positioned, resolveRoute, viewportGraph, worldPosition, zoomAt,
  type Camera, type Socket, type Viewport,
} from './routingLayout'
import { Inspector, trackLabel, usePatchTools, type PatchBayProps } from './routingWidgets'
import { ParameterPanel } from './ParameterPanel'
import { LayerPanel } from './routingLayerPanel'
import { sourceFor } from './routingStacks'
import './routing.css'

type WireDrag={start:Socket; point:Point; hover?:Socket; issue?:string}
type Moving={id:string;at:Point}
const pointer=(el:HTMLElement,e:{clientX:number;clientY:number})=>{
  const rect=el.getBoundingClientRect()
  return {x:e.clientX-rect.left,y:e.clientY-rect.top}
}
const bodyPort=(start:Socket,shift:boolean):Port=>start.port==='input'?(shift?'send':'main'):'input'
const frameCenter=(box:Viewport)=>({x:box.width/2,y:box.height/2})
const generators=new Map([...kits,...synths])
const sourceName=(c:Channel)=>c.drum?'Drum pads':c.font?'SoundFont':c.native?.name??generators.get(c.voice)??'Sampler'

export function PatchBay(props:PatchBayProps) {
  return <MapView key={props.projectId} {...props}/>
}

function MapView(props:PatchBayProps) {
  const {project:p,edit,projectId,playing,audio}=props
  const board=useRef<HTMLDivElement>(null)
  const [box,setBox]=useState<Viewport>({width:800,height:400})
  const [positions,setPositions]=useState(()=>loadCoordinates(projectId))
  const [moving,setMoving]=useState<Moving>()
  const [wiring,setWiring]=useState<WireDrag>()
  const [warning,report]=useState('')
  const [all,showAll]=useState(false)
  const [trace,setTrace]=useState(false)
  const [pinned,setPinned]=useState(new Set<number>())
  const [manual,setCamera]=useState<Camera>()
  const [selected,select]=useState(busId(0))
  const [focus,setFocus]=useState<string>()
  const [layerId,showLayer]=useState<string>()
  const [controlId,showControl]=useState<string>()
  useLayoutEffect(()=>{
    if(props.layerFocus){showControl(undefined);layer(props.layerFocus.id)}
  },[props.layerFocus])
  useLayoutEffect(()=>{
    if(props.parameterFocus)showControl(props.parameterFocus.id)
  },[props.parameterFocus])
  const layer=(id?:string)=>{
    const source=sourceFor(p,id??props.channelId)
    if(!source)return
    showLayer(source)
    props.selectChannel?.(source)
  }
  const scene=useMemo(()=>patchGraph(p,all,pinned),[p.channels,p.inserts,all,pinned])
  const layout=useMemo(()=>positioned(scene,positions,moving),[scene,positions,moving])
  const initial=useMemo(()=>fit(scene.nodes,box,true),[scene,box])
  const camera=manual??initial
  const visible=useMemo(()=>viewportGraph(layout,camera,box,moving?.id),[layout,camera,box,moving?.id])
  const channels=useMemo(()=>new Map(p.channels.map(c=>[c.id,c])),[p.channels])
  const activeWire=scene.wires.find(w=>w.id===selected)
  const active=scene.nodes.get(activeWire?.from??selected)??scene.nodes.get(busId(0))!
  const traced=useMemo(()=>trace?traceModule(scene,active.id):undefined,[scene,trace,active.id])
  const center=frameCenter(box)
  const mini=useMemo(()=>miniMap(layout.nodes,camera,box),[layout.nodes,camera,box])
  const armed=wiring?.start
  const from=armed&&scene.nodes.get(armed.id)
  const blocked=useMemo(()=>{
    if (!from || from.kind==='channel')return new Set<number>()
    if (armed?.port==='input')return downstreamBuses(p.inserts,from.bus)
    const blocked=blockedBuses(p.inserts,from.bus)
    if(armed?.port==='send') {
      const output=p.inserts[from.bus]!
      if(!output.noOutput)blocked.add(output.route??0)
      for(const send of output.sends??[])blocked.add(send.insert)
    }
    return blocked
  },[from,armed?.port,p.inserts])
  function pin(index:number) {setPinned(prev=>new Set([...prev,index]))}
  function reveal(id:string) {select(id);setFocus(id);setWiring(undefined)}
  function route(source:RouteSource,target:number) {
    const issue=routingIssue(p,source,target)
    if(issue){report(issue);return}
    report('')
    edit(d=>connect(d,source,target))
    select(wireId(source,target))
    pin(target)
  }
  const tools=usePatchTools(props,{pin,reveal,select,route,layer})

  useLayoutEffect(()=>{
    const el=board.current!
    const update=()=>{if(el.clientWidth&&el.clientHeight)setBox({width:el.clientWidth,height:el.clientHeight})}
    const observer=new ResizeObserver(update)
    observer.observe(el)
    update()
    return ()=>observer.disconnect()
  },[])
  useEffect(()=>{
    try {
      if (positions.size)localStorage.setItem(localKey(projectId),JSON.stringify([...positions]))
      else localStorage.removeItem(localKey(projectId))
    } catch { /* The graph still works in a storage-restricted window. */ }
  },[positions,projectId])
  useLayoutEffect(()=>{
    if(!focus)return
    const node=layout.nodes.get(focus)
    if(!node)return
    const scale=Math.max(.9,Math.min(1.5,camera.scale))
    setCamera({x:center.x-(node.x+size.w/2)*scale,y:center.y-(node.y+size.h/2)*scale,scale})
    setFocus(undefined)
  },[focus,layout,camera.scale,center.x,center.y])
  useEffect(()=>{
    const el=board.current!
    function wheel(e:WheelEvent) {
      e.preventDefault()
      const at=pointer(el,e)
      if (e.shiftKey || (e.deltaX&&!e.ctrlKey&&!e.metaKey)) {
        setCamera(c=>({...c??initial,x:(c??initial).x-(e.deltaX||e.deltaY),y:(c??initial).y-(e.shiftKey?0:e.deltaY)}))
      } else {
        const factor=Math.exp(Math.max(-.5,Math.min(.5,-e.deltaY*(e.ctrlKey ? .012 : .002))))
        setCamera(c=>zoomAt(c??initial,at,factor))
      }
    }
    el.addEventListener('wheel',wheel,{passive:false})
    return ()=>el.removeEventListener('wheel',wheel)
  },[initial])
  useEffect(()=>{
    const el=board.current!
    const meters=Array.from(el.querySelectorAll<HTMLDivElement>('[data-patch-level]'))
    let frame=0,idle=0
    const peak=new Map<number,number>()
    let last=0
    function refresh(time:number) {
      const live=playing||audio.monitoring?.()
      if(!live || (el.offsetWidth && time-last>30)) {
        last=time
        for(const meter of meters) {
          const i=Number(meter.dataset.patchLevel)
          const value=live?Math.max((peak.get(i)??0)*.8,audio.level(i)):0
          peak.set(i,value)
          meter.style.transform='scaleX('+Math.max(0,Math.min(1,1+Math.log10(Math.max(value,.00001))*.45))+')'
        }
      }
      if(live)frame=requestAnimationFrame(refresh)
      else if(audio.monitoring)idle=window.setTimeout(()=>refresh(performance.now()),150)
    }
    refresh(0)
    return ()=>{cancelAnimationFrame(frame);window.clearTimeout(idle)}
  },[audio,playing,visible])
  useEffect(()=>{
    if(!warning)return
    const timeout=window.setTimeout(()=>report(''),4200)
    return ()=>window.clearTimeout(timeout)
  },[warning])
  useEffect(()=>{
    if(armed&&!from)setWiring(undefined)
  },[armed,from])
  function complete(a:Socket,b:Socket) {
    setWiring(undefined)
    const result=resolveRoute(scene,a,b)
    if(!result)return report('Connect a main or send output to a mixer input.')
    route(result.source,result.target)
  }
  function updateCable(start:Socket,e:{clientX:number;clientY:number;shiftKey:boolean}):WireDrag {
    const point=worldPosition(camera,pointer(board.current!,e))
    const hit=document.elementFromPoint(e.clientX,e.clientY)
    const node=hit?.closest<HTMLElement>('[data-patch-node]')
    const id=node?.dataset.patchNode
    if (!node || !id || !board.current!.contains(node))return {start,point}
    const port=hit?.closest<HTMLElement>('[data-port]')?.dataset.port as Port|undefined
    const hover={id,port:port??bodyPort(start,e.shiftKey)}
    const result=resolveRoute(scene,start,hover)
    const issue=result?routingIssue(p,result.source,result.target):'Choose a mixer input and an output.'
    return {start,point,hover,issue}
  }
  function arm(socket:Socket) {
    if(armed) {
      if(socket.id===armed.id && socket.port===armed.port)setWiring(undefined)
      else complete(armed,socket)
      return
    }
    select(socket.id)
    report('')
    setWiring({start:socket,point:portPosition(layout.nodes.get(socket.id)!,socket.port)})
  }
  function patch(e:Pointer<HTMLButtonElement>,socket:Socket) {
    e.stopPropagation()
    if(e.button!==0)return
    e.preventDefault()
    board.current!.focus({preventScroll:true})
    arm(socket)
    if(armed)return
    let pending:WireDrag|undefined
    drag(e,(dx,dy,ev)=>{
      if(!pending && Math.abs(dx)+Math.abs(dy)<4)return
      pending=updateCable(socket,ev)
      setWiring(pending)
    },()=>{
      if(!pending)return
      if(pending.hover)complete(socket,pending.hover)
      else setWiring(undefined)
    })
  }
  function move(e:Pointer<HTMLDivElement>,n:PatchNode) {
    if(e.button!==0 || (e.target as HTMLElement).closest('button'))return
    e.preventDefault()
    e.stopPropagation()
    if(armed)return complete(armed,{id:n.id,port:bodyPort(armed,e.shiftKey)})
    board.current!.focus({preventScroll:true})
    report('')
    select(n.id)
    let next:Point|undefined
    drag(e,(dx,dy,ev)=>{
      if(!next && Math.abs(dx)+Math.abs(dy)<3)return
      next=gridPoint({x:n.x+dx/camera.scale,y:n.y+dy/camera.scale},!ev.altKey)
      setMoving({id:n.id,at:next})
    },()=>{
      if(next) {
        const at=next
        setPositions(prev=>new Map(prev).set(n.id,at))
      }
      setMoving(undefined)
    })
  }
  function pan(e:Pointer<HTMLDivElement>) {
    if(e.button!==0 && e.button!==1)return
    if(e.button===0 && (e.target as Element).closest('[data-patch-node],.route-cable'))return
    e.preventDefault()
    board.current!.focus({preventScroll:true})
    setWiring(undefined)
    report('')
    drag(e,(dx,dy)=>setCamera({...camera,x:camera.x+dx,y:camera.y+dy}))
  }
  function arrange() {
    setPositions(new Map())
    setCamera(undefined)
    setWiring(undefined)
    report('')
  }
  const fitAll=()=>setCamera(fit(layout.nodes,box))
  const zoom=(factor:number)=>setCamera(zoomAt(camera,center,factor))
  function panMap(e:Pointer<SVGSVGElement>) {
    e.stopPropagation()
    if (!mini || e.button!==0)return
    const rect=e.currentTarget.getBoundingClientRect()
    const navigate=(x:number,y:number)=>{
      const worldX=((x-rect.left)*136/rect.width-mini.x)/mini.scale
      const worldY=((y-rect.top)*80/rect.height-mini.y)/mini.scale
      setCamera({...camera,x:center.x-worldX*camera.scale,y:center.y-worldY*camera.scale})
    }
    navigate(e.clientX,e.clientY)
    drag(e,(_dx,_dy,ev)=>navigate(ev.clientX,ev.clientY))
  }
  function port(n:PatchNode,side:Port,fixed=false) {
    const label=side==='input'?'input':side==='send'?'send':'main output'
    const selected=armed?.id===n.id && armed.port===side
    const pos=portPosition(n,side)
    const style={left:pos.x-n.x,top:pos.y-n.y}
    if(fixed)return <i className="route-port fixed" style={style} title="Fixed serial connection"/>
    const candidate=armed && (armed.port==='input')!==(side==='input')
    const t=p.inserts[n.bus]!
    const duplicate=side==='send'&&from&&(!t.noOutput&&(t.route??0)===from.bus||t.sends?.some(s=>s.insert===from.bus))
    const compatible=candidate && (n.kind==='channel'||(!blocked.has(n.bus)&&!duplicate))
    const prefix=n.kind==='channel'?'Channel ':n.kind==='fx'?'FX slot '+(n.slot!+1)+' ':'Insert '+n.bus+' '
    return <button type="button" className={'route-port '+side+(compatible?' compatible':'')}
      data-port={side} aria-pressed={selected} style={style} aria-label={prefix+n.label+' '+label}
      title={n.kind==='fx'?'Input to '+t.name+' · Enters first effect':n.label+' · '+label+' · Drag to connect'}
      onPointerDown={e=>patch(e,{id:n.id,port:side})} onClick={e=>{if(!e.detail)arm({id:n.id,port:side})}}
      onDoubleClick={e=>e.stopPropagation()}/>
  }
  function module(n:PatchNode) {
    const channel=n.source?channels.get(n.source):undefined
    const track=p.inserts[n.bus]!
    const activeNode=n.id===active.id
    const solo=channel?.solo??(n.kind==='insert'&&track.solo)
    const shadow=traced && !traced.has(n.id)
    const hover=wiring?.hover?.id===n.id && (wiring.issue?' invalid':' valid')
    const kind=channel?sourceName(channel):n.kind==='fx'?'FX '+(n.slot!+1)+' · '+track.name:
      n.kind==='output'?'Stereo':n.bus?'Insert '+n.bus:'Master'
    const Icon=channel?Music:n.kind==='output'?Speaker:n.kind==='fx'?AudioWaveform:n.bus?SlidersVertical:AudioLines
    const movable=n.kind==='channel' || (n.kind==='insert' && !!n.bus)
    return <div data-patch-node={n.id} data-daw-channel={n.source} key={n.id}
      className={'route-node '+n.kind+(n.kind==='insert'&&!n.bus?' master':'')+(activeNode?' selected':'')+
        (n.dim?' quiet':'')+(shadow?' shadow':'')+(moving?.id===n.id?' dragging':'')+(hover||'')}
      style={{left:n.x,top:n.y,'--route-tone':channel?.color} as CSSProperties}
      onPointerDown={e=>move(e,n)} onDoubleClick={()=>tools.open(n)} onContextMenu={e=>tools.moduleMenu(e,n)}
      title={n.label+' · Double-click to edit · Drag to move'}>
      <div className="route-title">
        <Icon size={13}/>
        <span>{kind}</span>
        {n.kind!=='output' && <button type="button" aria-label={(n.kind==='fx'?'Bypass ':'Mute ')+n.label}
          title={n.kind==='fx'?'Toggle effect':'Mute · Right-click to solo'}
          aria-pressed={!n.active} className={'route-power'+(solo?' solo':'')}
          onClick={()=>tools.toggle(n)} onDoubleClick={e=>e.stopPropagation()} onContextMenu={e=>{
            if(n.kind==='fx'||!n.source&&!n.bus)return
            e.preventDefault()
            e.stopPropagation()
            tools.solo(n)
          }}/>}
      </div>
      <b>{n.label}</b>
      {(n.kind==='insert'||n.kind==='output') && <div className="route-meter"><div data-patch-level={n.bus}/></div>}
      {!channel&&port(n,'input',n.kind==='output')}
      {n.kind!=='output'&&port(n,'main',!movable)}
      {n.kind==='insert'&&n.bus>0&&port(n,'send')}
    </div>
  }
  function cable(w:Cable,a:Point,b:Point) {
    const path=curve(a,b)
    const selected=w.id===activeWire?.id
    const send=w.output==='send'
    const related=!activeWire&&(active.id===w.from||active.id===w.to)
    return <g key={w.id} data-wire={w.id}
      className={'route-cable'+(send?' send':'')+(w.serial?' serial':'')+(w.dim?' quiet':'')+
        (traced&&!traced.has(w.id)?' shadow':'')+(selected?' selected':related?' related':'')}
      onPointerDown={e=>{
        if(e.button!==0)return
        select(w.id)
        setWiring(undefined)
        board.current!.focus({preventScroll:true})
      }}
      onContextMenu={e=>tools.wireMenu(e,w)}>
      <path className="hit" d={path}/>
      <path className="border" d={path}/>
      <path className="line" d={path}/>
      {send && camera.scale>.48 && <g transform={'translate('+((a.x+b.x)/2)+' '+((a.y+b.y)/2)+')'}>
        <rect x="-16" y="-8" width="32" height="16" rx="4"/>
        <text textAnchor="middle" y="3.5">{Math.round(w.level*100)}%</text>
      </g>}
      <title>{scene.nodes.get(w.from)!.label+' → '+scene.nodes.get(w.to)!.label+(send?' · Post-fader send':w.serial?' · Serial':'')}</title>
    </g>
  }
  function previewCable() {
    if(!wiring)return
    const source=layout.nodes.get(wiring.start.id)
    if(!source)return
    const target=wiring.hover&&layout.nodes.get(wiring.hover.id)
    const a=portPosition(source,wiring.start.port)
    const b=target&&wiring.hover&&!wiring.issue?portPosition(target,wiring.hover.port):wiring.point
    return <path className={'route-pending'+(wiring.issue?' invalid':'')} d={wiring.start.port==='input'?curve(b,a):curve(a,b)}/>
  }

  return <>
  {controlId&&<ParameterPanel {...props} start={controlId} back={()=>{showControl(undefined);showLayer(undefined)}}
    layers={()=>{showControl(undefined);layer(layerId??props.channelId)}}/>}
  {!controlId&&layerId&&<LayerPanel {...props} parameters={()=>showControl('ch:'+layerId)} current={layerId} choose={showLayer} back={()=>{
    showLayer(undefined)
    reveal('ch:'+layerId)
  }}/>}
  <div className="daw-patch" style={layerId||controlId?{display:'none'}:undefined} onContextMenu={e=>e.preventDefault()} onKeyDown={e=>{
    if(e.defaultPrevented || e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement)return
    if(e.key==='Escape') {setWiring(undefined);report('')}
    else if(e.key==='Home')fitAll()
    else if(e.key==='+'||e.key==='=')zoom(1.22)
    else if(e.key==='-')zoom(1/1.22)
    else if(e.key==='Delete'||e.key==='Backspace') {
      if(activeWire?.serial)report('Fixed serial path. Reorder effects using the slot arrows.')
      else if(activeWire?.output==='main' && !activeWire.target)report('A main output is required. Mute the module to silence it.')
      else if(activeWire)tools.resetWire(activeWire)
      else if(active.kind==='fx')tools.removeFx(active)
      else return
    } else return
    e.preventDefault()
    e.stopPropagation()
  }}>
    <div className="route-toolbar">
      <span><Workflow size={14}/> Map</span>
      <Tool title="Instrument layers" onClick={()=>layer(active.source)}><Layers size={13}/> Layers</Tool>
      <Tool title="Parameter connections" onClick={()=>showControl(active.kind==='output'?busId(0):active.id)}><CableIcon size={13}/> Parameters</Tool>
      <Tool title="Add source" onClick={tools.addSource} disabled={p.channels.length>=512}><Plus size={12}/> Source</Tool>
      <Tool title="Add mixer insert" onClick={tools.addInsert} disabled={p.inserts.length>=501}><Plus size={12}/> Insert</Tool>
      <Tool title="Show unused inserts" active={all} onClick={()=>showAll(!all)}><ListFilter size={14}/> All</Tool>
      <Tool title="Trace selected signal path" active={trace} onClick={()=>setTrace(!trace)}><Network size={14}/> Trace</Tool>
      <select aria-label="Find module" value="" onChange={e=>{
        const id=e.target.value
        if(id.startsWith('bus:'))pin(Number(id.slice(4)))
        reveal(id)
      }}>
        <option value="" disabled>Find module…</option>
        <optgroup label="Sources">{p.channels.map(c=><option key={c.id} value={'ch:'+c.id}>{c.name}</option>)}</optgroup>
        <optgroup label="Mixer">{p.inserts.map((_,i)=><option key={i} value={busId(i)}>{trackLabel(p,i)}</option>)}</optgroup>
      </select>
      <Tool title="Auto-arrange modules" onClick={arrange}><Focus size={14}/> Arrange</Tool>
      <Tool title="Fit all modules (Home)" onClick={fitAll}><Maximize size={14}/></Tool>
      <Tool title="Zoom out" onClick={()=>zoom(1/1.2)}><Minus size={14}/></Tool>
      <button className="route-zoom" title="Reset zoom" onClick={()=>zoom(1/camera.scale)}>{Math.round(camera.scale*100)}%</button>
      <Tool title="Zoom in" onClick={()=>zoom(1.2)}><Plus size={14}/></Tool>
    </div>
    <div className={'route-board'+(armed?' wiring':'')} tabIndex={0} ref={board} aria-label="Mixer routing map"
      onPointerDown={pan} onPointerMove={e=>{
        if(armed&&!e.buttons)setWiring(updateCable(armed,e))
      }}>
      <div className="route-world" style={{transform:'translate('+camera.x+'px,'+camera.y+'px) scale('+camera.scale+')',
        '--node-width':size.w+'px','--node-height':size.h+'px'} as CSSProperties}>
        <svg className="route-wires" width="1" height="1">
          {visible.wires.map(({wire,a,b})=>cable(wire,a,b))}
          {previewCable()}
        </svg>
        {visible.nodes.map(module)}
      </div>
      {mini && !armed && <svg className="route-mini" viewBox="0 0 136 80" aria-label="Routing overview"
        onPointerDown={panMap}>
        <title>Click or drag to navigate</title>
        <path d={mini.path}/>
        <rect {...mini.view}/>
        <circle cx={mini.point(layout.nodes.get(active.id)!).x+mini.scale*size.w*.5}
          cy={mini.point(layout.nodes.get(active.id)!).y+mini.scale*size.h*.5} r="2"/>
      </svg>}
    </div>
    <div className="route-status">
      <CableIcon size={13}/>
      <span className={warning||wiring?.issue?'error':''} role="status">
        {warning || wiring?.issue || (armed?'Choose a compatible socket · Esc cancels':
          activeWire?.serial?'Fixed serial path · Use slot arrows to change the effect order':
            'Drag sockets to connect · Drag background to pan · Scroll to zoom')}
      </span>
      {armed&&<Tool title="Cancel cable" onClick={()=>setWiring(undefined)}><X size={12}/></Tool>}
      <i/>Main <i className="send"/>Send
    </div>
    <Inspector node={active} wire={activeWire} tools={tools} props={props}/>
  </div>
  </>
}
