import { FolderOpen, Play } from 'lucide-react'
import { chTarget, matches } from './automation'
import { drag, Knob, Tool, Wave } from './controls'
import { mixerLevel, type MixerControls } from './MixerLevel'
import { uid, type Automation, type Channel } from './model'
import type { Edit } from './project'
import { defaultGranular, grainKeys, grainMax, grainMin, grainModes, grainNames, grainPreset, grainPresets, grainValue } from './granular'
import { grainMs, grainSpacing } from './granularDsp'
import './granular.css'

type Props={channel:Channel;controls:MixerControls;lanes:Automation[];edit:Edit;preview:(channel:Channel,pitch?:number)=>void;onPick?:()=>void}
const percent=(n:number)=>+(n*100).toFixed(1)+'%'
const labels=['Attack','Hold','Grain gap','Wave gap','LFO depth','LFO speed','Scatter','Pan','Loop','Freeze','Start','Transient']
const defaults=defaultGranular()
function readout(i:number,x:number){
  const n=Math.round(grainMin[i]!+(grainMax[i]!-grainMin[i]!)*x)
  if(i<2||i===11)return grainMs(n)+' ms'
  if(i===2||i===3)return percent(grainSpacing(n))
  return percent(x)
}
export function GranularPanel({channel:c,edit,controls,lanes,onPick,preview}:Props){
  const p=c.granular??defaults
  const target=(i:number)=>({insert:c.insert,target:chTarget(c.id,`grain${i}`)})
  const knob=(i:number)=>{
    const t=target(i),name=grainNames[i]!,show=(x:number)=>readout(i,x)
    return <div key={i}>{mixerLevel(grainValue(p,i),lanes.find(a=>matches(a,t)),controls,x=>{
      const menu=(e:React.MouseEvent)=>controls.menu(e,t)
      if(i===8||i===9)return <button aria-pressed={x>=.5} onClick={()=>controls.change(t,x<.5?1:0)} onContextMenu={menu}>{name}</button>
      if(i>11)return <label>{name}<select value={Math.round(x*grainMax[i]!)} aria-label={name}
        onContextMenu={menu} onChange={e=>controls.change(t,+e.target.value/grainMax[i]!)}>
        {(i===12?grainModes:grainKeys).map((s,j)=><option key={s} value={j}>{s}</option>)}</select></label>
      return <label><Knob size={27} title={'Granular '+name} display={show} value={x} reset={grainValue(defaults,i)}
        step={1/(grainMax[i]!-grainMin[i]!)} set={(v,g)=>controls.change(t,v,g)} menu={menu}/>
        <span>{labels[i]}</span><output>{show(x)}</output></label>
    },t)}</div>
  }
  const at=grainValue(p,10)
  const ratio=Math.abs(grainSpacing(p.values[3]!))/Math.max(1/12,grainSpacing(p.values[2]!))
  const width=Math.min(100,100*(grainMs(p.values[0]!)*2+grainMs(p.values[1]!))/Math.max(1,1000*(c.duration??1)))
  return <div className="dw-grain">
    <header>
      <b>Granulizer</b>
      <select aria-label="Grain preset" value="" onChange={e=>{
        const values=grainPreset(+e.target.value).values
        edit(q=>{const dst=q.channels.find(x=>x.id===c.id)?.granular;if(dst)dst.values=values})
        if(c.sample)preview({...c,granular:{...p,values}},60)
      }}>
        <option disabled value="">Presets</option>
        {grainPresets.map((s,i)=><option key={i} value={i}>{s}</option>)}
      </select>
      <span>{p.values[9]||!ratio?'Frozen':(p.values[3]!<0?'← ':'→ ')+ratio.toFixed(2)+'×'}</span>
      {onPick&&<Tool title="Load grain source" onClick={onPick}><FolderOpen size={14}/></Tool>}
      <Tool title="Play grain source" onClick={()=>c.sample?preview(c,60):onPick?.()}><Play size={14}/></Tool>
    </header>
    <div className="dw-grain-wave" title="Drag to set the sample start" onPointerDown={event=>{
      if(event.button!==0)return
      if(!c.sample){onPick?.();return}
      const rect=event.currentTarget.getBoundingClientRect(),group=uid()
      const shift=(x:number)=>controls.change(target(10),Math.max(0,Math.min(1,(x-rect.left)/rect.width)),group)
      shift(event.clientX)
      drag(event,(_x,_y,e)=>shift(e.clientX))
    }}>
      {c.peaks&&<Wave peaks={c.peaks}/>}
      <i style={{left:percent(at),width:width+'%'}}/>
      <span>{c.sample?c.source:'Load sample'+(c.source&&c.source!=='Fruity Granulizer'?' · '+c.source:'')}</span>
    </div>
    <section>{[0,1,2,3,10].map(knob)}</section>
    <section>{[7,4,5,6,11].map(knob)}</section>
    <footer>{[8,9,12,13].map(knob)}</footer>
  </div>
}
