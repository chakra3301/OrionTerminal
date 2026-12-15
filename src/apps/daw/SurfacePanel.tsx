import { useLayoutEffect, useRef, useState, type CSSProperties, type MouseEvent, type PointerEvent } from 'react'
import { Copy, Grid2X2, Hand, Link2, Plus, Settings2, Trash2, Wrench } from 'lucide-react'
import { fxTarget } from './automation'
import { drag, Tool, usePopup, type MenuItem } from './controls'
import { settings } from './fx'
import type { MixerControls } from './MixerLevel'
import { clamp, uid, type Automation, type Effect } from './model'
import { copySurface, insertWidget, removeWidget, starterSurface, surfaceKey, surfaceLabel, surfaceLabels, surfacePalette,
  widgetTypes, type Surface, type Widget, type WidgetType } from './surface'
import { SurfaceWidget } from './SurfaceWidget'
import { SurfaceProperties } from './SurfaceProperties'
import './surface.css'

type Props={
  fx:Effect;patch:(values:Partial<Effect>,group?:string)=>void;controls?:MixerControls;lanes?:Automation[];insert?:number;slot?:number
}
const styleOf=(w:Widget)=>({
  left:w.x,top:w.y,width:w.w,height:w.h,'--sf-fill':w.color,'--sf-text':w.text,'--sf-rail':w.rail,
  fontSize:w.font+'px',
} as CSSProperties)
const stepOf=(s:Surface)=>s.grid||1
const snap=(n:number,s:Surface)=>Math.round(n/stepOf(s))*stepOf(s)
const dims=(n:number)=>clamp(Math.round(n),120,16384)
function position(s:Surface,w:Widget,x:number,y:number) {
  w.x=clamp(x,0,Math.max(0,s.width-w.w))
  w.y=clamp(y,0,Math.max(0,s.height-w.h))
}
function makeSpace(s:Surface,w:Widget,x?:number,y?:number) {
  if(x!==undefined&&y!==undefined){position(s,w,snap(x,s),snap(y,s));return}
  const step=Math.max(stepOf(s),12)
  let count=0
  search:for(let top=step;top+w.h<=s.height;top+=step)for(let left=step;left+w.w<=s.width;left+=step){
    if(!s.items.some(c=>c!==w&&c.kind!=='panel'&&c.x<left+w.w&&left<c.x+c.w&&c.y<top+w.h&&top<c.y+c.h)){
      position(s,w,left,top)
      return
    }
    if(++count>16384)break search
  }
  const top=s.height+step
  s.height=dims(top+w.h+step)
  position(s,w,step,top)
}

export function SurfacePanel({fx,controls,patch,lanes,insert=0,slot=0}:Props) {
  const s=fx.surface??starterSurface
  const {menu,message,rename}=usePopup()
  const [editing,edit]=useState(false)
  const [selected,select]=useState(-1)
  const [props,open]=useState(false)
  const [tools,show]=useState(true)
  const [multi,touch]=useState(true)
  const [zoom,scale]=useState(0)
  const [frame,resize]=useState({width:0,height:0})
  const container=useRef<HTMLDivElement>(null)
  const canvas=useRef<HTMLDivElement>(null)
  const w=s.items[selected]
  useLayoutEffect(()=>{
    const area=container.current!
    const change=()=>resize({width:area.clientWidth,height:area.clientHeight})
    change()
    const obs=new ResizeObserver(change)
    obs.observe(area)
    return ()=>obs.disconnect()
  },[])
  const ratio=zoom||Math.max(.03,Math.min(4,(frame.width-4)/s.width,(frame.height-4)/s.height))
  const commit=(v:Surface,group?:string,params=fx.params)=>patch({surface:v,params},group)
  const change=(i:number,values:Partial<Widget>,group?:string)=>{
    const next=copySurface(s)
    const item=next.items[i]!
    Object.assign(item,values)
    if(values.w||values.h){
      next.width=dims(Math.max(next.width,item.x+item.w))
      next.height=dims(Math.max(next.height,item.y+item.h))
    }
    commit(next,group)
  }
  function add(kind:WidgetType,x?:number,y?:number,copy?:Widget){
    const next=copySurface(s)
    try{
      const item=insertWidget(next,kind,0,0)
      if(copy)Object.assign(item,{...copy,name:(copy.name+' copy').slice(0,128),ports:item.ports})
      next.width=dims(Math.max(next.width,item.w+8))
      makeSpace(next,item,x,y)
      const params={...fx.params}
      item.ports.forEach((id,j)=>params[surfaceKey(id)]=copy?settings(fx)(surfaceKey(copy.ports[j]!)):item.initial)
      edit(true)
      select(next.items.indexOf(item))
      commit(next,uid(),params)
      requestAnimationFrame(()=>canvas.current?.focus({preventScroll:true}))
    }catch(e){message('Control Surface',e instanceof Error?e.message:'Could not add control.')}
  }
  function remove(i:number){
    const next=copySurface(s)
    const params={...fx.params}
    for(const port of removeWidget(next,i))delete params[surfaceKey(port)]
    commit(next,uid(),params)
    select(-1)
    open(false)
  }
  function reorder(i:number,front:boolean){
    const next=copySurface(s)
    const item=next.items.splice(i,1)[0]!
    if(front)next.items.push(item)
    else next.items.unshift(item)
    select(front?next.items.length-1:0)
    commit(next)
  }
  function arrange(e:PointerEvent<HTMLDivElement>,i:number){
    if(e.button!==0||!editing)return
    e.preventDefault();e.stopPropagation()
    select(i)
    canvas.current?.focus({preventScroll:true})
    const item=s.items[i]!
    const corner=(e.target as HTMLElement).closest('.dw-sf-handle')
    const id=uid()
    drag(e,(dx,dy,p)=>{
      const quantize=(n:number)=>p.altKey?Math.round(n):snap(n,s)
      const next=copySurface(s),target=next.items[i]!
      if(corner){
        target.w=clamp(quantize(item.w+dx/ratio),12,Math.max(12,s.width-item.x))
        target.h=clamp(quantize(item.h+dy/ratio),12,Math.max(12,s.height-item.y))
      }else position(next,target,quantize(item.x+dx/ratio),quantize(item.y+dy/ratio))
      commit(next,id)
    })
  }
  function links(item:Widget):MenuItem[]{
    return item.ports.map(port=>{
      const output=surfaceKey(port)
      const count=controls?.project?.controllers?.filter(t=>!t.channel&&t.source===insert&&t.slot===slot&&t.output===output).length
      return {text:'Link '+surfaceLabel(fx,output)+' to parameter…',hint:count?String(count):undefined,disabled:!controls?.internal,
        run:()=>controls?.internal?.({from:{source:insert,slot,output}})}
    })
  }
  function context(e:MouseEvent,i:number,axis=0){
    e.stopPropagation()
    const item=s.items[i]!
    const port=item.ports[axis]
    select(i)
    if(!editing&&controls&&port!==undefined){
      const other=item.ports[1-axis]
      controls.menu(e,{insert,target:fxTarget(slot,'surface',surfaceKey(port))},[
        ...links(item),...(other===undefined?[]:[{text:'Automate '+(axis?'X':'Y')+' axis',run:()=>{
          const key=surfaceKey(other)
          const target={insert,target:fxTarget(slot,'surface',key)}
          controls.menu(e,target)
        }}]),null,
      ])
      return
    }
    const label=item.kind==='label'||item.kind==='button'||item.kind==='check'
    const props=()=>{edit(true);open(true)}
    const resize=(n:number)=>change(i,{w:clamp(Math.round(item.w*n),12,8192),h:clamp(Math.round(item.h*n),12,8192)})
    menu(e,[
      {text:'Properties…',hint:'Enter',run:props},
      {text:'Rename…',hint:'F2',run:()=>rename({title:'Control name',value:item.name,color:item.color,
        save:(name,color)=>change(i,{name,color,...label?{caption:name}:{}})})},
      {text:'Color',children:[...surfacePalette.map((color,j)=>({text:['Amber','Mint','Ice','Lilac','Lime','Coral','Iris','Sand'][j]!,
        checked:color===item.color,color,run:()=>change(i,{color})})),null,{text:'Custom colors…',run:props}]},
      {text:'Size',children:[.5,.75,1.25,1.5,2].map(n=>({text:(n*100)+'%',run:()=>resize(n)}))},
      {text:'Bring to front',disabled:i===s.items.length-1,run:()=>reorder(i,true)},
      {text:'Send to back',disabled:i===0,run:()=>reorder(i,false)},null,
      ...(port===undefined?[]:[{text:'Set default value',run:()=>change(i,{initial:settings(fx)(surfaceKey(port))})},...links(item),null]),
      {text:'Duplicate',hint:'⌘D',run:()=>add(item.kind,undefined,undefined,item)},
      {text:'Delete',hint:'Del',run:()=>remove(i)},
    ])
  }
  const additions=(x?:number,y?:number)=>widgetTypes.map(kind=>({text:surfaceLabels[kind],run:()=>add(kind,x,y)}))
  const grids=[0,1,2,4,8,12,16,24,32].map(grid=>({text:grid?grid+' px':'Off',checked:grid===s.grid,run:()=>commit({...s,grid})}))
  function options(e:MouseEvent){
    e.stopPropagation()
    const r=canvas.current!.getBoundingClientRect()
    const x=(e.clientX-r.left)/ratio,y=(e.clientY-r.top)/ratio
    menu(e,[
      {text:'Edit mode',checked:editing,run:()=>edit(!editing)},
      {text:'Add control',children:additions(x,y)},
      {text:'Grid',children:grids},
      {text:'Show buttons',checked:tools,run:()=>show(!tools)},
      {text:'Multitouch',checked:multi,run:()=>touch(!multi)},
      {text:'Fit to window',checked:!zoom,run:()=>scale(0)},
    ])
  }
  return <div className="dw-surface">
    {tools&&<div className="dw-sf-tools">
      <Tool active={editing} title="Edit surface" onClick={()=>{edit(!editing);open(false)}}><Wrench size={14}/></Tool>
      <Tool title="Add control" onClick={e=>menu(e,additions())}><Plus size={16}/></Tool>
      {editing?<><Tool title="Grid snapping" active={!!s.grid} onClick={e=>menu(e,grids)}><Grid2X2 size={13}/></Tool>
        <Tool title="Control properties" disabled={!w} onClick={()=>open(true)}><Settings2 size={13}/></Tool>
        <Tool title="Duplicate control" disabled={!w} onClick={()=>w&&add(w.kind,undefined,undefined,w)}><Copy size={13}/></Tool>
        <Tool title="Delete control" disabled={!w} onClick={()=>remove(selected)}><Trash2 size={13}/></Tool>
      </>:<Tool title="Link surface control" disabled={!controls?.internal} onClick={e=>{
        const all=s.items.flatMap(links)
        if(all.length)menu(e,all)
      }}><Link2 size={13}/></Tool>}
      <output>{editing?w?w.name+' · '+Math.round(w.w)+' × '+Math.round(w.h):'Edit mode':s.width+' × '+s.height}</output>
      <select aria-label="Surface zoom" value={zoom} onChange={e=>scale(+e.target.value)}>
        {[0,.5,.75,1,1.25,1.5,2].map(v=><option value={v} key={v}>{v?(100*v)+'%':'Fit'}</option>)}
      </select>
      <Tool title="Multitouch" active={multi} onClick={()=>touch(!multi)}><Hand size={13}/></Tool>
    </div>}
    <div className="dw-sf-view" ref={container} onContextMenu={options} onPointerDown={()=>select(-1)}>
      <div className="dw-sf-size" style={{width:s.width*ratio,height:s.height*ratio}}>
        <div className="dw-sf-canvas" ref={canvas} tabIndex={0} aria-label="Surface layout"
          data-editing={editing} style={{width:s.width,height:s.height,transform:'scale('+ratio+')',
            '--sf-grid':s.grid?s.grid+'px':'0px'} as CSSProperties}
          onKeyDown={e=>{
            if(!editing||!w)return
            const delta=e.altKey?1:stepOf(s)
            if(e.key==='Backspace'||e.key==='Delete')remove(selected)
            else if(e.key==='Enter'||e.key==='F2')open(true)
            else if(e.key.toLowerCase()==='d'&&(e.metaKey||e.ctrlKey))add(w.kind,undefined,undefined,w)
            else if(e.key.startsWith('Arrow')){
              const next=copySurface(s)
              const dx=e.key==='ArrowRight'?delta:e.key==='ArrowLeft'?-delta:0
              const dy=e.key==='ArrowDown'?delta:e.key==='ArrowUp'?-delta:0
              position(next,next.items[selected]!,w.x+dx,w.y+dy)
              commit(next,'surface-nudge-'+slot+'-'+selected)
            }else return
            e.preventDefault();e.stopPropagation()
          }}>
          {!s.items.length&&<button type="button" className="dw-sf-add" onClick={e=>menu(e,additions())}><Plus size={15}/>Add control</button>}
          {s.items.map((item,i)=><div key={i+'-'+item.kind} className="dw-sf-widget" data-kind={item.kind}
            data-selected={editing&&selected===i} style={styleOf(item)} onPointerDown={e=>arrange(e,i)}
            onDoubleClick={()=>{if(editing){select(i);open(true)}}}
            onContextMenu={e=>context(e,i)}>
            <SurfaceWidget {...{w:item,fx,patch,controls,editing,lanes,insert,slot,multi}} context={(e,axis)=>context(e,i,axis)}/>
            {editing&&<i className="dw-sf-handle" title={'Resize '+item.name}/>}
          </div>)}
        </div>
      </div>
    </div>
    {editing&&tools&&<div className="dw-sf-footer">
      {(['width','height'] as const).map(key=><label key={key}>{key==='width'?'W':'H'}
        <input aria-label={'Surface '+key} type="number" min={120} max={16384} step={stepOf(s)} value={s[key]}
          onChange={e=>commit({...s,[key]:dims(+e.target.value)},'surface-dim-'+key)}/></label>)}
      <span>Drag to move · Alt skips grid</span><button type="button" onClick={()=>edit(false)}>Done</button>
    </div>}
    {props&&w&&<SurfaceProperties w={w} change={v=>change(selected,v)} close={()=>open(false)}/>}
  </div>
}
