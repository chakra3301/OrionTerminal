import { useState, type MouseEvent, type PointerEvent, type ReactNode } from 'react'
import { ChevronLeft, ChevronRight, Save, Trash2, Volume2 } from 'lucide-react'
import { chTarget, matches } from './automation'
import { mixerLevel, type MixerControls } from './MixerLevel'
import { clamp, uid, type Automation, type Channel } from './model'
import { defaultMini, miniLabel, miniModes, miniNames, miniWaves } from './mini'
import { miniFactory, miniPresetKey, miniPresets, type MiniPreset } from './miniPresets'
import { drag, Knob, Tool, usePopup } from './controls'
import type { Edit } from './project'
import './mini.css'

type Props={
  channel:Channel; controls:MixerControls; lanes:Automation[]; edit:Edit
  preview:(ch:Channel)=>void
}
const pages=['Oscillator','Osc Env','Filter','Filter Env','LFO','Effects']
const switches=[28,33,37,25]
const choices=[['Filter','LFO'],['Sine','Saw','Square'],['Filter','Frequency','Osc. modifier']]
type Set=(value:number,group?:string)=>void
type Menu=(e:MouseEvent)=>void

function custom(){
  try{return miniPresets(localStorage.getItem(miniPresetKey))}
  catch{return []}
}
function bars(i:number,v:number,set:Set,menu:Menu,label:string) {
  const name='MiniSynth '+miniNames[i]
  const change=(e:PointerEvent)=>{
    if(e.button!==0)return
    const key=uid()
    const box=e.currentTarget.getBoundingClientRect()
    const write=(y:number)=>set(clamp((box.bottom-12-y)/(box.height-24),0,1),key)
    write(e.clientY)
    drag(e,(_x,_y,event)=>write(event.clientY))
  }
  return <div className="dw-ms-fader" key={i}><span>{label}</span>
    <button role="slider" aria-label={name} aria-valuemin={0} aria-valuemax={1} aria-valuenow={v}
      aria-valuetext={miniLabel(i,v)} aria-orientation="vertical" onPointerDown={change} onContextMenu={menu}
      onDoubleClick={()=>set(defaultMini[i]!)} title={name}
      onKeyDown={e=>{
        if(e.key==='Home')set(defaultMini[i]!)
        else if(e.key==='ArrowUp'||e.key==='ArrowDown')set(clamp(v+(e.key==='ArrowUp'?.01:-.01),0,1))
        else return
        e.stopPropagation()
        e.preventDefault()
      }}>
      <i><b style={{bottom:v*100+'%'}}/></i>
    </button>
    <output>{miniLabel(i,v)}</output>
  </div>
}

function FilterPad({x,y,X,Y,menu}:{x:number;y:number;X:Set;Y:Set;menu:(e:MouseEvent)=>void}) {
  const draw=(e:PointerEvent)=>{
    if(e.button!==0)return
    const group=uid()
    const b=e.currentTarget.getBoundingClientRect()
    const move=(px:number,py:number)=>{
      X(clamp((px-b.left-12)/(b.width-24),0,1),group)
      Y(clamp(1-(py-b.top-12)/(b.height-24),0,1),group)
    }
    move(e.clientX,e.clientY)
    drag(e,(_x,_y,event)=>move(event.clientX,event.clientY))
  }
  return <button className="dw-ms-pad" title={'Cutoff '+miniLabel(8,x)+' · Resonance '+miniLabel(9,y)}
    onPointerDown={draw} onDoubleClick={()=>{const group=uid();X(1,group);Y(0,group)}} onContextMenu={menu}
    aria-label="MiniSynth filter XY pad" onKeyDown={e=>{
      if(e.key==='ArrowLeft'||e.key==='ArrowRight')X(clamp(x+(e.key==='ArrowRight'?.01:-.01),0,1))
      else if(e.key==='ArrowUp'||e.key==='ArrowDown')Y(clamp(y+(e.key==='ArrowUp'?.01:-.01),0,1))
      else return
      e.preventDefault()
      e.stopPropagation()
    }}>
    <span>Resonance</span><span>Cutoff</span>
    <i><b style={{left:x*100+'%',bottom:y*100+'%'}}/></i>
  </button>
}

export function MiniPanel({channel:c,controls,lanes,edit,preview}:Props) {
  const [page,show]=useState(0)
  const [fx,effect]=useState(0)
  const [user,changeUser]=useState(custom)
  const {rename,message,menu}=usePopup()
  const values=c.mini??defaultMini
  const library=[...miniFactory,...user]
  const active=library.findIndex(row=>row.values.every((x,i)=>Math.abs(x-values[i]!)<1e-6))
  const mine=active>=miniFactory.length?library[active]:undefined
  const choose=(index:number)=>{
    const item=library[index]
    if(!item)return
    edit(p=>{
      const ch=p.channels.find(ch=>ch.id===c.id)
      if(ch)ch.mini=item.values.slice()
    })
    preview({...c,mini:item.values})
  }
  const save=(items:MiniPreset[])=>{
    try{
      if(items.length>96)throw new Error('The preset list holds 96 custom sounds. Remove an unused preset first.')
      localStorage.setItem(miniPresetKey,JSON.stringify(items))
      window.dispatchEvent(new Event('orion:daw-presets'))
      changeUser(items)
    }catch(e){message('Could not save MiniSynth presets',String(e))}
  }
  const control=(i:number,draw:(v:number,set:Set,menu:Menu)=>ReactNode)=>{
    const param=chTarget(c.id,i===43?'wheel':`mini${i}`)
    const t={insert:c.insert,target:param}
    const initial=i===43?c.wheel??0:values[i]!
    return mixerLevel(initial,lanes.find(a=>matches(a,t)),controls,
      v=>draw(v,(x,g)=>controls.change(t,x,g),e=>controls.menu(e,t)))
  }
  const dial=(i:number,label:string,size=35)=>control(i,(v,set,context)=>
    <label className="dw-ms-dial">
      {label&&<span>{label}</span>}
      <Knob title={'MiniSynth '+(miniNames[i]??'Modulation wheel')} size={size} value={v} set={set} menu={context}
        step={i===1?1/24:.001} reset={defaultMini[i]??0} display={x=>miniLabel(i,x)}/>
      <output>{miniLabel(i,v)}</output>
    </label>)
  const slider=(i:number,label=miniNames[i]!)=>control(i,(v,set,context)=>bars(i,v,set,context,label))
  const options=(i:number,items:string[])=>control(i,(v,set,context)=>
    <div className="dw-ms-radios" onContextMenu={context} role="group" aria-label={'MiniSynth '+miniNames[i]}>
      {items.map((name,k)=><button key={name} aria-pressed={k===Math.round(v*(items.length-1))} onClick={()=>set(k/(items.length-1))}>
        <i/>{name}</button>)}
    </div>)
  const env=page===3?12:21
  const selectFx=switches[fx]!
  return <div className="dw-ms">
    <div className="dw-ms-bar">
      <b>MiniSynth</b>
      <Tool title="Previous MiniSynth preset" onClick={()=>choose((Math.max(0,active)-1+library.length)%library.length)}><ChevronLeft size={14}/></Tool>
      <select aria-label="MiniSynth preset" value={active} onChange={e=>choose(+e.target.value)}>
        {active<0&&<option value={-1}>Edited patch</option>}
        {library.map((row,i)=><option key={i} value={i}>{i>=miniFactory.length?'★ ':''}{row.name}</option>)}
      </select>
      <Tool title="Next MiniSynth preset" onClick={()=>choose((active+1)%library.length)}><ChevronRight size={14}/></Tool>
      <Tool title="Save MiniSynth preset" onClick={()=>rename({title:'Save MiniSynth preset',value:mine?.name??'',
        save:name=>save([...user.filter(r=>r.name!==name),{name:name.slice(0,120),values:values.slice()}])})}><Save size={13}/></Tool>
      {mine&&<Tool title="Delete MiniSynth preset" onClick={e=>menu(e,[{text:'Delete '+mine.name,run:()=>save(user.filter(r=>r!==mine))}])}><Trash2 size={13}/></Tool>}
      <Tool title="Preview MiniSynth" onClick={()=>preview(c)}><Volume2 size={14}/></Tool>
    </div>
    <div className="dw-ms-tabs">{pages.map((text,i)=><button key={text} aria-pressed={page===i} onClick={()=>show(i)}>{text}</button>)}</div>
    {page===0?<div className="dw-ms-page dw-ms-osc">
      <fieldset><legend>Waveform</legend>
        {control(5,(v,set,context)=><select aria-label="MiniSynth waveform" onContextMenu={context} value={Math.round(v*9)}
          onChange={e=>set(+e.target.value/9)}>{miniWaves.map((name,i)=><option key={i} value={i}>{name}</option>)}</select>)}
        {dial(1,'Transpose')}{dial(6,'Modifier')}{dial(7,'Noise')}
      </fieldset>
      <fieldset><legend>Voice mode</legend>{options(0,miniModes)}{dial(2,'Slide time')}</fieldset>
      <fieldset><legend>Mod wheel</legend>{options(3,choices[0]!)}
        <div className="dw-ms-pair">{dial(4,'Amount',30)}{dial(43,'Wheel',30)}</div>
      </fieldset>
    </div>:page===1||page===3?<div className="dw-ms-page">
      {slider(env,'Attack')}{slider(env+1,'Decay')}{slider(env+2,'Sustain')}{slider(env+3,'Release')}
      {page===3&&dial(16,'Amount',42)}
    </div>:page===2?<div className="dw-ms-page dw-ms-filter">
      {control(8,(x,X,context)=>control(9,(y,Y)=><FilterPad x={x} y={y} X={X} Y={Y} menu={context}/>))}
      <fieldset><legend>Filter tracking</legend>
        <div className="dw-ms-pair">{dial(10,'Keyboard')}{dial(11,'Velocity')}</div>
        <div className="dw-ms-pair">{dial(8,'Cutoff')}{dial(9,'Resonance')}</div>
      </fieldset>
    </div>:page===4?<div className="dw-ms-page dw-ms-lfo">
      <fieldset><legend>Shape</legend>{options(17,choices[1]!)}</fieldset>
      <fieldset><legend>Rate</legend>{dial(19,'',41)}</fieldset>
      <fieldset><legend>Destination</legend>{options(18,choices[2]!)}</fieldset>
      <fieldset><legend>Amount</legend>{dial(20,'',41)}</fieldset>
    </div>:<div className="dw-ms-page dw-ms-fx">
      <div className="dw-ms-switch">
        <span>{miniNames[selectFx]}</span>
        {control(selectFx,(v,set,context)=><button title={'Enable '+miniNames[selectFx]} onContextMenu={context}
          aria-pressed={v>=.5} onClick={()=>set(v>=.5?0:1)}>{v>=.5?'ON':'OFF'}</button>)}
        {fx===0&&dial(29,'Time')}
        {fx===2&&dial(42,'Frequency')}
      </div>
      {fx===0?<>{slider(30)}{slider(31,'Filter')}{slider(32,'Mix')}</>:
        fx===1?<>{slider(34,'Rate')}{slider(35,'Mod')}{slider(36,'Mix')}</>:
        fx===2?<>{slider(38,'Speed')}{slider(39,'Width')}{slider(40,'Feedback')}{slider(41,'Mix')}</>:
        <>{slider(26)}{slider(27)}</>}
      <div className="dw-ms-fx-tabs">
        {switches.map((id,i)=><button key={id} onClick={()=>effect(i)} aria-pressed={i===fx}>
          <i data-on={values[id]!>=.5}/>{miniNames[id]}</button>)}
      </div>
    </div>}
  </div>
}
