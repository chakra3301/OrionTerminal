import { MixerValue, type TypedValue } from './MixerValue'
import { createContext, useContext, useEffect, useRef, useState, type CSSProperties, type MouseEvent, type PointerEvent as ReactPointer, type ReactNode } from 'react'
import { ChevronRight, X } from 'lucide-react'
import { clamp, uid } from './model'
import { PopMenu } from './editorsMenuTree'
import { faderGain } from './levels'

export function drag(e:ReactPointer, move:(dx:number,dy:number,ev:PointerEvent)=>void, end?:()=>void) {
  const node=e.currentTarget
  node.setPointerCapture(e.pointerId)
  const listen = (ev:Event)=>{
    const point = ev as PointerEvent
    if(point.pointerId===e.pointerId) move(point.clientX-e.clientX, point.clientY-e.clientY, point)
  }
  const done = ()=>{
    node.removeEventListener('lostpointercapture',done)
    node.removeEventListener('pointermove',listen)
    end?.()
  }
  node.addEventListener('pointermove',listen)
  node.addEventListener('lostpointercapture',done)
}

export type MenuItem = ({text:string; hint?:string; shortcut?:string; checked?:boolean; disabled?:boolean; color?:string} &
  ({run:()=>void;children?:never}|{children:MenuItem[];run?:never})) | null
type Menu = {x:number; y:number; items:MenuItem[]}
type Rename = {title:string; value:string; color?:string; save:(name:string,color:string)=>void}
export type Popup = {typed?:(entry:TypedValue)=>void;menuAt?:(point:{x:number;y:number},items:MenuItem[])=>void;menu:(e:MouseEvent,items:MenuItem[])=>void; rename:(props:Rename)=>void; message:(title:string, body:string)=>void}
export const PopupContext = createContext<Popup | null>(null)
export const usePopup = () => useContext(PopupContext)!
type Modal = Rename | TypedValue | {title:string;body:string}

export function useMenus() {
  const [menu,setMenu]=useState<Menu|null>(null)
  const [modal,setModal]=useState<Modal|null>(null)
  const close = ()=>{setMenu(null);setModal(null)}
  const popup:Popup = {
    typed:entry=>{setMenu(null);setModal(entry)},
    menuAt:(point,items)=>setMenu({...point,items}),
    menu:(e,items)=>{
      e.preventDefault()
      if(e.type==='contextmenu')setMenu({x:e.clientX,y:e.clientY,items})
      else{
        const rect=e.currentTarget.getBoundingClientRect()
        setMenu({x:rect.left,y:rect.bottom+2,items})
      }
    },
    rename:props=>setModal(props),
    message:(title,body)=>setModal({title,body}),
  }
  const layer = menu ? <PopMenu menu={menu} close={()=>setMenu(null)}/> :
    modal ? <Dialog title={modal.title} close={close}>
      {'body' in modal ? <><div className="daw-message">{modal.body}</div><div className="dw-actions"><button autoFocus onClick={close}>Close</button></div></> :
        'scales' in modal ? <MixerValue {...modal} close={close}/> : <RenameForm {...modal} close={close}/>}
    </Dialog> : null
  return {popup,layer,close}
}

export function Dialog({title,close,children}:{title:string; close:()=>void; children:ReactNode}) {
  return <div className="dw-shade" onPointerDown={e=>{if(e.target===e.currentTarget) close()}}>
    <section className="dw-dialog" role="dialog" aria-label={title}>
      <div className="dw-cap"><ChevronRight size={13}/><b>{title}</b><button title="Close" onClick={close}><X size={14}/></button></div>
      <div className="dw-dialog-body">{children}</div>
    </section>
  </div>
}
function RenameForm({value,color,save,close}:Rename&{close:()=>void}) {
  const [name,setName]=useState(value)
  const [tint,setTint]=useState(color)
  return <form onSubmit={e=>{ e.preventDefault();if(name.trim()){save(name.trim(),tint??'');close()} }}>
    <div className="dw-row">
      <input aria-label="Name" className="dw-field" autoFocus onFocus={e=>e.target.select()} value={name} maxLength={160} onChange={e=>setName(e.target.value)}/>
      {tint && <input type="color" title="Color" value={tint} onChange={e=>setTint(e.target.value)}/>}
    </div>
    <div className="dw-actions"><button type="button" onClick={close}>Cancel</button><button disabled={!name.trim()}>Accept</button></div>
  </form>
}
export function Tool({title,active=false,disabled,children,onClick,onContextMenu,className=''}:{
  title:string; active?:boolean; disabled?:boolean; children:ReactNode; onClick:(e:MouseEvent<HTMLButtonElement>)=>void
  onContextMenu?:(e:MouseEvent<HTMLButtonElement>)=>void; className?:string
}) {
  return <button type="button" title={title} aria-label={title} aria-pressed={active} disabled={disabled}
    className={'dw-tool '+className+(active?' on':'')} onClick={onClick} onContextMenu={onContextMenu}>{children}</button>
}

export function Light({title,active,solo,onClick,onSolo,menu}:{title:string; active:boolean; solo?:boolean; onClick:(event:MouseEvent<HTMLButtonElement>)=>void; onSolo?:()=>void; menu?:(event:MouseEvent<HTMLButtonElement>)=>void}) {
  return <button type="button" className={'dw-light'+(active?' on':'')+(solo?' solo':'')} title={title} aria-label={title}
    aria-pressed={active} onClick={onClick} onContextMenu={e=>{e.preventDefault();if(menu)menu(e);else onSolo?.()}}/>
}
type DialProps = {
  title:string; value:number; set:(v:number,group?:string)=>void
  min?:number; max?:number; reset?:number; size?:number; step?:number; display?:(v:number)=>string
  menu?:(e:MouseEvent<HTMLButtonElement>)=>void
}
export const percent=(v:number)=>Math.round(v*100)+'%'
export const balanceText=(v:number)=>Math.abs(v)<.005?'Centered':percent(Math.abs(v))+(v<0?' left':' right')
export const dbText=(v:number)=>v>0?(20*Math.log10(faderGain(v))).toFixed(1)+' dB':'−∞ dB'
export function Knob({title,value,set,min=0,max=1,reset=0,size=16,step=.01,display=percent,menu}:DialProps) {
  const [held,hold]=useState(false)
  const element=useRef<HTMLButtonElement>(null)
  const apply=(v:number,group?:string)=>set(clamp(Math.round(v/step)*step,min,max),group)
  const change=useRef({apply,value,step})
  change.current={apply,value,step}
  useEffect(()=>{
    const el=element.current
    if(!el)return
    let group='',last=-Infinity
    function wheel(e:WheelEvent){
      if(!e.deltaY||Math.abs(e.deltaX)>Math.abs(e.deltaY)||e.ctrlKey||e.metaKey||e.altKey||e.shiftKey)return
      e.preventDefault()
      e.stopPropagation()
      if(e.timeStamp-last>350)group=uid()
      last=e.timeStamp
      const {value,step,apply}=change.current
      apply(value-Math.sign(e.deltaY)*step,group)
    }
    el.addEventListener('wheel',wheel,{passive:false})
    return ()=>el.removeEventListener('wheel',wheel)
  },[])
  const text=display(value)
  return <button ref={element} type="button" role="slider" aria-label={title} aria-valuemin={min} aria-valuemax={max} aria-valuenow={value}
    aria-valuetext={text} title={title+' · '+text} className="dw-knob" style={{width:size,height:size}}
    onDoubleClick={()=>set(reset)} onContextMenu={e=>{
      if(e.button===0&&e.ctrlKey||e.buttons===3){e.preventDefault();e.stopPropagation();return}
      if(menu)menu(e);else set(reset)
    }}
    onKeyDown={e=>{
      if (e.key==='Home') set(reset)
      else if (e.key==='ArrowUp'||e.key==='ArrowRight') apply(value+step)
      else if (e.key==='ArrowDown'||e.key==='ArrowLeft') apply(value-step)
      else return
      e.preventDefault()
      e.stopPropagation()
    }}
    onPointerDown={e=>{
      if(e.button===1||e.altKey&&e.button===0){e.preventDefault();set(reset);return}
      if(e.button!==0)return
      const group=uid()
      hold(true)
      let previous=0,position=value
      drag(e,(dx,dy,event)=>{
        const at=dx*.35-dy
        const fine=event.ctrlKey||event.metaKey||event.shiftKey||event.buttons===3
        position=clamp(position+(at-previous)*(max-min)/(fine?800:130),min,max)
        previous=at
        apply(position,group)
      },()=>hold(false))
    }}>
    <span style={{transform:'rotate('+(-145+290*(value-min)/(max-min))+'deg)'}}/>
    {held && <output>{text}</output>}
  </button>
}

export function Wave({peaks,style}:{peaks:number[]; style?:CSSProperties}) {
  const path=peaks.map((v,i)=>'M'+i+' '+(50-50*v)+'v'+Math.max(.4,100*v)).join('')
  return <svg aria-hidden="true" preserveAspectRatio="none" viewBox={'0 0 '+peaks.length+' 100'} style={style}>
    <path d={path} stroke="currentColor" strokeWidth="1.1"/>
  </svg>
}
