import { useRef, useState, type PointerEvent } from 'react'
import { Link2, Link2Off, RotateCcw } from 'lucide-react'
import { portNames } from './ControllerLink'
import { drag, Knob, Light, percent, Tool, usePopup } from './controls'
import { noteName } from './editorsTimeline'
import type { MixerControls } from './MixerLevel'
import { clamp, uid, type Channel } from './model'
import type { Edit } from './project'
import type { Transport } from './session'
import { artOutputs, autoMap, modulationNames, newCurve, whiteKey, type Articulator, type EnvelopeController,
  type KeyController, type ModCurve, type NoteController, type NoteOutput } from './noteController'
import { envelopeMaps, envelopePreset, insertNode, keyboardPreset, keyMaps, removeNode, setArtValue } from './noteControlPresets'
import { noteProcessor } from './noteControlDsp'
import './noteController.css'

type Props={channel:Channel;edit:Edit;transport:Transport;controls:MixerControls}
type Patch<T>=(fn:(d:T)=>void,key?:string)=>void
type Details<T>={patch:T;change:Patch<T>;transport:Transport}
type KeyRange={low:number;high:number}
const keys=Array.from({length:128},(_,i)=>i)
const whites=keys.filter(whiteKey)
const left=(i:number)=>Math.floor(i/12)*7+([0,.68,1,1.68,2,3,3.68,4,4.68,5,5.68,6][i%12]??0)
const clamp01=(x:number)=>clamp(x,0,1)

function ControlKeys({range,select,pitch,zone,transport,compact=false}:{
  range:KeyRange;select:(n:number)=>void;pitch:number;zone:(low:number,high:number,key?:string)=>void;transport:Transport;compact?:boolean
}){
  const [octave,scroll]=useState(clamp(Math.floor(pitch/12)-(compact?1:2),0,compact?8:6))
  const keyWidth=100/(compact?19:34)
  const from=octave*7
  const visible=keys.filter(n=>left(n)>=from-.68&&left(n)<from+100/keyWidth)
  const button=(n:number)=>{
    const white=whiteKey(n)
    const trigger=(e:PointerEvent<HTMLButtonElement>)=>{
      if(e.button!==0)return
      e.preventDefault()
      const id='controller'+e.pointerId
      const r=e.currentTarget.getBoundingClientRect()
      select(n)
      transport.keyDown(id,n,clamp((e.clientY-r.top)/r.height,.15,1))
      drag(e,()=>{},()=>transport.keyUp(id))
    }
    return <button key={n} aria-label={'Controller key '+noteName(n)} title={noteName(n)}
      className={(white?'white':'black')+(n<range.low||n>range.high?' out':'')+(n===pitch?' chosen':'')}
      style={{left:(left(n)-from)*keyWidth+'%',width:keyWidth*(white?1:.64)+'%'}}
      onPointerDown={trigger} onClick={e=>{if(!e.detail)select(n)}}/>
  }
  return <div className="dw-nc-keys">
    <div title="Drag to set the key range · Right-click to reset" className="dw-nc-zone"
      onContextMenu={e=>{e.preventDefault();zone(0,127)}} onPointerDown={e=>{
        if(e.button!==0)return
        e.preventDefault()
        const bounds=e.currentTarget.getBoundingClientRect()
        const index=(x:number)=>clamp(Math.floor((x-bounds.left)/bounds.width*12/7*100/keyWidth)+octave*12,0,127)
        const origin=index(e.clientX),id=uid()
        const apply=(pos:number)=>zone(Math.min(origin,pos),Math.max(origin,pos),id)
        apply(origin)
        drag(e,(_,__,ev)=>apply(index(ev.clientX)))
      }}>
      <i style={{left:(left(range.low)-from)*keyWidth+'%',width:(left(Math.min(127,range.high))-left(range.low)+1)*keyWidth+'%'}}/>
      {whites.filter(n=>n%12===0).map(n=><span key={n} style={{left:(left(n)-from)*keyWidth+'%'}}>{noteName(n)}</span>)}
    </div>
    <div className="dw-nc-piano">{visible.map(button)}</div>
    <div className="dw-nc-scroll">
      <input type="range" aria-label="Scroll controller keyboard" min={0} max={compact?8:6} value={octave} onChange={e=>scroll(+e.target.value)}/>
      <span>{noteName(range.low)} – {noteName(Math.min(127,range.high))}</span>
    </div>
  </div>
}

function Keyboard({patch:p,change,transport}:Details<KeyController>){
  const [pitch,select]=useState(clamp(60,p.low,Math.min(127,p.high)))
  const [linked,link]=useState(p.attack===p.release)
  const {menu}=usePopup()
  const group=useRef<string|undefined>(undefined)
  const slide=(title:string,value:number,set:(v:number,key?:string)=>void,max=1)=><input type="range" aria-label={title} title={title+' · '+percent(value/max)}
    value={value} min={0} max={max} step={max===1?.001:1} onPointerDown={()=>group.current=uid()} onBlur={()=>group.current=undefined}
    onChange={e=>set(+e.target.value,group.current)}/>
  return <div className="dw-nc-keyboard">
    <div className="dw-nc-faders">
      <div className="dw-nc-map">
        <Light active={p.off} title="Enable note off value" onClick={()=>change(d=>d.off=!d.off)}/>
        <span>Note off value</span>
        {slide('Note off value',p.offValue,(x,g)=>change(d=>{d.offValue=x;d.off=true},g))}
        <output>{percent(p.offValue)}</output>
        <Tool title="Auto map" onClick={e=>menu(e,(['all','white','black','reverse','flat'] as const).map((mode,i)=>({
          text:['White and black keys','White keys','Black keys','Reverse','Reset all to 50%'][i]!,
          run:()=>change(d=>autoMap(d,mode)),
        })))}>Auto map ▸</Tool>
        <span>Value</span>
        {slide('Note value',p.values[pitch]!, (x,g)=>change(d=>d.values[pitch]=x,g))}
        <output>{percent(p.values[pitch]!)}</output>
        <span>for</span>
        <select aria-label="Selected note" value={pitch} onChange={e=>select(+e.target.value)}>
          {keys.map(n=><option key={n} value={n}>{noteName(n)}</option>)}
        </select>
      </div>
      <div className="dw-nc-smoothing">
        <span>Smoothing</span>
        <Tool title="Link smoothing" active={linked} onClick={()=>{if(!linked)change(d=>d.release=d.attack);link(!linked)}}>
          {linked?<Link2 size={14}/>:<Link2Off size={14}/>}
        </Tool>
        {(['attack','release'] as const).map(key=><label key={key}>
          {key==='attack'?'Attack':'Release'}
          {slide('Smooth '+key,p[key],(v,g)=>change(d=>{d[key]=v;if(linked)d.attack=d.release=v},g),256)}
        </label>)}
      </div>
    </div>
    <ControlKeys range={p} pitch={pitch} transport={transport} select={select}
      zone={(low,high,g)=>change(d=>{d.low=low;d.high=high},g)}/>
  </div>
}

function CurveEditor({curve:c,change,index,patch}:{curve:ModCurve;change:Patch<ModCurve>;index:number;patch:EnvelopeController}){
  const {menu}=usePopup()
  const right=Math.max(index>1?1:2.5,c.points.at(-1)!.x)
  const w=500,h=140
  const x=(n:number)=>n/right*w
  const y=(n:number)=>(1-n)*h
  const read=noteProcessor(patch,44100).map
  const path=Array.from({length:251},(_,i)=>i*2+','+y(read(c,i/250*right)).toFixed(2)).join(' ')
  function add(e:PointerEvent<SVGSVGElement>){
    if((e.target as Element).closest('[data-handle]')||![0,2].includes(e.button))return
    e.preventDefault()
    const b=e.currentTarget.getBoundingClientRect()
    const px=clamp01((e.clientX-b.left)/b.width)*right
    const py=clamp01(1-(e.clientY-b.top)/b.height)
    change(d=>insertNode(d,px,py))
  }
  function shift(e:PointerEvent<SVGCircleElement>,i:number,tension=false){
    if(e.button!==0)return
    e.preventDefault()
    const b=e.currentTarget.ownerSVGElement!.getBoundingClientRect()
    const group=uid(),a=c.points[i]!
    const fixed=!i||index>=2&&i===c.points.length-1
    const prev=c.points[i-1]?.x??0,next=c.points[i+1]?.x??(index>=2?1:1e6)
    drag(e,(dx,dy,ev)=>{
      const delta=dy/b.height
      change(d=>{
        const p=d.points[i]
        if(!p)return
        if(tension){
          p.tension=clamp(a.tension+delta*1.3*(c.points[i-1]!.y>a.y?1:-1),-1,1)
          p.flags=0x1000000
          return
        }
        p.y=ev.ctrlKey?a.y:clamp01(a.y-delta)
        if(fixed||ev.shiftKey)return
        const time=a.x+dx/b.width*right
        p.x=clamp(ev.altKey?time:Math.round(time*96)/96,prev,next)
      },group)
    })
  }
  return <svg className="dw-nc-graph" viewBox="0 0 500 140" preserveAspectRatio="none" aria-label={modulationNames[index]+' curve'}
    onPointerDown={add} onContextMenu={e=>e.preventDefault()}>
    {Array.from({length:19},(_,i)=><path key={i} d={'M'+(i+1)*25+' 0v140'} stroke={i%4===3?'#202b3a':'#303b4c'}/>)}
    {Array.from({length:7},(_,i)=><path key={i} d={'M0 '+(i+1)*17.5+'h500'} stroke={i===3?'#212a3b':'#323e4d'}/>)}
    <polygon points={'0,140 '+path+' 500,140'} fill="#e37b6624"/>
    <polyline points={path} fill="none" stroke="#ff6c4c" strokeWidth="2"/>
    {c.points.map((a,i)=>{
      const prev=c.points[i-1]
      const marker=!index?['D','L','S'].filter((_,j)=>c.options[j+2]===i).join(''):''
      const midpoint=prev?(prev.x+a.x)/2:0
      const fixed=i===0||index>1&&i===c.points.length-1
      return <g key={i}>
        {marker&&<><path d={'M'+x(a.x)+' 0v140'} stroke="#bcc1d797"/>
          <text x={clamp(x(a.x)+3,4,482)} y={135} fill="#d7dce2">{marker}</text></>}
        {prev&&a.x>prev.x&&<circle data-handle="tension" role="slider" aria-label={'Curve tension '+i} aria-valuenow={a.tension}
          cx={x(midpoint)} cy={y(read(c,midpoint))} r={3.6} fill="#39404e" stroke="#ff7850" className="bend"
          onPointerDown={e=>shift(e,i,true)} onContextMenu={e=>{e.stopPropagation();e.preventDefault();change(d=>d.points[i]!.tension=0)}}>
          <title>Drag to adjust tension · Right-click to reset</title></circle>}
        <circle data-handle="point" aria-label={'Point '+(i+1)} cx={clamp(x(a.x),3,w-3)} cy={clamp(y(a.y),3,h-3)}
          r={4.5} stroke="#efac50" fill="#242b36" onPointerDown={e=>shift(e,i)}
          onContextMenu={e=>{
            if(e.altKey&&!fixed){change(d=>removeNode(d,i));return}
            menu(e,[
              {text:'Delete point',disabled:fixed,run:()=>change(d=>removeNode(d,i))},
              {text:'Linear',checked:a.tension===0,run:()=>change(d=>d.points[i]!.tension=0)},
              {text:'Fast',checked:a.tension>0,run:()=>change(d=>d.points[i]!.tension=.2)},
              {text:'Slow',checked:a.tension<0,run:()=>change(d=>d.points[i]!.tension=-.2)},
              ...(!index?['Decay','Loop start','Sustain'].map((text,j)=>({
                text,checked:c.options[j+2]===i,run:()=>change(d=>d.options[j+2]=d.options[j+2]===i?-1:i),
              })):[]),
            ])
          }}>
          <title>{'Point '+(i+1)+' · '+a.x.toFixed(3)+' / '+percent(a.y)}</title>
        </circle>
      </g>
    })}
  </svg>
}

function Envelope({patch:p,change,transport,part,selectPart}:Details<EnvelopeController>&{part:number;selectPart:(i:number)=>void}){
  const [pitch,select]=useState(60)
  const index=clamp(p.view[1]!,0,6)
  const a=p.parts[part]!,c=a.curves[index]!
  const update:Patch<Articulator>=(fn,g)=>change(d=>fn(d.parts[part]!),g)
  const curve:Patch<ModCurve>=(fn,g)=>update(d=>fn(d.curves[index]!),g)
  const choose=(i:number)=>change(d=>{d.view[1]=i;d.view[3]=i})
  const control=(name:string,i:number,size=21,min=0,max=256,initial=128)=>
    <label key={name}><Knob title={name} size={size} value={a.values[i]!} min={min} max={max} reset={initial} step={1}
      display={v=>percent(v/max)} set={(v,g)=>update(d=>setArtValue(d,i,v),g)}/>{name}</label>
  return <div className="dw-nc-envelope">
    <div className="dw-nc-head">
      <div className="dw-nc-xy" role="application" aria-label="Controller XY pad" onPointerDown={e=>{
        const b=e.currentTarget.getBoundingClientRect(),id=uid()
        const apply=(x:number,y:number)=>change(d=>{d.x=clamp01((x-b.left)/b.width);d.y=clamp01(1-(y-b.top)/b.height)},id)
        apply(e.clientX,e.clientY)
        drag(e,(_,__,ev)=>apply(ev.clientX,ev.clientY))
      }}><i style={{left:100*p.x+'%',bottom:100*p.y+'%'}}/></div>
      <div className="dw-nc-parts">{artOutputs.map((k,i)=><button title={portNames[k]} aria-pressed={i===part} key={k}
        aria-label={portNames[k]} onClick={()=>selectPart(i)}>{i+1}</button>)}</div>
      <div className="dw-nc-knobs">
        <div>
          <Tool title="Bipolar sum or unipolar product" active={a.bipolar} onClick={()=>update(d=>{
            const old=d.bipolar?.5:1
            d.bipolar=!d.bipolar
            for(const curve of d.curves.slice(2))if(curve.points.every(pt=>pt.y===old))curve.points.forEach(pt=>pt.y=d.bipolar?.5:1)
          })}>{a.bipolar?'±':'×'}</Tool>
          {control('Base',0,28)}{control('Env',1,23,0,256,256)}{control('LFO',2,23)}
        </div>
        <select aria-label="Controller modulation" value={index} className="dw-field" onChange={e=>choose(+e.target.value)}>
          {modulationNames.map((name,i)=><option key={name} value={i}>{name}</option>)}
        </select>
      </div>
      <ControlKeys compact range={a} select={select} pitch={pitch} transport={transport}
        zone={(low,high,g)=>update(d=>{d.low=low;d.high=high},g)}/>
    </div>
    <CurveEditor curve={c} index={index} change={curve} patch={p}/>
    <div className="dw-nc-options">
      {index<2&&<>
        <Light title={'Activate '+modulationNames[index]} active={!!c.options[1]} onClick={()=>curve(d=>d.options[1]=d.options[1]?0:-1)}/>
        {index===0?<>{control('ATT',3,18)}{control('DEC',4,18)}{control('SUS',5,18,-128,128,0)}{control('REL',6,18)}</>:control('Speed',7,19,0,65536,40898)}
        <Tool title="Envelope tempo sync" active={!!(c.options[0]!&1)} onClick={()=>curve(d=>d.options[0]=d.options[0]!^1)}>Tempo</Tool>
        {index===1&&<Tool title="Global LFO phase" active={!!(c.options[0]!&2)} onClick={()=>curve(d=>d.options[0]=d.options[0]!^2)}>Global</Tool>}
      </>}
      <Tool title="Initialize without notes" active={!!(p.view[2]!&4)} onClick={()=>change(d=>d.view[2]=d.view[2]!^4)}>Init</Tool>
      <span/>
      <Tool title="Reset modulation curve" onClick={()=>update(d=>{
        d.curves[index]=newCurve(index,d.bipolar)
        if(index===0)d.values.splice(3,4,...d.curves[0]!.knobs)
        if(index===1)d.values.splice(7,4,...d.curves[1]!.knobs.slice(0,4))
      })}><RotateCcw size={13}/></Tool>
    </div>
  </div>
}

export function NoteControllerPanel({channel:c,edit,transport,controls}:Props){
  const p=c.controller!
  const [part,selectPart]=useState(0)
  const change:Patch<NoteController>=(fn,g)=>edit(d=>{
    const patch=d.channels.find(x=>x.id===c.id)?.controller
    if(patch?.kind===p.kind)fn(patch)
  },g)
  const port=(output:NoteOutput)=>{
    const linked=controls.project?.controllers?.filter(t=>t.channel===c.id&&t.output===output).length??0
    return <Tool key={output} title={'Link '+portNames[output]+' to parameter'} active={!!linked}
      onClick={()=>controls.internal?.({from:{source:0,slot:0,channel:c.id,output}})}>
      <Link2 size={13}/>{portNames[output]}{linked?' · '+linked:''}
    </Tool>
  }
  const keyboard=p.kind==='keyctrl'
  return <div className="dw-nc">
    <header>
      <b>{keyboard?'Keyboard':'Envelope'} Controller</b>
      <select className="dw-field" aria-label="Controller preset" value="" onChange={e=>{
        const fresh=keyboard?keyboardPreset(+e.target.value):envelopePreset(+e.target.value)
        change(d=>Object.assign(d,fresh))
        selectPart(0)
      }}>
        <option value="" disabled>Presets</option>
        {(keyboard?keyMaps:envelopeMaps).map((n,i)=><option key={i} value={i}>{n}</option>)}
      </select>
      <span/>
      {keyboard?<>{port('note')}{port('velocity')}</>:port(artOutputs[part]!)}
    </header>
    {keyboard?<Keyboard patch={p} change={change as Patch<KeyController>} transport={transport}/>:
      <Envelope patch={p} change={change as Patch<EnvelopeController>} transport={transport} part={part} selectPart={selectPart}/>}
  </div>
}
