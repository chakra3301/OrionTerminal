import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { AudioLines, Maximize, Minimize, Minus, PanelLeft, Plus, RefreshCw, X } from 'lucide-react'
import { drag, Tool } from './controls'
import { clamp } from './model'

type Props={
  title:string; busy:boolean; pending:boolean; close:()=>void; cancelReview:()=>void; scan:()=>void
  children:(active:boolean)=>ReactNode; onBlocked?:(blocked:boolean)=>void; focused?:boolean
  collapse:()=>void
}

export function UnitFrame({title,busy,pending,close,cancelReview,scan,children,onBlocked,focused=true,collapse}:Props){
  const root=useRef<HTMLElement>(null)
  const [area,setArea]=useState({width:0,height:0})
  const [box,setBox]=useState({width:828,height:610,left:NaN,top:NaN})
  const [front,activate]=useState(true)
  const [full,maximize]=useState(false)
  const [folded,fold]=useState(false)
  const [catalog,show]=useState(true)
  const blocked=pending||busy
  const compact=folded&&!blocked
  const active=focused&&front&&!blocked&&!compact

  useLayoutEffect(()=>{
    const frame=root.current!,parent=frame.parentElement!
    const resize=()=>setArea({width:parent.clientWidth,height:parent.clientHeight})
    const observer=new ResizeObserver(resize)
    const focus=(e:Event)=>activate(frame.contains(e.target as Node))
    resize()
    observer.observe(parent)
    document.addEventListener('pointerdown',focus,true)
    document.addEventListener('focusin',focus,true)
    frame.focus({preventScroll:true})
    return ()=>{
      observer.disconnect()
      document.removeEventListener('pointerdown',focus,true)
      document.removeEventListener('focusin',focus,true)
    }
  },[])
  useLayoutEffect(()=>{
    if(blocked)onBlocked?.(true)
    return ()=>{if(blocked)onBlocked?.(false)}
  },[blocked,onBlocked])
  useLayoutEffect(()=>{
    if(pending)root.current?.querySelector<HTMLButtonElement>('.dw-unit-review button')?.focus()
  },[pending])

  const fit=(value:number,space:number)=>Number.isFinite(value)?clamp(value,0,space):Math.round(space/2)
  const width=Math.min(area.width,compact?330:full?area.width:box.width)
  const height=Math.min(area.height,compact?27:full?area.height:box.height)
  const left=fit(box.left,area.width-width),top=fit(box.top,area.height-height)
  function toggle(){
    if(compact)fold(false)
    else maximize(!full)
  }
  function toggleCatalog(){
    show(!catalog)
    if(!full)setBox({...box,width:catalog?Math.max(360,width-219):width+219,left:catalog?left+Math.min(219,width-360):Math.max(0,left-219),top})
  }

  return <div className={'dw-unit-float'+(blocked?' blocked':'')}>
    <section className={'dw-frame dw-dialog dw-unit'+(front&&focused?' front':'')+(compact?' folded':'')+(!catalog?' editor-only':'')}
      role="dialog" aria-label="Native plugins" aria-modal={blocked} ref={root} tabIndex={-1} style={{width,height,left,top}}
      onKeyDown={e=>{
        e.stopPropagation()
        if(e.key==='Escape'){if(pending)cancelReview();else close()}
        if(e.key==='Tab'&&blocked){
          const buttons=root.current!.querySelectorAll<HTMLButtonElement>(pending?'.dw-unit-review button':'[title="Close native plugins"]')
          const index=Array.from(buttons).indexOf(e.target as HTMLButtonElement)
          buttons[(index+(e.shiftKey?-1:1)+buttons.length)%buttons.length]?.focus()
          e.preventDefault()
        }
      }}>
      <div className="dw-cap" onPointerDown={e=>{
        if(e.button!==0||(e.target as Element).closest('button'))return
        root.current?.focus({preventScroll:true})
        e.preventDefault()
        if(!full||compact)drag(e,(x,y)=>setBox({...box,left:clamp(left+x,0,area.width-width),top:clamp(top+y,0,area.height-height)}))
      }} onDoubleClick={e=>{if(!(e.target as Element).closest('button'))toggle()}}>
        <AudioLines size={14}/><b title={title}>Native plugins <span>· {title}</span></b>
        {!compact&&<>
          <Tool title={catalog?'Hide plugin list':'Show plugin list'} active={catalog} disabled={blocked} onClick={toggleCatalog}><PanelLeft size={13}/></Tool>
          <Tool title="Rescan installed plugins" disabled={blocked} onClick={scan}><RefreshCw size={12}/></Tool>
        </>}
        <button title={compact?'Expand native plugins':'Collapse native plugins'} disabled={blocked} onClick={()=>{
          if(!compact){collapse();if(!full)setBox({...box,left,top})}
          fold(!compact)
        }}>{compact?<Plus size={14}/>:<Minus size={14}/>}</button>
        {!compact&&<button title={(full?'Restore ':'Maximize ')+'native plugins'} onClick={toggle}>{full?<Minimize size={12}/>:<Maximize size={12}/>}</button>}
        <button title="Close native plugins" onClick={close}><X size={14}/></button>
      </div>
      {children(active)}
      {!full&&!compact&&['e','s','se','w','n','sw','ne','nw'].map(side=><div key={side} className={'dw-edge '+side}
        onPointerDown={e=>{
          if(e.button!==0)return
          e.preventDefault()
          const west=side.includes('w'), north=side.includes('n')
          drag(e,(dx,dy)=>{
            const w=clamp(width+(west?-dx:side.includes('e')?dx:0),Math.min(width,360),west?left+width:area.width-left)
            const h=clamp(height+(north?-dy:side.includes('s')?dy:0),Math.min(height,260),north?top+height:area.height-top)
            setBox({left:west?left+width-w:left,top:north?top+height-h:top,width:w,height:h})
          })
        }}/>)}
    </section>
  </div>
}
