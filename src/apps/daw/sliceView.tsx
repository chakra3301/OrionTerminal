import { useEffect, useLayoutEffect, useRef, useState, type MouseEvent } from 'react'
import { AudioWaveform, ChevronLeft, ChevronRight, Magnet, Maximize2, Minus, Plus, Scissors, Trash2, ZoomIn } from 'lucide-react'
import type { SlicePatch } from './formatsSlices'
import { drag, Tool, usePopup } from './controls'
import { clamp, uid } from './model'
import { noteName } from './editorsTimeline'
import { alignSlice, cueEnd, findSlice, sliceLabel, type SliceSelection } from './sliceTools'
import { fitView, zoomView, type Span, type Wave } from './waveData'
import { drawWave } from './waveDraw'

export function SliceWave({wave,view,spectral=false}:{wave:Wave;view:Span;spectral?:boolean}) {
  const canvas=useRef<HTMLCanvasElement>(null)
  const [start,end]=view
  useLayoutEffect(()=>{
    let frame=0
    const node=canvas.current!
    const paint=()=>{
      cancelAnimationFrame(frame)
      frame=requestAnimationFrame(()=>drawWave(node,wave,[start,end],spectral?'spectrum':'overview'))
    }
    const observer=new ResizeObserver(paint)
    observer.observe(node)
    paint()
    return ()=>{observer.disconnect();cancelAnimationFrame(frame)}
  },[wave,start,end,spectral])
  return <canvas ref={canvas} aria-hidden="true"/>
}

type Props={
  wave:Wave;patch:SlicePatch;total:number;current:number;selection:SliceSelection;playing:number
  choose:(index:number,extend?:boolean)=>void; audition:(index:number)=>void
  split:(frame:number)=>void; remove:(index:number)=>void; menu:(e:MouseEvent,index:number,frame:number)=>void
  shift:(index:number,position:number,group:string)=>void
}
type Snap='Free'|'Zero crossing'|'Beat'|'Half beat'|'Quarter beat'

export function SliceDeck({wave,patch:p,total,current,selection:[first,last],playing,choose,audition,split,remove,menu,shift}:Props) {
  const popup=usePopup()
  const plot=useRef<HTMLDivElement>(null)
  const [view,setView]=useState<Span>([0,total])
  const [spectral,setSpectral]=useState(false)
  const [snap,setSnap]=useState<Snap>('Free')
  const [cursor,setCursor]=useState(0)
  const [a,b]=view
  const size=b-a
  const left=(frame:number)=>(frame-a)*100/size+'%'
  const width=(frames:number)=>Math.max(0,frames)*100/size+'%'
  const frame=(x:number)=>{
    const r=plot.current!.getBoundingClientRect()
    return clamp(Math.round(a+(x-r.left)*size/r.width),0,total-1)
  }
  const snapped=(frame:number)=>{
    if(snap==='Zero crossing')return alignSlice(frame,total,wave)
    if(snap==='Free')return frame
    const grid=total/Math.max(p.beats,.125)/(snap==='Beat'?1:snap==='Half beat'?2:4)
    return clamp(Math.round(Math.round(frame/grid)*grid),0,total-1)
  }
  const anchor=p.regions[current]?.start??0
  const zoom=(scale:number)=>setView(zoomView(view,scale,clamp(anchor,a,b),total))
  const focus=()=>setView(fitView([p.regions[first]?.start??0,cueEnd(p,last,total)],total))
  useEffect(()=>{
    const node=plot.current!
    const wheel=(e:WheelEvent)=>{
      e.preventDefault()
      const dx=e.deltaX||(e.shiftKey?e.deltaY:0)
      if(dx) {
        const delta=dx/node.clientWidth*size
        setView(fitView([a+delta,b+delta],total))
      } else if(e.deltaY)setView(zoomView(view,e.deltaY<0?1.35:1/1.35,frame(e.clientX),total))
    }
    node.addEventListener('wheel',wheel,{passive:false})
    return ()=>node.removeEventListener('wheel',wheel)
  },[a,b,total])
  // Selecting a region from the strip or from MIDI should reveal it.
  useLayoutEffect(()=>{
    if(anchor<a||anchor>=b)setView(fitView([anchor-size*.1,anchor+size*.9],total))
  },[current])
  const value=p.regions[current]
  const stop=cueEnd(p,current,total)
  const pos=cursor>anchor&&cursor<stop?cursor:Math.floor((anchor+stop)/2)
  const firstVisible=Math.max(0,findSlice(p,a))
  const grid=total/Math.max(.125,p.beats)
  let stride=grid
  while(size/stride>32)stride*=2
  const lines:number[]=[]
  for(let n=Math.ceil(a/stride);n*stride<b;n++)lines.push(n*stride)
  return <>
    <div className="dw-sl-toolbar">
      <Tool title="Split at cursor · Double-click the waveform" disabled={p.regions.length>=128||stop-anchor<2} onClick={()=>split(snapped(pos))}><Scissors size={13}/></Tool>
      <Tool title="Remove slice · Alt-click a region" disabled={p.regions.length<2} onClick={()=>remove(current)}><Trash2 size={13}/></Tool>
      <Tool title="Marker snap" active={snap!=='Free'} onClick={e=>popup.menu(e,(['Free','Zero crossing','Beat','Half beat','Quarter beat'] as const).map(text=>({
        text,checked:snap===text,run:()=>setSnap(text),
      })))}><Magnet size={13}/>{snap==='Free'?'Snap':snap}</Tool>
      <Tool title="Frequency spectrum" active={spectral} onClick={()=>setSpectral(!spectral)}><AudioWaveform size={14}/></Tool>
      <span>{first!==last?last-first+1+' selected':value?((stop-anchor)/p.rate*1000).toFixed(1)+' ms':''}</span>
      <output title={'Original frame '+cursor}>{(cursor/p.rate).toFixed(3)} s</output>
      <Tool title="Zoom out" disabled={size>=total} onClick={()=>zoom(.5)}><Minus size={13}/></Tool>
      <Tool title="Zoom in" disabled={size<=16} onClick={()=>zoom(2)}><Plus size={13}/></Tool>
      <Tool title="Zoom to selected slices" disabled={!value} onClick={focus}><ZoomIn size={13}/></Tool>
      <Tool title="Show full loop" onClick={()=>setView([0,total])}><Maximize2 size={12}/></Tool>
    </div>
    <div className="dw-sl-navigator" title="Drag to scroll · Double-click to reset zoom"
      onDoubleClick={()=>setView([0,total])} onPointerDown={e=>{
        if(e.button!==0)return
        const r=e.currentTarget.getBoundingClientRect()
        const hit=(e.clientX-r.left)*total/r.width
        const origin=hit<a||hit>b?hit-size/2:a
        const pan=(dx:number)=>{
          const at=origin+dx*total/r.width
          setView(fitView([at,at+size],total))
        }
        pan(0)
        drag(e,pan)
      }}>
      <SliceWave wave={wave} view={[0,wave.left.length]}/>
      <div style={{left:a*100/total+'%',width:size*100/total+'%'}}/>
    </div>
    <div ref={plot} className="dw-sl-deck" role="group" aria-label="Slice markers" tabIndex={0}
      title="Drag flags · Double-click to split · Shift-drag for a range · Right-click to audition · Wheel zooms"
      onKeyDown={e=>{
        if(e.metaKey||e.ctrlKey)return
        if(e.key==='ArrowLeft'||e.key==='ArrowRight')choose(clamp(current+(e.key==='ArrowLeft'?-1:1),0,p.regions.length-1),e.shiftKey)
        else if(e.key==='Delete'||e.key==='Backspace')remove(current)
        else if(e.key==='Enter')audition(current)
        else if(e.key==='Insert')split(snapped(pos))
        else return
        e.preventDefault()
        e.stopPropagation()
      }}
      onPointerMove={e=>setCursor(frame(e.clientX))}
      onPointerDown={e=>{
        const start=frame(e.clientX)
        const target=(e.target as Element).closest('[data-marker]')
        const index=target?Number(target.getAttribute('data-marker')):findSlice(p,start)
        if(e.button===1) {
          e.preventDefault()
          const w=e.currentTarget.clientWidth
          drag(e,dx=>setView(fitView([a-dx/w*size,b-dx/w*size],total)))
          return
        }
        if(index<0)return
        if(e.button===2&&!target)return audition(index)
        if(e.button!==0)return
        if(e.altKey)return remove(index)
        choose(index,e.shiftKey)
        if(e.shiftKey||!target) {
          let previous=index
          drag(e,(dx,_,event)=>{
            if(Math.abs(dx)<3)return
            const hit=findSlice(p,frame(event.clientX))
            if(hit>=0&&hit!==previous){choose(hit,true);previous=hit}
          })
          return
        }
        const group=uid()
        const initial=p.regions[index]!.start
        const w=e.currentTarget.clientWidth
        let previous=initial
        drag(e,(dx,_,event)=>{
          const pos=Math.round(initial+dx/w*size)
          const next=event.altKey?pos:snapped(pos)
          if(next!==previous)shift(index,next,group)
          previous=next
        })
      }}
      onDoubleClick={e=>{if(!(e.target as Element).closest('[data-marker]'))split(snapped(frame(e.clientX)))}}
      onContextMenu={e=>{
        e.preventDefault()
        const target=(e.target as Element).closest('[data-marker]')
        if(target)menu(e,Number(target.getAttribute('data-marker')),frame(e.clientX))
      }}>
      {lines.map(t=><i className="grid" key={t} style={{left:left(t)}}/>)}
      {p.regions[first]&&<i className="selection" style={{left:left(p.regions[first]!.start),width:width(cueEnd(p,last,total)-p.regions[first]!.start)}}/>}
      {p.regions[playing]&&<i className="hit" style={{left:left(p.regions[playing]!.start),width:width(cueEnd(p,playing,total)-p.regions[playing]!.start)}}/>}
      <SliceWave wave={wave} spectral={spectral} view={[Math.floor(a*wave.left.length/total),Math.ceil(b*wave.left.length/total)]}/>
      {p.regions.slice(firstVisible,findSlice(p,b-1)+1).map((region,k)=>{
        const index=firstVisible+k
        const name=sliceLabel(region,index)
        return <div key={index} className={'dw-sl-marker'+(current===index?' active':'')}
          style={{left:left(region.start),width:width(cueEnd(p,index,total)-region.start)}}>
          <button data-marker={index} type="button" title={name+' · '+keyText(region.key)+' · Drag to move or right-click for options'}
            aria-label={'Marker '+(index+1)+' · '+name} onClick={e=>{if(e.detail===0)choose(index)}}
            onKeyDown={e=>{
              if(!['ArrowLeft','ArrowRight'].includes(e.key))return
              e.preventDefault()
              e.stopPropagation()
              shift(index,region.start+(e.key==='ArrowRight'?1:-1)*(e.shiftKey?100:1),uid())
            }}>{region.reverse?'◀ ':''}{region.name||index+1}</button>
        </div>
      })}
      <i className="cursor" style={{left:left(cursor)}}/>
    </div>
  </>
}

export const keyText=(key:number)=>key<128?noteName(key):'Off'

export function TriggerKeys({patch,current,playing,assign,hit}:{patch:SlicePatch;current:number;playing:number;assign:(key:number)=>void;hit:(index:number)=>void}) {
  const [base,setBase]=useState(clamp(Math.floor((patch.regions[current]?.key??patch.firstKey)/12)*12,0,96))
  const note=patch.regions[current]?.key
  useEffect(()=>{
    if(note!==undefined&&note<128&&(note<base||note>=base+32))setBase(clamp(Math.floor(note/12)*12,0,96))
  },[note])
  const byKey=new Map(patch.regions.map((r,index)=>[r.key,index]))
  let whites=0
  const keys=Array.from({length:32},(_,i)=>{
    const pitch=base+i
    const black=[1,3,6,8,10].includes(pitch%12)
    const x=whites-(black?.32:0)
    if(!black)whites++
    return {pitch,black,x}
  })
  return <div className="dw-sl-keys">
    <button title="Lower octave" disabled={!base} onClick={()=>setBase(base-12)}><ChevronLeft size={13}/></button>
    <div>
      {keys.map(({pitch,black,x})=>{
        const i=byKey.get(pitch)
        const name=noteName(pitch)
        return <button type="button" key={pitch} aria-label={'Trigger '+name} aria-pressed={current===i}
          className={(black?'black ':'')+(i!==undefined?'mapped ':'')+(playing===i?'playing':'')}
          title={name+(i===undefined?'':' · '+sliceLabel(patch.regions[i]!,i))+' · Right-click to assign'}
          style={{left:x/whites*100+'%',width:(black?.64:1)/whites*100+'%'}}
          onContextMenu={e=>{e.preventDefault();assign(pitch)}}
          onPointerDown={e=>{if(!e.button&&i!==undefined)hit(i)}}
          onPointerEnter={e=>{if(e.buttons===1&&i!==undefined)hit(i)}}
          onClick={e=>{if(!e.detail&&i!==undefined)hit(i)}}>{pitch%12?'':name}</button>
      })}
    </div>
    <button title="Higher octave" disabled={base>=96} onClick={()=>setBase(base+12)}><ChevronRight size={13}/></button>
  </div>
}

type FaderProps={
  label:string;title:string;display:string;level:number;origin:number
  set:(n:number,group?:string)=>void
}
export function SliceFader({label,title,display,level,origin,set}:FaderProps) {
  return <div className="dw-sl-fader" title={title+' · '+display+' · Shift for precision'}>
    <output>{display}</output>
    <button type="button" role="slider" aria-label={title} aria-valuemin={0} aria-valuemax={100}
      aria-valuenow={Math.round(100*level)} aria-valuetext={display} aria-orientation="vertical"
      onDoubleClick={()=>set(origin)} onContextMenu={e=>{e.preventDefault();set(origin)}}
      onKeyDown={e=>{
        const amount=e.shiftKey?.001:.01
        if(e.key==='Home')set(origin)
        else if(['ArrowUp','ArrowRight'].includes(e.key))set(clamp(level+amount,0,1))
        else if(['ArrowDown','ArrowLeft'].includes(e.key))set(clamp(level-amount,0,1))
        else return
        e.stopPropagation()
        e.preventDefault()
      }}
      onPointerDown={e=>{
        if(e.button!==0)return
        const group=uid()
        const r=e.currentTarget.getBoundingClientRect()
        const start=(e.target as Element).matches('i')?level:clamp((r.bottom-e.clientY)/r.height,0,1)
        if(start!==level)set(start,group)
        drag(e,(_,dy,event)=>set(clamp(start-dy/r.height/(event.shiftKey?8:1),0,1),group))
      }}>
      <i style={{top:(1-level)*100+'%'}}/>
    </button>
    <span>{label}</span>
  </div>
}
