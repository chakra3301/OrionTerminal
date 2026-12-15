import { useState, type PointerEvent } from 'react'
import { RotateCcw, TrendingDown, TrendingUp } from 'lucide-react'
import { drag, percent, Tool, Knob, usePopup } from './controls'
import { ChannelKnob, mixerLevel, type MixerControls } from './MixerLevel'
import { chTarget } from './automation'
import { clamp, uid, type Automation, type Channel } from './model'
import { xyCount, type FmSettings } from './fm'
import { FmArtEditor, FmEnvelopePlot } from './FmArtEditor'
import { fmArtStart, fmKey, fmKnobs, fmPosition } from './fmControl'
import { addRouting } from './fmRouting'
import { fmLfoRate, fmMap, fmNeutral, makeLfo, fmTarget, type FmLfo } from './fmMotion'
import { xyValue } from './fmMod'

type Props={
  channel:Channel
  controls:MixerControls
  lanes:Automation[]
  s:FmSettings
  commit:(change:(patch:FmSettings)=>void,group?:string)=>void
}

const destinations=Array.from({length:36},(_,i)=>{
  const n=Math.floor(i/4),op=n<6
  const names=op?['Level','Mod depth','Pitch','Pan']:['Cutoff','Resonance','Level','Pan']
  return {name:(op?'Op '+(n+1):'Filter '+(n-5))+' · '+names[i%4],slot:n,target:(op?[1,2,3,0]:[2,3,1,0])[i%4]!}
})
type Source='X'|'Y'|'Key'|'Vel'|'Uni'|'LFO'|'ADSR'
function source(s:FmSettings,i:number,make=false){
  return i<6?s.operators[i]:(make?addRouting(s):s.routing)?.filters[i-6]
}
function curve(s:FmSettings,dest:number,axis:Source) {
  const {slot:i,target:t}=destinations[dest]!
  const neutral=fmNeutral(i>=6,t)
  const selected=source(s,i)
  if(axis==='X'||axis==='Y'){
    if(i<6&&(t===1||t===2)){
      const key=t===1?axis==='X'?'levelX':'levelY':axis==='X'?'modX':'modY'
      const op=s.operators[i]!
      return {map:op[key],neutral,set:(value?:number[])=>{op[key]=value}}
    }
    if(i>=6&&(t===2||t===3)){
      const key=t===2?axis==='X'?'cutoffX':'cutoffY':axis==='X'?'resonanceX':'resonanceY'
      const primary=(s.routing?.primary??0)===i-6
      const f=s.routing?.filters[i-6]
      return {map:primary?s[key]:f?.[key],neutral,set:(value?:number[])=>{
        if(primary)s[key]=value
        if(f)f[key]=value
        else if(!primary)addRouting(s).filters[i-6]![key]=value
      }}
    }
  }
  const key=axis==='X'?'x':axis==='Y'?'y':axis==='Key'?'key':axis==='Uni'?'unison':'velocity'
  return {map:selected?.maps?.[t]?.[key],neutral,set:(value?:number[])=>{
    fmMap(source(s,i,true)!,t)[key]=value
  }}
}

export function FmXY({channel:c,controls,lanes,s,commit}:Props) {
  const [dest,to]=useState(0)
  const [axis,select]=useState<Source>('X')
  const [edit,expand]=useState(false)
  const {slot,target}=destinations[dest]!
  const owner=source(s,slot)
  const lfo=owner?.maps?.[target]?.lfo
  const change=(change:(l:FmLfo)=>void,group?:string)=>commit(copy=>{
    const map=fmMap(source(copy,slot,true)!,target)
    change(map.lfo??=makeLfo())
  },group)
  const {map,neutral}=curve(s,dest,axis)
  const xy=(name:'modX'|'modY')=>({insert:c.insert,target:chTarget(c.id,name)})
  const {menu}=usePopup()
  const commitMap=(value?:number[],key?:string)=>commit(patch=>curve(patch,dest,axis).set(value),key)
  const both=(x:number,y:number,group=uid())=>{
    controls.change(xy('modX'),x,group)
    controls.change(xy('modY'),y,group)
  }
  const point=(e:PointerEvent<SVGSVGElement>)=>{
    if(e.button)return
    const rect=e.currentTarget.getBoundingClientRect()
    const group=uid()
    const position=(x:number,y:number)=>both(clamp((x-rect.left)/rect.width,0,1),clamp((rect.bottom-y)/rect.height,0,1),group)
    position(e.clientX,e.clientY)
    drag(e,(_,__,p)=>position(p.clientX,p.clientY))
  }
  const view=map??Array<number>(xyCount).fill(neutral)
  const paint=(e:PointerEvent<SVGSVGElement>)=>{
    if(e.button!==0&&e.button!==2)return
    const rect=e.currentTarget.getBoundingClientRect()
    const group=uid()
    const index=(x:number)=>Math.round((xyCount-1)*clamp((x-rect.left)/rect.width,0,1))
    const values=[...view]
    let old=index(e.clientX)
    const update=(x:number,y:number)=>{
      const i=index(x),target=e.button===2?neutral:clamp((rect.bottom-y)/rect.height,0,1)
      const start=values[old]!
      for(let j=Math.min(old,i);j<=Math.max(old,i);j++)values[j]=i===old?target:start+(target-start)*(j-old)/(i-old)
      old=i
      commitMap(values.slice(),group)
    }
    update(e.clientX,e.clientY)
    drag(e,(_,__,p)=>update(p.clientX,p.clientY))
  }
  const preset=(up:boolean)=>commitMap(Array.from({length:xyCount},(_,i)=>up?i/(xyCount-1):1-i/(xyCount-1)))
  const draw=(x:number,y:number)=>{
    const amount=axis==='X'?x:axis==='Y'?y:axis==='Vel'?100/128:.5
    const value=xyValue(map,amount,neutral)
    return <div className="dw-fm-xy-grid">
      <svg aria-label="Modulation pad" viewBox="0 0 100 100" preserveAspectRatio="none" onPointerDown={point}
        onDoubleClick={()=>both(.5,.5)} onContextMenu={e=>menu(e,[
          {text:'Center X and Y',run:()=>both(.5,.5)},
          {text:'Randomize position',run:()=>both(Math.random(),Math.random())},
        ])}>
        <path d={'M0 '+(1-y)*100+'h100M'+x*100+' 0v100'} stroke="currentColor" opacity=".6" vectorEffect="non-scaling-stroke"/>
        <circle cx={100*x} cy={100*(1-y)} r="3.5" fill="currentColor"/>
      </svg>
      <svg aria-label="Draw modulation curve" viewBox="0 0 100 100" preserveAspectRatio="none" onPointerDown={paint}>
        <path d={'M0 '+(100*(1-neutral))+'h100'} stroke="#839aa6" strokeDasharray="2 2" vectorEffect="non-scaling-stroke"/>
        <path d={'M'+view.map((v,i)=>i*100/(xyCount-1)+' '+(1-v)*100).join('L')} fill="none" stroke="currentColor" strokeWidth="2" vectorEffect="non-scaling-stroke"/>
        <path d={'M'+amount*100+' 0v100'} stroke="#a5e8dd" vectorEffect="non-scaling-stroke"/>
        <circle cx={100*amount} cy={100*(1-value)} r="2.5" fill="#fff"/>
      </svg>
      <div className="dw-fm-line">
        <ChannelKnob channel={c} controls={controls} lanes={lanes} title="Mod X" parameter="modX" size={19}/><span>X {percent(x)}</span>
        <ChannelKnob channel={c} controls={controls} lanes={lanes} title="Mod Y" parameter="modY" size={19}/><span>Y {percent(y)}</span>
      </div>
      <div className="dw-fm-line">
        <Tool title="Rising response" onClick={()=>preset(true)}><TrendingUp size={13}/></Tool>
        <Tool title="Falling response" onClick={()=>preset(false)}><TrendingDown size={13}/></Tool>
        <Tool title="Reset modulation curve" onClick={()=>commitMap()}><RotateCcw size={12}/></Tool>
        <span>{percent(value)}</span>
      </div>
    </div>
  }
  const dial=(id:number,label:string,format=percent)=>{
    const key=fmKey(id),t={target:chTarget(c.id,key),insert:c.insert}
    const f=fmKnobs.get(id)!
    return mixerLevel(fmPosition(s,id),lanes.find(l=>l.target===t.target),controls,value=>
      <div className="dw-fm-dial">
        <Knob title={f.name} size={24} value={value} reset={f.reset} step={.0001}
          set={(v,g)=>controls.change(t,v,g)} display={format} menu={e=>controls.menu(e,t)}/>
        <span>{label}</span><small>{format(value)}</small>
      </div>,t)
  }
  const address=fmArtStart(slot,target)
  if(edit&&lfo)return <FmArtEditor slots={[{name:'LFO depth',value:lfo.amount,initial:makeLfo().amount}]}
    close={()=>expand(false)}
    set={(_,e,g)=>change(n=>{n.amount=e??makeLfo().amount},g)}/>
  const art=owner&&fmTarget(owner,target)
  const row=(id:number)=>['A','D','S','R'].map((name,i)=>
    <div key={i}>{dial(id+i,name,v=>Math.round((2*v-(i===2?1:0))*100)+'%')}</div>)
  return <div className="dw-fm-xy">
    <div className="dw-fm-line">
      <select aria-label="Modulation target" value={dest} onChange={e=>to(Number(e.target.value))}>
        {destinations.map(({name},i)=><option key={i} value={i}>{name}</option>)}
      </select>
      <select aria-label="Modulation source" value={axis} onChange={e=>select(e.target.value as Source)}>
        <option value="X">Mod X</option><option value="Y">Mod Y</option>
        <option value="Key">Key</option><option value="Vel">Velocity</option>
        <option value="Uni">Unison</option><option value="LFO">LFO</option><option value="ADSR">ADSR</option>
      </select>
    </div>
    {axis==='ADSR'?<>
      <div className="dw-fm-timing">
        <div className="dw-fm-dials"><b>{slot<6?'Ops':'Filters'}</b>{row(slot<6?3:7)}</div>
        {art?<div className="dw-fm-dials"><b>Local</b>{row(address)}</div>:<small>Enable ENV on this destination for local controls.</small>}
      </div>
      <small>Relative time and hold level · next key</small>
    </>:axis==='LFO'?<>
      <div className="dw-fm-motion">
        <div className="dw-fm-line">
          <Tool title="Enable LFO" active={!!lfo} onClick={()=>commit(p=>{
            fmMap(source(p,slot,true)!,target).lfo=lfo?undefined:makeLfo()
          })}>{lfo?'On':'Off'}</Tool>
          <Tool title="Follow tempo" active={!!lfo?.sync} disabled={!lfo} onClick={()=>change(n=>{
            n.sync=!n.sync;n.amount.bpm=n.sync?controls.project?.bpm??120:undefined
          })}>Sync</Tool>
          <Tool title="Use song phase instead of retriggering" disabled={!lfo} active={!!lfo?.song}
            onClick={()=>change(n=>{n.song=!n.song})}>Song</Tool>
        </div>
        {lfo?<div className="dw-fm-lfo">
          <button type="button" onClick={()=>expand(true)} title="Edit LFO amount envelope"><FmEnvelopePlot env={lfo.amount}/></button>
          <div className="dw-fm-dials">
            {dial(address+4,'Rate',v=>+fmLfoRate(v).toFixed(2)+(lfo.sync?' /2b':' Hz'))}
            {dial(address+5,'Shape',v=>percent(2*v-1))}
            {dial(address+6,'Skew',v=>percent(2*v-1))}
            {dial(address+7,'Pulse',v=>percent(2*v-1))}
          </div>
        </div>:<small>Turn on the oscillator to add movement.</small>}
      </div>
      <small>{lfo?'Edit depth in the graph · 50% is flat':'Triangle · bipolar modulation'}</small>
    </>:<>
    {mixerLevel(c.modX??.5,lanes.find(l=>l.target===xy('modX').target),controls,x=>
      mixerLevel(c.modY??.5,lanes.find(l=>l.target===xy('modY').target),controls,y=>draw(x,y)))}
    <small>{map?'Drag to draw · right-drag to reset':'Flat response · draw a curve to assign '+axis}</small>
    </>}
  </div>
}
