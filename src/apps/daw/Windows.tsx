import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { ChevronRight, Maximize, Minimize, Minus, X } from 'lucide-react'
import { clamp } from './model'
import { drag } from './controls'

export const pianoPanels=['piano','piano2','piano3','piano4'] as const
export type PianoPanel=typeof pianoPanels[number]
export type Panel = 'playlist'|'rack'|PianoPanel|'mixer'|'sampler'|'patch'|'live'
export function isPianoPanel(id:Panel|undefined):id is PianoPanel {
  return !!id&&pianoPanels.includes(id as PianoPanel)
}
function persistent(id:Panel) {
  return id!=='sampler'&&(!isPianoPanel(id)||id==='piano')
}
export const labels:Record<Panel,string> = {playlist:'Playlist',rack:'Channel rack',piano:'Piano roll',piano2:'Piano roll 2',piano3:'Piano roll 3',piano4:'Piano roll 4',mixer:'Mixer',sampler:'Channel settings',patch:'Patch bay',live:'Performance'}
export type Box = { x:number; y:number; w:number; h:number }
type State = Partial<Record<Panel,Box>>
type Size = {w:number; h:number}
const allPanels = Object.keys(labels) as Panel[]
const layoutKey = 'orion.daw.windows.v1'
const base:Panel[] = ['mixer','playlist','rack']
function defaults({w,h}:Size):Record<Panel,Box> {
  const narrow = w<890
  const vertical = h>=495
  const top = vertical ? clamp(Math.round(h*.46),241,480) : Math.round(h*.64)
  const split = clamp(Math.round(w*.313),441,610)
  const rackWidth = narrow ? Math.min(570,w) : split
  const x = narrow ? Math.min(w*.17,Math.max(0,w-490)) : split
  const y = vertical ? top : Math.max(0,h-210)
  function cascade(index:number) {
    return {x:Math.round(w*(.12+.04*index)),y:Math.round(h*(.16+.05*index)),w:Math.round(.75*w),h:Math.round(.69*h)}
  }
  return {
    piano2:cascade(0),piano3:cascade(1),piano4:cascade(2),
    rack: {x:0,y:0,w:rackWidth,h:top},
    mixer: {x,y:narrow?28:0,w:w-x,h:narrow?Math.max(top-28,305):top},
    playlist: {x:0,y,w,h:h-y},
    live: {x:Math.max(0,(w-960)/2),y:Math.max(0,(h-600)/2),w:960,h:600},
    patch: {x:Math.round(w*.035),y:Math.round(h*.05),w:Math.round(w*.93),h:Math.round(h*.90)},
    piano: {x:Math.round(w*.06), y:Math.round(h*.1), w:Math.round(w*.91), h:Math.round(h*.83)},
    sampler: {x:Math.max(0,Math.round((w-520)/2)), y:Math.max(0,Math.round((h-340)/2)), w:520,h:410},
  }
}
function fit(box:Box,size:Size,panel:Panel) {
  const w=clamp(box.w,Math.min(size.w,panel==='live'?590:panel==='rack'?355:330),size.w)
  const h=clamp(box.h,Math.min(size.h,panel==='live'?390:panel==='rack'?118:167),size.h)
  return {x:clamp(box.x,0,size.w-w),y:clamp(box.y,0,size.h-h),w,h}
}
function restoreLayout() {
  const fallback = {order:base, boxes:{} as State, full:[] as Panel[],browser:true,width:181}
  try {
    const raw = localStorage.getItem(layoutKey)
    if (!raw) return fallback
    const value:typeof fallback = JSON.parse(raw)
    const isPanel = (s:Panel)=>allPanels.includes(s) && persistent(s)
    if(!Array.isArray(value.order)||!Array.isArray(value.full)||!value.order.every(isPanel)
      ||!value.full.every(isPanel)||!Number.isFinite(value.width)||!value.boxes)return fallback
    for(const box of Object.values(value.boxes)) {
      if(![box.x,box.y,box.w,box.h].every(Number.isFinite))return fallback
    }
    return value
  } catch {return fallback}
}

// Grid tiling uses the entire available area in the last row. On very small
// windows prefer a cascade over hiding part of an editor beyond the stage.
export function tilePanels({w,h}:Size,ids:Panel[],vertical=false) {
  if(!ids.length||!w||!h)return
  const limit=Math.max(1,Math.floor(w/330))
  const columns=Math.min(ids.length,limit,vertical&&h>=ids.length*167?1:
    ids.length===2&&w<1060&&h>=334?1:Math.max(2,Math.ceil(ids.length/Math.max(1,Math.floor(h/167)))))
  const rows=Math.ceil(ids.length/columns)
  if(h<rows*167||w<columns*330)return
  const boxes:State={}
  ids.forEach((id,i)=>{
    const row=Math.floor(i/columns)
    const cols=Math.min(columns,ids.length-row*columns)
    const left=Math.round(w*(i%cols)/cols)
    const top=Math.round(h*row/rows)
    boxes[id]={x:left,y:top,w:Math.round(w*((i%cols)+1)/cols)-left,h:Math.round(h*(row+1)/rows)-top}
  })
  return boxes
}

export function useWindows() {
  const ref=useRef<HTMLDivElement>(null)
  const [size,setSize]=useState<Size>({w:1160,h:720})
  const [layout,set]=useState(restoreLayout)
  const {boxes,order,full,browser,width}=layout
  const front=order.at(-1)
  useLayoutEffect(()=>{
    const el = ref.current
    if(!el)return
    const resize=()=>setSize({w:el.clientWidth,h:el.clientHeight})
    resize()
    const observer=new ResizeObserver(resize)
    observer.observe(el)
    return ()=>observer.disconnect()
  },[])
  useEffect(()=>{
    const timer=setTimeout(()=>{
      try {localStorage.setItem(layoutKey, JSON.stringify({...layout,
        order:order.filter(persistent), full:full.filter(persistent)}))} catch { /* layout only */ }
    },200)
    return ()=>clearTimeout(timer)
  },[layout,order,full])
  const open=useCallback((id:Panel)=>set(s=>s.order.at(-1)===id?s:{...s,order:[...s.order.filter(a=>a!==id),id]}),[])
  const close=useCallback((id:Panel)=>set(s=>({...s, order:s.order.filter(a=>a!==id)})),[])
  const toggle=useCallback((id:Panel)=>{if(front===id)close(id);else open(id)},[front,close,open])
  const maximize=useCallback((id:Panel)=>set(s=>({...s, order:[...s.order.filter(a=>a!==id),id],
    full:s.full.includes(id)?s.full.filter(a=>a!==id):[...s.full,id]})),[])
  const arrange=()=>set({order:base, full:[],boxes:{},browser:true,width:181})
  const setBox=(id:Panel,box:Box)=>set(s=>({...s,boxes:{...s.boxes,[id]:fit(box,size,id)}}))
  const tile=(ids:Panel[],front:Panel,vertical=false)=>set(s=>{
    const changes=tilePanels(size,ids,vertical)
    if(!changes)return s
    const order=[...s.order.filter(a=>!ids.includes(a)),...ids.filter(a=>a!==front),front]
    return {...s,order,full:s.full.filter(a=>!ids.includes(a)),boxes:{...s.boxes,...changes}}
  })
  const toggleBrowser=()=>set(s=>({...s,browser:!s.browser}))
  const setWidth=(width:number)=>set(s=>({...s,width:clamp(width,132,390)}))
  return {ref,front,order,open,toggle,close,arrange,tile,maximize,full,size,browser,toggleBrowser,width,setWidth,setBox,boxes}
}
export type Windows = ReturnType<typeof useWindows>
export function Frame({id,win,children,subtitle,tools,icon,menu,activate,closed,preferred}:{
  id:Panel; win:Windows; children:ReactNode; subtitle?:string; tools?:ReactNode; icon?:ReactNode; menu?:React.MouseEventHandler<HTMLButtonElement>
  activate?:()=>void; closed?:()=>void; preferred?:Size
}) {
  const {order,size,front,boxes,open,close,maximize,setBox}=win
  const z=order.indexOf(id)
  if(z<0)return null
  const full=win.full.includes(id)
  const initial=preferred?{x:Math.round((size.w-preferred.w)/2),y:Math.round((size.h-preferred.h)/2),...preferred}:defaults(size)[id]
  const box=full?{x:0,y:0,...size}:fit(boxes[id]??initial,size,id)
  const {x,y,w,h}=box
  return <section className={'dw-frame dw-'+id+(id===front?' front':'')} aria-label={labels[id]} data-daw-window={id}
    style={{left:x,top:y,width:w,height:h,zIndex:z+1}}
    onPointerDownCapture={()=>{if(front!==id)activate?.();open(id)}}>
    <div className="dw-cap" onPointerDown={e=>{
      if(full||e.button!==0||(e.target as HTMLElement).closest('button,input,select,[data-no-drag]'))return
      e.preventDefault()
      drag(e,(dx,dy)=>setBox(id,{...box,x:x+dx,y:y+dy}))
    }} onDoubleClick={e=>{
      if(!(e.target as HTMLElement).closest('button,input,select,[data-no-drag]'))maximize(id)
    }}>
      {menu && <button aria-label={labels[id]+' menu'} onClick={menu}><ChevronRight size={14} fill="currentColor"/></button>}
      {icon}
      <b>{labels[id]}{subtitle && <span> - {subtitle}</span>}</b>
      {tools}
      <button title={'Hide '+labels[id]} onClick={()=>close(id)}><Minus size={14}/></button>
      <button title={(full?'Restore ':'Maximize ')+labels[id]} onClick={()=>maximize(id)}>{full?<Minimize size={12}/>:<Maximize size={12}/>}</button>
      <button title={'Close '+labels[id]} onClick={()=>{close(id);closed?.()}}><X size={14}/></button>
    </div>
    {children}
    {!full&&(['e','s','se','w','n','sw','ne','nw'] as const).map(side=><div key={side} className={'dw-edge '+side}
      onPointerDown={e=>{
        e.preventDefault()
        const left=side.includes('w'), top=side.includes('n')
        drag(e,(dx,dy)=>{
          const width=clamp(w+(left?-dx:side.includes('e')?dx:0),Math.min(w,id==='rack'?355:330),left?x+w:size.w-x)
          const height=clamp(h+(top?-dy:side.includes('s')?dy:0),Math.min(h,id==='rack'?118:167),top?y+h:size.h-y)
          setBox(id,{x:left?x+w-width:x,y:top?y+h-height:y,w:width,h:height})
        })
      }}/>)}
  </section>
}
