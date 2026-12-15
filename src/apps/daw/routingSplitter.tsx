import { useState, type PointerEvent } from 'react'
import { ChevronDown, RotateCcw } from 'lucide-react'
import { drag, Knob, Light, Tool, usePopup } from './controls'
import { clamp, uid } from './model'
import { noteName } from './editorsTimeline'
import type { LayerBranch } from './routingLayers'
import { Zone } from './routingLayerControls'
import { midiKeys, splitVelocity, splitterOff, velocityIndex } from './routingVfx'

type Props={
  branch:LayerBranch
  change:(patch:Partial<Omit<LayerBranch,'target'|'enabled'>>,group?:string)=>void
  pitch:number
  velocity:number
  mapper:()=>void
}
const full=midiKeys.map(()=>1)
type Field='velocityGain'|'keyGain'
const gain=(v:number)=>Math.round(v*100)+'%'
type Mark={index:number;value:number}
export function Splitter({branch:b,change,pitch,velocity,mapper}:Props) {
  const {menu}=usePopup()
  const [mark,hover]=useState<{field:Field;point:Mark}>()
  function edit(e:PointerEvent<HTMLDivElement>,field:Field) {
    if(e.button!==0&&e.button!==2)return
    e.preventDefault()
    const rect=e.currentTarget.getBoundingClientRect()
    const point=(p:{clientX:number;clientY:number})=>({
      index:clamp(Math.floor((p.clientX-rect.left)*128/rect.width),0,127),
      value:e.button===2?1:clamp(Math.round((rect.bottom-p.clientY)*100/rect.height)/100,0,1),
    })
    const base=b[field]??full
    const group=uid()
    let a=point(e),last=base
    function apply(next:Mark) {
      const values=(e.shiftKey?base:last).slice()
      for(let i=Math.min(a.index,next.index);i<=Math.max(a.index,next.index);i++) {
        const t=next.index===a.index?1:(i-a.index)/(next.index-a.index)
        values[i]=clamp(a.value+(next.value-a.value)*t,0,1)
      }
      change({[field]:values.every(v=>v===1)?undefined:values},group)
      if(!e.shiftKey)a=next
      last=values
      hover({field,point:next})
    }
    apply(a)
    drag(e,(_x,_y,p)=>apply(point(p)),()=>hover(undefined))
  }

  function graph(field:Field,slot:number) {
    const values=b[field]??full
    const keys=field==='keyGain'
    const position=mark?.field===field?mark.point:{index:slot,value:values[slot]!}
    const start=keys?b.low:b.min,end=keys?b.high:b.max
    const name=keys?'Key gain':'Velocity gain'
    function fill(fn:(index:number)=>number) {
      change({[field]:midiKeys.map(i=>clamp(fn(i),0,1))})
    }
    return <>
      <div className="vfx-strip">
        <b>{name}</b>
        <output>{keys?noteName(position.index):position.index} · {gain(position.value)}</output>
        <Zone label={keys?'Splitter keys':'Splitter velocities'} a={start} b={end} keys={keys}
          set={(a,z,id)=>change(keys?{low:a,high:z}:{min:a,max:z},id)}/>
        <Tool title={name+' presets'} onClick={e=>menu(e,[
          {text:'Fade in',run:()=>fill(i=>(i-start)/Math.max(1,end-start))},
          {text:'Fade out',run:()=>fill(i=>(end-i)/Math.max(1,end-start))},
          {text:'Soft edges',run:()=>fill(i=>Math.min(end-i,i-start)/Math.max(1,(end-start)*.18))},
          {text:'Bell',run:()=>fill(i=>i<start||i>end?0:Math.sin(Math.PI*(i-start)/Math.max(1,end-start)))},
          {text:'Invert',run:()=>fill(i=>1-values[i]!)},
          {text:'Reverse',run:()=>fill(i=>values[127-i]!)},
          {text:'Silence',run:()=>fill(()=>0)},
        ])}>Shape <ChevronDown size={11}/></Tool>
        <Tool title={'Reset '+name.toLowerCase()} disabled={!b[field]} onClick={()=>change({[field]:undefined})}><RotateCcw size={11}/></Tool>
      </div>
      <div className="vfx-weights" role="group" aria-label={name} onPointerDown={e=>edit(e,field)}
        title="Draw levels · Shift-drag a line · Right-click to restore full level"
        onPointerMove={e=>{
          if(e.buttons)return
          const rect=e.currentTarget.getBoundingClientRect()
          const index=clamp(Math.floor((e.clientX-rect.left)*128/rect.width),0,127)
          hover({field,point:{index,value:values[index]!}})
        }} onPointerLeave={e=>{if(!e.buttons)hover(undefined)}}>
        <svg width="100%" height="100%" viewBox="0 0 128 100" preserveAspectRatio="none">
          {keys&&midiKeys.map(i=>[1,3,6,8,10].includes(i%12)&&<rect key={i} x={i} width={1} height={100} fill="#26343e"/>)}
          <path fill="none" stroke="#6f848e" strokeWidth=".8" vectorEffect="non-scaling-stroke"
            d={'M0 50 H128'+midiKeys.filter(i=>i%(keys?12:16)===0).map(i=>' M'+i+' 0V100').join('')}/>
          {values.map((v,i)=><rect key={i} x={i} y={100-v*100} height={v*100} width=".94"
            fill={i===position.index?'#ffbc5c':i<start||i>end?'#6e8290':keys?'#99e3ad':'#a7cfea'}/>)}
          <rect x={slot} height={100} width={1} fill="#fffffc" opacity=".5"/>
        </svg>
      </div>
      <div className="vfx-axis">
        {midiKeys.filter(i=>i%(keys?12:16)===0).map(i=><span key={i} style={{left:i/128*100+'%'}}>{keys?noteName(i):i}</span>)}
      </div>
    </>
  }
  const output=pitch<b.low||pitch>b.high||velocity<b.min||velocity>b.max?0:splitVelocity(b,pitch,velocity/127)
  return <div className="vfx-module vfx-splitter">
    <header>Keyboard splitter
      <Tool title="Show key mapper" onClick={mapper}>Key map</Tool>
      <Tool title="Reset keyboard splitter" onClick={()=>change({...splitterOff,low:0,high:127,min:1,max:127,transpose:0})}><RotateCcw size={12}/> Reset</Tool>
    </header>
    {graph('keyGain',pitch)}
    {graph('velocityGain',velocityIndex(velocity/127))}
    <div className="vfx-strip">
      <Light title="Absolute velocity" active={!!b.absoluteVelocity} onClick={()=>change({absoluteVelocity:!b.absoluteVelocity||undefined})}/>
      Absolute velocity
      <label><Knob title="Splitter transpose" value={b.transpose} min={-48} max={48} reset={0} step={1} size={18}
        set={(transpose,id)=>change({transpose},id)} display={n=>n+' st'}/>Transpose {b.transpose} st</label>
      <output title="Splitter level before branch gain and level scaling">Out {gain(output)}</output>
    </div>
  </div>
}
