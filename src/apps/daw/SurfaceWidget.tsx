import { type CSSProperties, type KeyboardEvent, type MouseEvent, type PointerEvent, type ReactNode } from 'react'
import { drag } from './controls'
import { AutomateEffect, type MixerControls } from './MixerLevel'
import { clamp, uid, type Automation, type Effect } from './model'
import { settings } from './fx'
import { surfaceKey, surfaceLabels, type Widget } from './surface'

type Props={
  fx:Effect;w:Widget;editing:boolean;controls?:MixerControls;lanes?:Automation[];insert:number;slot:number
  patch:(values:Partial<Effect>,group?:string)=>void;multi:boolean;context:(e:MouseEvent,axis?:number)=>void
}
type Dial={value:number;set:(n:number,group?:string)=>void}
const normal=(v:number)=>clamp(v,0,1)
const pct=(v:number)=>(100*v).toFixed(2)+'%'

function Actuator({w,editing,context,multi,x,y}:Pick<Props,'w'|'editing'|'multi'|'context'>&{x:Dial;y?:Dial}) {
  const kind=w.kind
  const xy=kind==='xy',button=kind==='button'||kind==='check',slide=kind==='slider'
  const a=normal(x.value),b=normal(y?.value??0)
  const span=Math.abs(w.max-w.min)||1
  const display=kind==='number'||span<1000?String(Math.round(w.min+a*(w.max-w.min))):pct(a)
  const label=w.name.trim()||w.caption||surfaceLabels[kind]+' '+((w.ports[0]??0)+1)
  const delta=(v:number)=>Math.round(normal(v)*span)/span
  const press=(e:PointerEvent<HTMLDivElement>)=>{
    if(e.button!==0||editing||!multi&&!e.isPrimary)return
    e.preventDefault()
    e.stopPropagation()
    e.currentTarget.focus({preventScroll:true})
    const id=uid()
    if(button){
      if(w.latch)x.set(a>=.5?0:1,id)
      else{
        x.set(1,id)
        drag(e,()=>{},()=>x.set(0,id))
      }
      return
    }
    const r=e.currentTarget.getBoundingClientRect()
    const at=(cx:number,cy:number)=>{
      const u=normal((cx-r.left)/r.width),v=normal(1-(cy-r.top)/r.height)
      if(xy){x.set(u,id);y?.set(v,id)}
      else x.set(delta(w.vertical?v:u),id)
    }
    if(xy||slide&&!e.shiftKey){
      at(e.clientX,e.clientY)
      drag(e,(_,__,p)=>at(p.clientX,p.clientY))
    }else{
      const speed=w.speed?clamp(w.speed/span/2,.00005,.12):1/160
      drag(e,(dx,dy)=>x.set(delta(a+(dx-dy)*speed*(e.shiftKey?.1:1)),id))
    }
  }
  const key=(e:KeyboardEvent)=>{
    if(editing)return
    const up=e.key==='ArrowUp'||e.key==='ArrowRight'
    const down=e.key==='ArrowDown'||e.key==='ArrowLeft'
    const step=e.shiftKey?1/span:Math.max(1/span,.01)
    if(button&&(e.key==='Enter'||e.key===' ')){
      if(!e.repeat)x.set(w.latch&&a>=.5?0:1)
    }else if(up||down){
      const target=y&&(e.key==='ArrowUp'||e.key==='ArrowDown')?y:x
      target.set(delta(target.value+(up?step:-step)))
    }else if(e.key==='Home')x.set(0)
    else if(e.key==='End')x.set(1)
    else return
    e.stopPropagation();e.preventDefault()
  }
  const style={'--sf-angle':(-137+a*274)+'deg','--sf-sweep':(a*274)+'deg','--sf-x':pct(a),'--sf-y':pct(1-b)} as CSSProperties
  return <div className="dw-sf-control" data-orient={w.vertical?'vertical':'horizontal'} data-on={a>=.5} style={style}
    title={[label,xy?pct(a)+' / '+pct(b):display,w.hint].filter(Boolean).join(' · ')}
    tabIndex={editing?-1:0} role={button?'button':'slider'} aria-label={label}
    aria-pressed={button?a>=.5:undefined} aria-valuenow={button?undefined:a}
    aria-valuemin={button?undefined:0} aria-valuemax={button?undefined:1} aria-valuetext={button?undefined:display}
    onPointerDown={press} onKeyDown={key}
    onKeyUp={e=>{if(button&&!w.latch&&(e.key==='Enter'||e.key===' ')){x.set(0);e.stopPropagation()}}}
    onDoubleClick={e=>{
      if(editing||button)return
      e.stopPropagation()
      const id=uid()
      x.set(w.initial,id);y?.set(w.initial,id)
    }}
    onContextMenu={editing?undefined:e=>context(e,xy&&e.shiftKey?1:0)}>
    {kind==='knob'?<div className="dw-sf-dial"><i/><span><b/></span></div>:
      xy?<div className="dw-sf-matrix"><b/></div>:
      kind==='number'?<output>{display}</output>:
      slide?<div className="dw-sf-slider"><i/><b/></div>:
      <div className="dw-sf-btn">{kind==='check'&&<i/>}<span>{w.caption||w.name}</span></div>}
  </div>
}

export function SurfaceWidget(props:Props) {
  const {fx,w,controls,lanes,insert,slot,patch}=props
  if(w.kind==='panel')return <div className="dw-sf-bevel"/>
  if(w.kind==='label')return <div className="dw-sf-label">{w.caption||w.name}</div>
  const wrap=(port:number,children:(row:Dial)=>ReactNode)=>{
    const key=surfaceKey(port)
    if(controls)return <AutomateEffect controls={controls} lanes={lanes} insert={insert} slot={slot} fx={fx} parameter={key}>
      {(value,set)=>children({value,set})}
    </AutomateEffect>
    return children({value:settings(fx)(key),set:(v,g)=>patch({params:{...fx.params,[key]:v}},g)})
  }
  return <>
    {wrap(w.ports[0]!,x=>w.kind==='xy'?wrap(w.ports[1]!,y=><Actuator {...props} x={x} y={y}/>):<Actuator {...props} x={x}/>)}
    {w.showName&&<span className="dw-sf-name">{w.name}</span>}
  </>
}
