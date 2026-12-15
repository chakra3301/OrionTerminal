import { useState, type PointerEvent as Pointer } from 'react'
import { Copy } from 'lucide-react'
import { drag } from './controls'
import type { MouseEvent } from 'react'
import type { TempoMap } from './tempo'
import { curveText, formatDb, labels, matching, reset, type Handle } from './editorsLevelMenu'
import { dragLevels, fadeMs, setClipValue } from './editorsClipLevels'
import { dbGain, gainDb, maxClipGain } from './clipGain'
import { useSnapGrid } from './editorsSnapView'
import { bendFade, type FadeCurve, type Partners } from './editorsFades'
import { clipGainAt, fadeGain } from './audioPlan'
import { clamp, uid, type Clip } from './model'
import { fadeLimit, quantize, updateItems, type ClipParameter } from './editorsTimeline'
import { ordinary } from './editorsTakes'
import type { Edit } from './project'
import './editorsClip.css'

type Props={
  clock:TempoMap; targets:(c:Clip)=>Map<string,Clip>; menu:(e:MouseEvent,c:Clip,key:Handle)=>void
  audio:boolean
  partners?:Partners; clip:Clip; name:string; px:number; rowHeight:number; snap:number; edit:Edit
  select:(ids:Set<string>)=>void; full:boolean; showFades?:boolean; snapFade?:boolean; trackAt:(clientY:number)=>number
}

function envelope(c:Clip) {
  const start=(c.fadeIn??0)/c.length,end=(c.fadeOut??0)/c.length
  const level=(t:number)=>(100-100*clipGainAt(unit,c.start+t*c.length)).toFixed(3)
  const unit={...c,gain:1}
  let path='M0 '+level(0)
  const draw=(from:number,to:number,steps:number)=>{
    for(let i=1;i<=steps;i++) {
      const time=from+(to-from)*i/steps
      path+='L'+time*100+' '+level(time)
    }
  }
  if(start+end>1)draw(0,1,64)
  else {
    if(start)draw(0,start,32)
    path+='H'+(1-end)*100
    if(end)draw(1-end,1,32)
  }
  return path
}

export function ClipControls({clip:c,name,px,rowHeight,snap,edit,select,full,clock,menu,targets,audio,showFades=true,snapFade=false,trackAt,partners}:Props) {
  const [active,setActive]=useState<ClipParameter|FadeCurve>()
  const grid=useSnapGrid()
  const gain=c.gain??1
  const start=c.fadeIn??0
  const end=c.fadeOut??0
  const scale=Math.min(1,c.length/(start+end))
  const first=start*scale/c.length*100
  const last=100-end*scale/c.length*100
  const path=showFades&&(start||end)?envelope(c):''
  const partner=showFades&&partners?.incoming&&start*px>=3?
    'M0 0'+Array.from({length:24},(_,i)=>'L'+first*(i+1)/24+' '+100*(1-fadeGain(1-(i+1)/24,partners.incoming!.fadeOutCurve))).join(''):''
  const wide=full && c.length*px>=44
  const handles=full && c.length*px>=28 && (audio||!!path||gain!==1)
  const anchor='clamp(11px, (max(0px, var(--view-start) - '+(c.start*px)+'px) + min(100%, var(--view-end) - '+(c.start*px)+'px)) / 2, 100% - 11px)'
  const display=(key:ClipParameter)=>key==='gain'?formatDb(gain):Number(fadeMs(c,key,clock).toFixed(2))+' ms'
  function copy(e:Pointer<HTMLButtonElement>) {
    if (e.button!==0)return
    e.preventDefault()
    e.stopPropagation()
    const id=uid()
    let moved=false
    const place=(start:number,track:number)=>{
      const next={...ordinary(c),id,group:undefined,start:clamp(start,0,1000000),track:clamp(track,0,499)}
      edit(d=>updateItems(d,null,[next]),id)
    }
    drag(e,(dx,dy,ev)=>{
      if(!moved && Math.abs(dx)+Math.abs(dy)<4)return
      moved=true
      const step=ev.altKey?0:snap
      const delta=grid?grid.delta(c.start,dx/px,step,c.start+c.length):quantize(dx/px,step)
      place(c.start+delta,trackAt(ev.clientY))
    },()=>{
      if(!moved)place(c.start+c.length,c.track)
      select(new Set([id]))
    })
  }
  function bend(key:FadeCurve) {
    const incoming=key==='fadeInCurve'
    if((incoming?start:end)*scale*px<21)return null
    const value=c[key]??0
    const mate=incoming?partners?.incoming:partners?.outgoing
    const linked=mate&&matching(key,c,mate)
    const caption=labels[key]+' · '+curveText(value)+' · Drag vertically · Alt-click to reset · Right-click for options'
    const apply=(n:number,id?:string,unlink=false,raise=false)=>edit(d=>{
      const next=clamp(n,-1,1)
      bendFade(d.clips,c.id,key,next)
      if(linked&&!unlink) {
        const opposite=incoming?'fadeOutCurve':'fadeInCurve'
        bendFade(d.clips,mate.id,opposite,raise?clamp((mate[opposite]??0)+next-value,-1,1):-next)
      }
    },id)
    return <button className="daw-ed-handle curve" type="button" title={caption+(linked?' · Linked · Shift to raise or lower both · Ctrl/Cmd to unlink':' · Shift for fine control')}
      role="slider" aria-label={name+' '+labels[key].toLowerCase()} aria-valuemin={-1} aria-valuemax={1}
      aria-valuenow={value} aria-valuetext={curveText(value)}
      style={{left:(incoming?first/2:(100+last)/2)+'%',top:15+Math.max(4,Math.min(rowHeight-22,(1-fadeGain(scale*.5,value))*(rowHeight-18)))+'px'}}
      onContextMenu={e=>menu(e,c,key)}
      onDoubleClick={e=>e.stopPropagation()}
      onKeyDown={e=>{
        const sign=e.key==='ArrowRight'||e.key==='ArrowUp'?1:e.key==='ArrowDown'||e.key==='ArrowLeft'?-1:0
        if(!sign&&e.key!=='Home')return
        e.preventDefault()
        e.stopPropagation()
        apply(sign?value+sign*(e.shiftKey?.005:.025):0,undefined,e.ctrlKey||e.metaKey)
      }}
      onPointerDown={e=>{
        e.stopPropagation()
        if(e.button!==0)return
        e.preventDefault()
        if(e.altKey)return apply(0)
        const group=uid()
        setActive(key)
        drag(e,(_dx,dy,ev)=>apply(value-dy/(ev.shiftKey&&!linked?500:94),group,ev.ctrlKey||ev.metaKey,ev.shiftKey),()=>setActive(undefined))
      }}/>
  }
  function control(key:ClipParameter) {
    const value=c[key]??reset(key)
    const text=display(key)
    const manual=key!=='gain'&&c[key]!==undefined&&!c[key==='fadeIn'?'autoIn':'autoOut']
    const apply=(n:number,group?:string,rows=targets(c))=>edit(dragLevels(rows,c,key,n,clock),group)
    const restore=()=>{
      const rows=targets(c)
      edit(d=>{for(const row of d.clips)if(rows.has(row.id))setClipValue(row,key,reset(key))})
    }
    return <button type="button" className={'daw-ed-handle '+key+(manual?' manual':'')}
      title={labels[key]+' · '+text+(manual?' · Manual':'')+' · Alt-click to reset · Right-click for options'}
      role="slider" aria-label={name+' '+labels[key].toLowerCase()} aria-valuemin={0} aria-valuenow={value}
      aria-valuemax={key==='gain'?maxClipGain:Math.max(value,fadeLimit(c,key))} aria-valuetext={text}
      style={{left:key==='gain'?anchor:'clamp(10px, '+(key==='fadeIn'?first:last)+'%, 100% - 10px)'}}
      onDoubleClick={e=>e.stopPropagation()}
      onKeyDown={e=>{
        const sign=['ArrowUp','ArrowRight'].includes(e.key)?1:['ArrowDown','ArrowLeft'].includes(e.key)?-1:0
        if(!sign && e.key!=='Home')return
        e.preventDefault()
        e.stopPropagation()
        if(!sign)return restore()
        if(key==='gain')apply(dbGain(Math.max(-96,gainDb(value))+sign*(e.shiftKey?.1:1)))
        else apply(value+sign*(snap||.25))
      }}
      onContextMenu={e=>menu(e,c,key)}
      onPointerDown={e=>{
        e.stopPropagation()
        if(e.button!==0)return
        e.preventDefault()
        if(e.altKey)return restore()
        const rows=targets(c)
        const group=uid()
        setActive(key)
        drag(e,(dx,dy,ev)=>{
          if (key==='gain') {
            const db=Math.max(-96,gainDb(value))-dy/(ev.shiftKey?12:3)
            apply(dbGain(db),group,rows)
          } else {
            const change=dx/px*(key==='fadeIn'?1:-1)
            const edge=key==='fadeIn'?c.start:c.start+c.length
            const sign=key==='fadeIn'?1:-1
            const next=value+change
            if(!(snapFade||ev.shiftKey)||!snap||ev.altKey)apply(next,group,rows)
            else if(grid?.magnetic||grid?.adaptive)apply(sign*(grid.map.quantize(edge+sign*next,snap)-edge),group,rows)
            else apply(quantize(next,snap),group,rows)
          }
        },()=>setActive(undefined))
      }}/>
  }

  return <>
    {showFades && (start>0 || end>0) && <svg aria-hidden="true" className="daw-ed-envelope" viewBox="0 0 100 100" preserveAspectRatio="none">
      <path d={path+'V0H0Z'} fill="#111b2769"/>
      {partner&&<path d={partner} fill="none" stroke="#b5f4bf" strokeWidth={1.2} vectorEffect="non-scaling-stroke"/>}
      <path d={path} fill="none" stroke="#fff2c9" strokeWidth={1.2} vectorEffect="non-scaling-stroke"/>
    </svg>}
    {wide && <button type="button" title="Duplicate clip · Drag a copy" aria-label={name+' duplicate clip'}
      className="daw-ed-copy" onPointerDown={copy} onDoubleClick={e=>e.stopPropagation()}
      onClick={e=>{
        if(e.detail)return
        const id=uid()
        edit(d=>updateItems(d,null,[{...ordinary(c),id,group:undefined,start:c.start+c.length}]))
        select(new Set([id]))
      }}><Copy size={11}/></button>}
    {showFades && handles && rowHeight>=35 && <>{control('fadeIn')}{control('fadeOut')}{bend('fadeInCurve')}{bend('fadeOutCurve')}{control('gain')}</>}
    {showFades && (active || gain!==1) && <span className="daw-ed-level" style={{left:anchor}}>
      {active && active!=='gain'?labels[active]+' '+(active.endsWith('Curve')?curveText(c[active]??0):display(active as ClipParameter)):formatDb(gain)}
    </span>}
  </>
}
