import { useState, type PointerEvent } from 'react'
import { Copy, FolderOpen, Play } from 'lucide-react'
import { drag, Knob, Tool, usePopup, Wave } from './controls'
import { noteName } from './editorsTimeline'
import { clamp, uid, type Channel } from './model'
import type { Edit } from './project'
import { clonePhrase, defaultTraveller, scratchPhrase, scratchPoint, scratchPreset, scratchPresets, scratchShapes,
  setScratchGate, type ScratchPhrase, type ScratchPoint, type TravellerPatch } from './traveller'
import { scratchCurve } from './travellerAudio'
import './traveller.css'

type Props={channel:Channel;edit:Edit;preview:(channel:Channel,pitch?:number)=>void;onPick?:()=>void}
type Field='start'|'end'|'speed'|'steps'|'attack'|'release'
type Change=(edit:(phrase:ScratchPhrase)=>void,group?:string)=>void
const keys=Array.from({length:120},(_,i)=>i)
const percent=(x:number)=>+(x*100).toFixed(1)+'%'
const plot=(curve:ScratchPoint[])=>{
  const read=scratchCurve(curve)
  return Array.from({length:321},(_,i)=>i+','+(100-100*read(i/320)).toFixed(2)).join(' ')
}
function Mutes({s,change}:{s:ScratchPhrase; change:Change}){
  const start=(event:PointerEvent<HTMLDivElement>)=>{
    if(![0,2].includes(event.button))return
    event.preventDefault()
    const group=uid()
    const rect=event.currentTarget.getBoundingClientRect()
    const cell=(client:number)=>clamp(Math.floor(64*(client-rect.left)/rect.width),0,63)
    let last=cell(event.clientX)
    const on=event.button===2||event.shiftKey
    const paint=(next:number)=>{
      const a=Math.min(next,last),b=Math.max(next,last)
      change(d=>setScratchGate(d,a/64,(b+1)/64,on),group)
      last=next
    }
    paint(last)
    drag(event,(_x,_y,e)=>{const n=cell(e.clientX);if(last!==n)paint(n)})
  }
  return <div className="dw-scratch-gates" title="Drag to mute · Shift-drag or right-drag to restore"
    onPointerDown={start} onContextMenu={e=>e.preventDefault()}>
    {Array.from({length:64},(_,i)=><i key={i} className={s.gates.filter(g=>g.x<=(i+.5)/64).at(-1)?.on?'':'mute'}/>)}
  </div>
}

export function TravellerPanel({channel:c,edit,preview,onPick}:Props){
  const [mode,choose]=useState<'path'|'level'>('path')
  const [index,select]=useState(0)
  const [copy,store]=useState<ScratchPhrase>()
  const popup=usePopup()
  const patch=c.traveller??defaultTraveller()
  const key=patch.selected
  const s=patch.keys[key]??scratchPhrase()
  const points=s[mode]
  const selected=clamp(index,0,points.length-2)
  const point=points[selected]!
  const update=(fn:(p:TravellerPatch)=>void,group?:string)=>edit(p=>{
    const channel=p.channels.find(ch=>ch.id===c.id)
    if(channel?.traveller)fn(channel.traveller)
  },group)
  const change:Change=(fn,group)=>update(p=>fn(p.keys[key]??=scratchPhrase()),group)
  const set=(value:Partial<ScratchPhrase>,group?:string)=>change(d=>Object.assign(d,value),group)
  const modify=(value:Partial<ScratchPoint>,group?:string)=>change(d=>Object.assign(d[mode][selected]!,value),group)
  function move(event:PointerEvent<HTMLDivElement>){
    if(event.button!==0)return
    event.preventDefault()
    const group=uid()
    const rect=event.currentTarget.getBoundingClientRect()
    const x=(e:{clientX:number})=>clamp((e.clientX-rect.left)/rect.width,0,1)
    const y=(e:{clientY:number})=>clamp(1-(e.clientY-rect.top)/rect.height,0,1)
    const node=(event.target as HTMLElement).closest<HTMLElement>('[data-point]')
    let i:number
    if(node)i=Number(node.dataset.point)
    else{
      if(points.length>=512){popup.message('Point limit','Delete a point before adding another.');return}
      const at=clamp(x(event),.00001,.99999)
      i=points.findIndex(a=>a.x>at)
      if(i<1)return
      change(d=>d[mode].splice(i,0,scratchPoint(at,y(event),points[i-1]!.shape)),group)
    }
    select(i)
    drag(event,(_dx,_dy,e)=>change(d=>{
      const curve=d[mode],n=curve[i]
      if(!n)return
      n.y=y(e)
      if(i&&i+1<curve.length)n.x=clamp(e.shiftKey?Math.round(x(e)*16)/16:x(e),curve[i-1]!.x,curve[i+1]!.x)
    },group))
  }
  const defaults=scratchPhrase()
  const knob=(field:Field,name:string,min:number,max:number,step:number=1)=>{
    const format=(x:number)=>field==='steps'?+x.toFixed(2)+' beats':field==='attack'||field==='release'?Math.round(x)+' ms':percent(x)
    return <label><Knob title={'Scratch '+name} min={min} max={max} step={step} size={25} value={s[field]}
      reset={clamp(defaults[field],min,max)} display={format} set={(v,g)=>set({[field]:v},g)}/>
      <span>{name}</span><output>{format(s[field])}</output></label>
  }
  const replace=(q:ScratchPhrase)=>{select(0);update(p=>p.keys[key]=q)}
  return <div className="dw-scratch">
    <header>
      <b>Wave Traveller</b>
      <select aria-label="Scratch key" value={key} onChange={e=>{
        const n=+e.target.value
        update(p=>p.selected=n)
        select(0)
        if(c.sample)preview(c,n)
      }}>{keys.map(k=><option key={k} value={k}>{noteName(k)} {patch.keys[k]?.name}</option>)}</select>
      <select aria-label="Scratch preset" value="" onChange={e=>{
        const q=scratchPreset(+e.target.value)
        replace({...q,start:s.start,end:s.end})
      }}>
        <option value="" disabled>{s.name||'Preset'}</option>
        {scratchPresets.map((name,i)=><option key={name} value={i}>{name}</option>)}
      </select>
      <Tool title="Copy phrase" onClick={()=>store(clonePhrase(s))}><Copy size={13}/></Tool>
      <button disabled={!copy} onClick={()=>copy&&replace(clonePhrase(copy))}>Paste</button>
      {onPick&&<Tool title="Load scratch sample" onClick={onPick}><FolderOpen size={14}/></Tool>}
      <Tool title="Preview phrase" onClick={()=>preview(c,key)}><Play size={13}/></Tool>
    </header>
    <div className="dw-scratch-source">
      {c.peaks&&<Wave peaks={c.peaks}/>}
      <i style={{width:percent(s.start)}}/><i style={{left:percent(s.end),width:percent(1-s.end)}}/>
      <button onClick={()=>c.sample?preview(c,key):onPick?.()}>{c.sample?c.source:'Load sample'+(c.source&&c.source!=='Wave Traveller'?' · '+c.source:'')}</button>
    </div>
    <nav>
      {(['path','level'] as const).map(k=><button key={k} aria-pressed={mode===k} onClick={()=>{select(0);choose(k)}}>{k==='path'?'Wave':'Volume'}</button>)}
      <select aria-label="Segment shape" value={point.shape} onChange={e=>modify({shape:+e.target.value})}>
        {scratchShapes.map((name,i)=><option key={i} value={i+1}>{name}</option>)}
      </select>
      {point.shape===6&&<Knob title="Curve tension" value={point.tension} size={20} reset={.5} set={(v,g)=>modify({tension:v},g)}/>}
      {point.shape===3&&<>
        <Knob title="Bézier start" min={-.333} max={.333} value={point.rightY??0} size={20} set={(v,g)=>modify({rightY:v},g)}/>
        <Knob title="Bézier end" min={-.333} max={.333} value={points[selected+1]!.leftY??0} size={20}
          set={(v,g)=>change(d=>d[mode][selected+1]!.leftY=v,g)}/>
      </>}
      <button title="Return to the original line" onClick={()=>{select(0);set({[mode]:defaults[mode]})}}>Reset</button>
      <button title="Switch between beat length and playback speed" aria-pressed={s.absolute}
        onClick={()=>set({absolute:!s.absolute})}>{s.absolute?'Absolute':'Tempo'}</button>
    </nav>
    <div className="dw-scratch-plot" title="Click to add · drag points · Shift to snap · right-click to remove"
      onPointerDown={move} onContextMenu={e=>e.preventDefault()}>
      <svg viewBox="0 0 320 100" preserveAspectRatio="none">
        <polyline className="line-b" points={plot(s[mode==='path'?'level':'path'])} vectorEffect="non-scaling-stroke"/>
        <polyline points={plot(points)} vectorEffect="non-scaling-stroke"/>
      </svg>
      {points.map((pt,i)=><button key={i} data-point={i} aria-label={'Point '+(i+1)} aria-pressed={selected===i}
        style={{left:percent(pt.x),top:percent(1-pt.y)}} onFocus={()=>select(i)}
        onContextMenu={e=>{e.preventDefault();if(i&&i+1<points.length)change(d=>d[mode].splice(i,1))}}
        onKeyDown={e=>{
          if(e.key==='Delete'&&i&&i+1<points.length){change(d=>d[mode].splice(i,1));e.preventDefault();e.stopPropagation()}
          if(!e.key.startsWith('Arrow'))return
          e.stopPropagation();e.preventDefault()
          change(d=>{
            const v=d[mode][i]!
            if(e.key==='ArrowUp'||e.key==='ArrowDown')v.y=clamp(v.y+(e.key==='ArrowUp'?.01:-.01),0,1)
            else if(i&&i+1<points.length)v.x=clamp(v.x+(e.key==='ArrowRight'?.01:-.01),points[i-1]!.x,points[i+1]!.x)
          })
        }}/>)}
    </div>
    <Mutes s={s} change={change}/>
    <footer>
      {knob('start','Start',0,Math.max(0,s.end-.0001),.0001)}
      {knob('end','End',Math.min(1,s.start+.0001),1,.0001)}
      {s.absolute?knob('speed','Speed',.01,Math.max(4,s.speed),.01):knob('steps','Length',.0625,Math.max(16,s.steps),.0625)}
      {knob('attack','Attack',0,Math.max(500,s.attack))}
      {knob('release','Release',0,Math.max(1000,s.release))}
    </footer>
  </div>
}
