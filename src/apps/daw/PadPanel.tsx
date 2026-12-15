import { useEffect, useRef, useState, type CSSProperties, type MouseEvent, type PointerEvent } from 'react'
import { Crosshair, Gamepad2, Link2, Settings2 } from 'lucide-react'
import { fxTarget } from './automation'
import { Knob, Light, Tool, usePopup } from './controls'
import { AutomateEffect, type MixerControls } from './MixerLevel'
import { approachPad, isPad, newXY, newXYZ, padPorts, padSpecs, straightMap, type PadAxis, type PadKind, type PadState, type XYZ } from './controllerPad'
import { controlShape } from './controllerMath'
import { format, settings } from './fx'
import { WaveMap } from './fxShapePanel'
import { padMotion, padTables } from './padMotion'
import type { Monitor } from './fxDisplay'
import { clamp, uid, type Automation, type Effect } from './model'
import './padPanel.css'

type Props=Monitor&{
  fx:Effect;patch:(values:Partial<Effect>,group?:string)=>void;controls?:MixerControls;lanes?:Automation[];bpm:number
}
type Position={x:number;y:number;z:number}
const limit=(n:number)=>clamp(n,0,1)
const pct=(v:number)=>+(100*v).toFixed(1)+'%'
const coords=['Coordinates','Input mapping','Output mapping']
const defaultXY=newXY(),defaultXYZ=newXYZ()
const pos=(v:Position)=>({left:pct(v.x),top:pct(1-v.y),'--depth':v.z} as CSSProperties)

function Mapping({pad,index,set}:{pad:XYZ;index:number;set:(p:XYZ,group?:string)=>void}){
  const m=pad.maps[index]!
  const fx:Effect={type:'waveshaper',mix:1,amount:.5,enabled:true,params:{bipolar:0},
    curve:m.points.map(({x,y,tension,flags})=>({x,y,tension,shape:flags&255}))}
  return <WaveMap fx={fx} patch={({curve},g)=>{
    if(!curve)return
    const points=curve.map(({x,y,tension,shape},i)=>{
      const old=m.points[i]
      const flags=!i?0:old&&old.tension===tension&&(old.flags&255)===shape?old.flags:
        tension===0?0x2000000|shape:((tension<0?-1:1)<<24)|shape
      return {x,y,tension,flags}
    })
    set({...pad,maps:pad.maps.map((v,j)=>j===index?{...v,points}:v)},g)
  }}/>
}

function GamepadInput({pad,change,start}:{start:number[];pad:Extract<PadState,{kind:'xyctrl'}>;change:(v:Partial<Position>,group:string)=>void}){
  const latest=useRef({pad,change})
  latest.current={pad,change}
  const status=useRef<HTMLSpanElement>(null)
  useEffect(()=>{
    const group=uid()
    const last=start.slice()
    let frame=0,next=0,previous=0
    const read=(time:number)=>{
      frame=requestAnimationFrame(read)
      if(time<next||document.visibilityState==='hidden')return
      next=time+32
      const {pad,change}=latest.current
      let controller:Gamepad|null=null
      try{controller=navigator.getGamepads?.()[pad.device]??null}catch{/* may require a focused page */}
      if(status.current)status.current.textContent=controller?'Live':'Waiting'
      if(!controller){previous=0;return}
      const delta=previous?time-previous:32
      previous=time
      const v:Partial<Position>={}
      for(let i=0;i<2;i++){
        const axis=pad.axes[i*2]!,inverse=!!pad.axes[i*2+1]
        const raw=controller.axes[axis]??(controller.buttons[axis]?controller.buttons[axis]!.value*2-1:undefined)
        if(raw===undefined)continue
        const target=limit(.5+.5*raw*(inverse!==(i===1)?-1:1))
        if(Math.abs(last[i]!-target)<1/512)continue
        const value=approachPad(last[i]!,target,delta,pad.axes[4]!/100)
        last[i]=value
        v[i?'y':'x']=value
      }
      if(v.x!==undefined||v.y!==undefined)change(v,group)
    }
    frame=requestAnimationFrame(read)
    return ()=>cancelAnimationFrame(frame)
  },[])
  return <span className="dw-pad-device" ref={status}>Waiting</span>
}

function PadField({fx,move,bpm,audio,insert=0,slot=0,relative,tint}:Props&{
  move:(values:Partial<Position>,group?:string)=>void;relative:boolean;tint:number
}){
  const kind=fx.type as PadKind
  const xyz=kind==='xyzctrl'
  const axisList=padPorts(kind)
  const read=settings(fx)
  const aim={x:read('x'),y:read('y'),z:xyz?read('z'):.5}
  const screen=useRef<HTMLDivElement>(null)
  const active=useRef<HTMLDivElement>(null)
  const fingertips=useRef(new Map<number,{x:number;y:number}>())
  const gesture=useRef({x:0,y:0,at:aim,pinch:0,relative:false,group:''})
  const latest=useRef({fx,move,bpm,aim,audio,insert,slot})
  latest.current={fx,move,bpm,aim,audio,insert,slot}
  const values=useRef<HTMLDivElement>(null)
  const center=()=>move({x:.5,y:.5,...xyz?{z:.5}:{}},uid())
  useEffect(()=>{
    const element=screen.current!
    const wheel=(event:WheelEvent)=>{
      if(!xyz)return
      event.preventDefault()
      event.stopPropagation()
      const {aim,move}=latest.current
      move({z:limit(aim.z-Math.sign(event.deltaY)*(event.shiftKey?.005:.03))},'pad-wheel-'+insert+'-'+slot)
    }
    element.addEventListener('wheel',wheel,{passive:false})
    const motion=padMotion(kind,240)
    let frame=0,now=0,state='',last:Effect|undefined
    const params:Record<string,Float32Array>={}
    const axes=padPorts(kind)
    const draw=(time:number)=>{
      frame=requestAnimationFrame(draw)
      if(now&&time-now<16)return
      const {fx,bpm,audio,insert,slot}=latest.current
      if(fx!==last||params.tempo?.[0]!==bpm){
        last=fx
        const fn=settings(fx)
        params.tempo=Float32Array.of(bpm)
        for(const k of Object.keys(padSpecs[kind]))params[k]=Float32Array.of(fn(k))
        const key=fx.pad?.kind==='xyzctrl'?JSON.stringify(fx.pad.maps):''
        if(state!==key){motion.setMaps(padTables(fx.pad));state=key}
        motion.update(params)
      }
      const n=clamp(Math.round((time-now)*.24),1,24)
      now=time
      for(let i=1;i<n;i++)motion.frame()
      const out=motion.frame()
      const level=axes.map((k,i)=>audio?.monitoring()?audio.controller(insert,slot,k)??out[i]!:out[i]!)
      if(active.current){
        active.current.style.left=pct(limit(level[0]!))
        active.current.style.top=pct(1-limit(level[1]!))
        active.current.style.setProperty('--depth',String(limit(level[2]??.5)))
      }
      for(const [i,v]of level.entries()){
        const bar=values.current?.children[i] as HTMLDivElement|undefined
        if(bar)bar.style.setProperty('--level',pct(limit(v)))
      }
    }
    frame=requestAnimationFrame(draw)
    return ()=>{element.removeEventListener('wheel',wheel);cancelAnimationFrame(frame)}
  },[kind,xyz,insert,slot])
  function input(e:PointerEvent<HTMLDivElement>,start=false){
    if(!start&&!fingertips.current.has(e.pointerId))return
    const rect=e.currentTarget.getBoundingClientRect()
    const x=(e.clientX-rect.left)/rect.width
    const y=1-(e.clientY-rect.top)/rect.height
    if(start)e.currentTarget.setPointerCapture(e.pointerId)
    fingertips.current.set(e.pointerId,{x,y})
    const [a,b]=[...fingertips.current.values()]
    if(!a)return
    const pinch=b&&xyz?Math.hypot(b.x-a.x,b.y-a.y):0
    if(start)gesture.current={x,y,at:aim,pinch,relative:xyz&&relative!==(e.button===2),group:b?gesture.current.group:uid()}
    const g=gesture.current
    if(b&&xyz){
      move({z:limit(g.at.z+pinch-g.pinch)},g.group)
      return
    }
    move(g.relative?{x:limit(g.at.x+x-g.x),y:limit(g.at.y+y-g.y)}:{x:limit(x),y:limit(y)},g.group)
  }
  const background=fx.pad?.kind==='xyctrl'?fx.pad.background:'Default'
  return <div className="dw-pad-screen" style={{'--tint':tint} as CSSProperties}>
    <div ref={screen} className="dw-pad-field" data-grid={background} role="group" aria-label={xyz?'X-Y-Z pad':'X-Y pad'}
      tabIndex={0} title={xyz?'Drag X and Y · wheel or pinch for Z · double-click to center':'Drag to move · double-click to center'}
      onPointerDown={e=>{e.preventDefault();e.currentTarget.focus();input(e,true)}} onPointerMove={e=>input(e)}
      onLostPointerCapture={e=>{
        fingertips.current.delete(e.pointerId)
        const [a]=fingertips.current.values()
        if(a)gesture.current={...gesture.current,...a,relative:true,at:latest.current.aim}
      }}
      onDoubleClick={center} onContextMenu={e=>e.preventDefault()} onKeyDown={e=>{
        const delta=e.shiftKey?.001:.01
        if(e.key==='Home')center()
        else if(e.key==='ArrowLeft'||e.key==='ArrowRight')move({x:limit(aim.x+(e.key==='ArrowLeft'?-delta:delta))})
        else if(e.key==='ArrowUp'||e.key==='ArrowDown')move({y:limit(aim.y+(e.key==='ArrowDown'?-delta:delta))})
        else if(xyz&&(e.key==='PageUp'||e.key==='PageDown'))move({z:limit(aim.z+(e.key==='PageDown'?-delta:delta))})
        else return
        e.stopPropagation();e.preventDefault()
      }}>
      {xyz?<svg aria-hidden="true" viewBox="0 0 400 270" preserveAspectRatio="none">
        <path d="M0 0L65 43H335L400 0M335 43V227L400 270M335 227H65V43M65 227L0 270M200 0V270M0 135H400"/>
      </svg>:<em>X-Y Controller</em>}
      <div className="dw-pad-goal" style={pos(aim)}/>
      <div className="dw-pad-head" ref={active} style={pos(aim)}><i/></div>
    </div>
    <div className="dw-pad-levels" ref={values}>{axisList.map(k=><div key={k}><b>{k}</b><i/></div>)}</div>
  </div>
}


export function PadPanel(props:Props) {
  const {fx,patch,insert=0,slot=0,controls,lanes}=props
  const {menu}=usePopup()
  const xyz=fx.type==='xyzctrl'
  const [axis,select]=useState<PadAxis>(fx.pad?.kind==='xyctrl'&&fx.pad.selected?'y':'x')
  const [page,display]=useState(0)
  const [expanded,expand]=useState(true)
  const [touch,perform]=useState(false)
  const [square,squareMode]=useState(false)
  const [joystick,connect]=useState(false)
  if(!isPad(fx.type))return null
  const type=fx.type
  const ports=padPorts(type)
  const xy=fx.pad?.kind==='xyctrl'?fx.pad:defaultXY
  const space=fx.pad?.kind==='xyzctrl'?fx.pad:defaultXYZ
  const index=ports.indexOf(axis)*2+page-1
  const read=settings(fx)
  const set=(pad:PadState,g?:string)=>patch({pad},g)
  function move(v:Partial<Position>,g=uid()){
    if(controls){
      for(const [k,value]of Object.entries(v))controls.change({insert,target:fxTarget(slot,type,k)},value,g)
    }else patch({params:{...fx.params,...v}},g)
  }
  const choose=(k:PadAxis)=>{
    select(k)
    if(!xyz)set({...xy,selected:Number(k==='y')})
  }
  const dial=(key:string,name:string,range=false)=>{
    const c=padSpecs[type][key]!
    function draw(value:number,apply:(value:number,group?:string)=>void,context?:(e:MouseEvent)=>void){
      const label=c.name
      if(range)return <label className="dw-pad-range" key={key}>
        <span>{name}</span><input aria-label={label} type="range" min={0} max={1} step={1/4096}
          style={{'--level':pct(value)} as CSSProperties} value={value} title={label+' · '+pct(value)} onContextMenu={context}
          onDoubleClick={()=>apply(c.initial)} onChange={e=>apply(+e.target.value,'slider'+insert+'.'+slot+'.'+key)}/>
      </label>
      if(key.endsWith('Tension'))return <div className="dw-pad-knob" key={key}>
        <div><Knob title={label} size={34} value={value} set={apply} min={-1} max={1} step={1/128} reset={0} display={pct} menu={context}/>
          <svg viewBox="0 0 40 40"><polyline points={Array.from({length:31},(_,i)=>[4+i*32/30,36-32*controlShape(i/30,value)].join(',')).join(' ')}/></svg>
        </div><span>{name}</span>
      </div>
      return <div className="dw-pad-knob" key={key}>
        <Knob title={label} size={34} value={value} set={apply} reset={c.initial} step={.001}
          display={n=>format(c,n)} menu={context}/>
        <span>{name}</span>
      </div>
    }
    if(!controls)return draw(read(key),(v,g)=>patch({params:{...fx.params,[key]:v}},g))
    return <AutomateEffect key={key} controls={controls} lanes={lanes} insert={insert} slot={slot} fx={fx} parameter={key}>
      {draw}
    </AutomateEffect>
  }
  const link=(k:PadAxis)=>{
    const count=controls?.project?.controllers?.filter(t=>t.source===insert&&t.slot===slot&&t.output===k).length
    return <button key={k} type="button" aria-label={'Link '+k.toUpperCase()} className={'dw-pad-link'+(count?' linked':'')}
      title={'Link '+k.toUpperCase()+' to a control'} disabled={!controls?.internal}
      onClick={()=>controls?.internal?.({from:{source:insert,slot,output:k}})}>
      <Link2 size={12}/>{k.toUpperCase()}{count?' · '+count:''}
    </button>
  }
  const joystickAxis=(i:number)=>{
    const label=(i?'Y':'X')+' joystick axis'
    return <button type="button" aria-label={label} key={i} title={label+' · '+(xy.axes[i*2]!+1)} onClick={e=>menu(e,[
      ...Array.from({length:8},(_,j)=>({text:'Axis '+(j+1),checked:xy.axes[i*2]===j,run:()=>{
        const axes=xy.axes.slice()
        axes[i*2]=j
        set({...xy,axes})
      }})),null,{text:'Invert',checked:!!xy.axes[i*2+1],run:()=>{
        const axes=xy.axes.slice()
        axes[i*2+1]=+!axes[i*2+1]
        set({...xy,axes})
      }},
    ])}>{i?'Y':'X'}</button>
  }
  const relative=!(space.mode&2)
  return <div className={'dw-pad '+(xyz?'xyz':'xy')+(square&&xyz?' square':'')}>
    {xyz&&page?<Mapping key={index} pad={space} index={index} set={set}/>:
      <PadField {...props} move={move} relative={relative} tint={space.size}/>}
    {touch&&xyz?<button className="dw-pad-exit" aria-label="Exit fingertip control" type="button" onClick={()=>perform(false)}>Exit fingertip control</button>:
    <div className="dw-pad-links">
      <div className="dw-pad-tabs">
        {ports.map(k=><button type="button" aria-label={'Edit '+k.toUpperCase()+' axis'} aria-pressed={axis===k} key={k}
          onClick={()=>choose(k)}>{k.toUpperCase()}</button>)}
      </div>
      {xyz&&<select aria-label="Pad view" value={page} onChange={e=>display(+e.target.value)}>
        {coords.map((s,i)=><option key={s} value={i}>{s}</option>)}
      </select>}
      <span/>
      {ports.map(link)}
      <Tool title="Pad options" onClick={e=>menu(e,[
        {text:'Center pad',run:()=>move({x:.5,y:.5,...xyz?{z:.5}:{}})},
        ...(xyz?[
          {text:'Absolute mode',checked:!relative,run:()=>set({...space,mode:space.mode^2})},
          {text:'Fingertip control',checked:touch,run:()=>{display(0);perform(true)}},
          {text:'Round to square',checked:square,run:()=>squareMode(!square)},
          {text:'Reset mapping',disabled:!page,run:()=>set({...space,maps:space.maps.map((m,j)=>j===index?straightMap():m)})},
        ]:['Default','Simpler grid','No grid','Flat'].map(background=>({
          text:background,checked:xy.background===background,run:()=>set({...xy,background}),
        }))),null,{text:'Show controls',checked:expanded,run:()=>expand(!expanded)},
      ])}><Settings2 size={14}/></Tool>
    </div>}
    {expanded&&(!touch||!xyz)&&(xyz?<div className="dw-pad-xyz">
      <div className="dw-pad-ranges">
        {dial(axis,axis.toUpperCase()+' level',true)}{dial(axis+'Speed','Speed',true)}{dial(axis+'Acc','Acc',true)}
      </div>
      <div className="dw-pad-ranges">
        {dial('speed','Global speed',true)}{dial('externalSpeed','External',true)}
        <div className="dw-pad-color"><Knob title="Pad color" size={20} value={space.size&255} min={0} max={255} step={1}
          reset={144} display={v=>String(v)} set={(v,g)=>set({...space,size:v},g)}/> Color</div>
      </div>
    </div>:<>
      <div className="dw-pad-strip">
        <div className="dw-pad-brand"><Crosshair size={21}/>{axis.toUpperCase()}</div>
        {dial(axis,'Level')}{dial(axis+'Min','Min')}{dial(axis+'Max','Max')}{dial(axis+'Tension','Tension')}
      </div>
      <div className="dw-pad-strip dark">
        {dial('speed','Speed')}{dial('acc','Acc')}
        <div className="dw-pad-joy">
          <div><Light title="Use joystick" active={joystick} onClick={()=>{
            if(joystick||xy.device<0)set({...xy,device:joystick?-1:0})
            connect(!joystick)
          }}/><Gamepad2 size={17}/>
          {joystick?<GamepadInput pad={xy} start={[read('x'),read('y')]} change={move}/>:<span>Joystick</span>}</div>
          <div>{joystickAxis(0)}{joystickAxis(1)}
            <select aria-label="Joystick device" value={Math.max(0,xy.device)} onChange={e=>set({...xy,device:+e.target.value})}>
              {Array.from({length:Math.max(4,xy.device+1)},(_,i)=><option key={i} value={i}>Pad {i+1}</option>)}
            </select>
          </div>
        </div>
        <div className="dw-pad-knob">
          <Knob title="Joystick speed" size={34} reset={70} value={clamp(xy.axes[4]!,0,100)} min={0} max={100} step={1}
            display={v=>v+'%'} set={(n,g)=>set({...xy,axes:[...xy.axes.slice(0,4),n]},g)}/><span>Speed</span>
        </div>
      </div>
    </>)}
  </div>
}
