import { useEffect, useRef, useState, type MouseEvent, type PointerEvent } from 'react'
import { PencilLine, Volume2 } from 'lucide-react'
import { drag, Knob, Light, percent } from './controls'
import { clamp, uid } from './model'
import { OscParameter, type OscProps } from './OscParameter'
import { mixOscillators, oscDials, oscMix } from './oscControls'
import type { Edit } from './project'
import {
  cloneOsc3, defaultOsc3, drawSize, initialPoints, osc3Presets, waveNames,
  type Oscillator, type Osc3Settings, type Shape,
} from './synth'
import './synth.css'

const waves: Record<Exclude<Shape,'Draw'>,string> = {
  Sine: 'M1 9 C4 -1 8 -1 11 9 S18 19 21 9',
  Triangle: 'M1 9 6 2 16 16 21 9',
  Saw: 'M1 9 6 2 6 16 16 2 16 16 21 9',
  'Rounded saw': 'M1 14Q3 1 10 2L11 15Q12 2 21 2',
  Square: 'M1 9V3H11V15H21V9',
  Pulse: 'M1 9V3H6V15H21V9',
  Noise: 'M1 11 3 6 5 14 7 3 10 15 11 8 13 11 15 2 17 14 19 7 21 10',
}

function Slider({title, label, value, max, unit, set, menu, scale=1}: {
  menu:(e:MouseEvent)=>void; scale?:number; title:string; label:string; value:number; max:number; unit:string; set:(v:number,group?:string)=>void
}) {
  const group = useRef<string | undefined>(undefined)
  const text = Math.round(value*scale) + unit
  return <label className="dw-osc-slider" title={title+' · '+text}>
    <input type="range" aria-label={title} aria-valuetext={text} value={value} min={-max} max={max}
      onChange={e=>set(e.target.valueAsNumber,group.current)}
      onPointerDown={()=>{group.current=uid()}} onPointerUp={()=>{group.current=undefined}}
      onDoubleClick={()=>set(0)} onContextMenu={menu}/>
    <span>{label}</span><small>{text}</small>
  </label>
}

function Drawing({points, set}: {points:number[];set:(points:number[],group?:string)=>void}) {
  const draw = (e:PointerEvent<SVGSVGElement>)=>{
    if(e.button!==0) return
    e.preventDefault()
    const bounds=e.currentTarget.getBoundingClientRect()
    const group=uid()
    const copy=points.slice()
    let last=-1
    const paint=(x:number,y:number)=>{
      const index=clamp(Math.round((x-bounds.left)*(drawSize-1)/bounds.width),0,drawSize-1)
      const value=clamp(1-2*(y-bounds.top)/bounds.height,-1,1)
      if(last!==-1 && last!==index) {
        const step=Math.sign(index-last)
        for(let j=last+step;j!==index;j+=step) copy[j]=copy[last]!+(value-copy[last]!)*(j-last)/(index-last)
      }
      copy[index]=value
      last=index
      set(copy.slice(),group)
    }
    paint(e.clientX,e.clientY)
    drag(e,(_,__,ev)=>paint(ev.clientX,ev.clientY))
  }
  return <svg role="img" aria-label="Draw one period by dragging" viewBox="0 0 630 200"
    preserveAspectRatio="none" onPointerDown={draw} className="dw-osc-draw">
    <path d="M0 100H630 M315 0V200" stroke="currentColor" strokeOpacity=".28"/>
    <polyline points={points.map((v,i)=>i*10+','+(100-v*100)).join(' ')} fill="none" stroke="currentColor"
      strokeLinejoin="round" strokeWidth="1.5" vectorEffect="non-scaling-stroke"/>
  </svg>
}

type Props = OscProps&{edit:Edit; preview:(pitch:number)=>void}

export function SynthPanel({channel, edit, preview, controls}:Props) {
  const [drawing, setDrawing] = useState<number | null>(null)
  useEffect(()=>setDrawing(null), [channel.id])
  const settings = channel.osc3 ?? defaultOsc3
  const commit = (mutate:(config:Osc3Settings)=>void,group?:string) => edit(p=>{
    const ch=p.channels.find(c=>c.id===channel.id)
    if(!ch) return
    const next=cloneOsc3(ch.osc3 ?? defaultOsc3)
    mutate(next)
    ch.osc3=next
  },group)
  const change = (index:number,values:Partial<Oscillator>,group?:string) =>
    commit(s=>Object.assign(s.oscillators[index]!,values),group)
  const saved = JSON.stringify(settings)
  const preset = Object.keys(osc3Presets).find(key=>JSON.stringify(osc3Presets[key])===saved)
  return <section className="dw-osc" aria-label="Three Oscillator">
    {drawing===null ? settings.oscillators.map((o,i)=>{
      const title='Oscillator '+(i+1)+' '
      const tag=i*7
      const binding={channel,controls}
      const wavesShown:Shape[]=['Sine','Square','Rounded saw','Draw','Triangle','Saw','Noise']
      const dial=(n:number,label:string,name:string,size:number,print:(v:number)=>string)=>{
        const {min,max,reset}=oscDials.get(n)!
        return <OscParameter {...binding} n={n}>{(v,set,menu)=>
          <div className={'dw-osc-dial'+(label==='Coarse'?' coarse':'')+(label==='Pan'||label==='Mix'||label==='AM'?' mix':'')}>
            <Knob title={title+name} value={v} min={min} max={max} reset={reset} step={1} size={size}
              display={print} set={set} menu={menu}/>
            {label==='Coarse'&&<b aria-hidden="true">{Math.round(v)}</b>}
            <span>{label}</span><small>{print(v)}</small>
          </div>}
        </OscParameter>
      }
      return <div className="dw-osc-row" key={i}>
        <b>{i+1}</b>
        <OscParameter {...binding} n={tag+1}>{(v,set,menu)=>
          <div className="dw-osc-waves" onContextMenu={menu}>
            {wavesShown.map(w=>{
              const name=title+(w==='Draw'?'draw waveform':w)
              const pulse=w==='Square'&&v===7
              return <button key={w} type="button" aria-pressed={pulse||v===waveNames.indexOf(w)}
                title={name+(w==='Square'?' · Shift-click for Pulse':'')} aria-label={name}
                onClick={e=>{
                  if(w==='Square'&&e.shiftKey)change(i,{wave:'Pulse'})
                  else set(waveNames.indexOf(w))
                  if(w==='Draw')setDrawing(i)
                }}>
                {w==='Draw' ? <PencilLine size={16}/> :
                  <svg viewBox="0 0 22 18"><path d={waves[pulse?'Pulse':w]} stroke="currentColor" strokeWidth="1.85" fill="none" strokeLinejoin="round"/></svg>}
              </button>
            })}
            <button type="button" title={title+'invert polarity'} aria-label={title+'invert polarity'} aria-pressed={o.invert}
              onContextMenu={e=>{e.stopPropagation();e.preventDefault()}}
              onClick={()=>change(i,{invert:!o.invert})}>Ø</button>
          </div>}
        </OscParameter>
        <div className="dw-osc-sliders">
          <OscParameter {...binding} n={tag+4}>{(v,set,menu)=>
            <Slider title={title+'stereo phase'} label="Phase" value={v} max={64} unit="°" scale={180/64} set={set} menu={menu}/>}
          </OscParameter>
          <OscParameter {...binding} n={tag+5}>{(v,set,menu)=>
            <Slider title={title+'stereo detune'} label="Detune" value={v} max={50} unit=" ct" set={set} menu={menu}/>}
          </OscParameter>
        </div>
        {dial(tag+2,'Coarse','coarse',35,v=>v+' st')}
        {dial(tag+3,'Fine','fine',28,v=>Math.round(v)+' ct')}
        {dial(tag,'Pan','pan',28,v=>v?percent(Math.abs(v/64))+(v<0?' L':' R'):'Center')}
        {i>0?dial(tag-1,i===2&&settings.am?'AM':'Mix',i===2&&settings.am?'AM depth':'mix',34,v=>percent(v/128)):null}
      </div>
    }) : <div className="dw-osc-editor">
      <div>
        <strong>Oscillator {drawing+1}</strong>
        <span>Drag to draw one cycle</span>
        <button type="button" onClick={()=>change(drawing,{points:initialPoints.slice()})}>Reset</button>
        <button type="button" onClick={()=>setDrawing(null)}>Done</button>
      </div>
      <Drawing points={settings.oscillators[drawing]!.points ?? initialPoints} set={(points,g)=>change(drawing,{points},g)}/>
    </div>}
    <div className="dw-osc-foot">
      <Light title="Amplitude modulation from oscillator 3" active={settings.am} onClick={()=>commit(s=>{const mix=oscMix(s);s.am=!s.am;mixOscillators(s,...mix)})}/>
      <span>AM osc 3</span>
      <Light title="High quality" active={!!settings.highQuality} onClick={()=>commit(s=>{s.highQuality=!s.highQuality})}/>
      <span>HQ</span>
      <OscParameter channel={channel} controls={controls} n={20}>{(v,set,menu)=>
        <Knob title="Random phase" size={24} min={0} max={64} step={1} value={v} set={set} menu={menu} display={x=>percent(x/64)}/>}
      </OscParameter>
      <span>Phase rand</span>
      <select aria-label="Three Oscillator preset" value={preset??''} onChange={e=>{
        const next=cloneOsc3(osc3Presets[e.target.value]!)
        commit(s=>{delete s.hiddenMix;delete s.highQuality;Object.assign(s,next)})
        setDrawing(null)
      }}>
        {!preset && <option value="" disabled>Custom</option>}
        {Object.keys(osc3Presets).map(name=><option key={name}>{name}</option>)}
      </select>
      <button title="Preview C5" aria-label="Preview C5" type="button" onClick={()=>preview(60)}><Volume2 size={15}/></button>
    </div>
  </section>
}
