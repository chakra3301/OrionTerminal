import { useEffect, useRef, useMemo, useState, useSyncExternalStore } from 'react'
import { ChevronDown, ChevronRight, Clock3 } from 'lucide-react'
import { bandNames, bandTarget, bandValue, defaultBands, eqPosition, response, unpackBand } from './insertEq'
import { transfer } from './controllerBus'
import { level, projectedPoints } from './automation'
import { valueAt } from './audioPlan'
import { clamp, uid, type MixerBand, type Project } from './model'
import { drag, Knob, usePopup } from './controls'
import type { MixerControls } from './MixerLevel'
import { monitor } from './monitor'
import type { DawAudio } from './audio'
import type { Edit } from './project'

const frequency=(f:number)=>f>=1000?+(f/1000).toFixed(2)+' kHz':Math.round(f)+' Hz'
const signed=(db:number)=>(db>0?'+':'')+db.toFixed(1)+' dB'
const empty=()=>()=>{}
const zero=()=>0
function useBands(p:Project,i:number,controls:MixerControls) {
  p=controls.project??p
  const base=p.inserts[i]!.eq??defaultBands()
  const auto=useMemo(()=>p.automation.filter(a=>a.insert===i&&a.target.startsWith('eq:')).flatMap(lane=>{
    try {
      const points=projectedPoints(p,lane)
      return points.length?[{target:lane.target,points}]:[]
    }catch{return []}
  }),[p,i])
  const links=useMemo(()=>(p.controllers??[]).filter(t=>t.insert===i&&t.target.startsWith('eq:'))
    .map(t=>({t,convert:transfer(t)})),[p.controllers,i])
  const cursor=(auto.length?controls.cursor:undefined)??(links.length?controls.modulate?.cursor:undefined)
  const step=useSyncExternalStore(cursor?.subscribe??empty,cursor?.get??zero)
  if(!cursor)return base
  const copy=base.map(b=>({...b}))
  if(controls.cursor)for(const {target,points} of auto) {
    const {index,field}=unpackBand(target as ReturnType<typeof bandTarget>)
    copy[index]![field]=level(target,valueAt(points,step))
  }
  if(controls.modulate)for(const {t,convert} of links) {
    const signal=controls.modulate.audio.controller(t.source,t.slot,t.output,t.channel)
    if(signal===undefined)continue
    const {index,field}=unpackBand(t.target as ReturnType<typeof bandTarget>)
    copy[index]![field]=level(t.target,convert(signal))
  }
  return copy
}

function Spectrum({audio,index,rate}:{audio:DawAudio;index:number;rate:number}) {
  const ref=useRef<HTMLCanvasElement>(null)
  useEffect(()=>{
    const canvas=ref.current,ctx=canvas?.getContext('2d')
    if(!canvas||!ctx||!audio.spectrum)return
    const bins=new Uint8Array(512)
    const levels=new Float32Array(canvas.width)
    const bin=(x:number)=>Math.min(bins.length-1,Math.round(10*1600**(x/canvas.width)*1024/rate))
    const columns=Int16Array.from({length:canvas.width+1},(_,i)=>bin(i))
    let next=0
    return monitor(audio,()=>{
      const playing=audio.monitoring()
      if(playing&&next>performance.now())return
      next=performance.now()+50
      ctx.clearRect(0,0,canvas.width,canvas.height)
      if(!playing){levels.fill(0);return}
      audio.spectrum(index,bins)
      ctx.fillStyle='#2037447d'
      for(let x=0;x<canvas.width;x++){
        let peak=0
        for(let b=columns[x]!;b<=columns[x+1]!;b++)peak=Math.max(peak,bins[b]!)
        const level=levels[x]=Math.max(peak/255,levels[x]!-.035)
        ctx.fillRect(x,(1-level)*canvas.height,1,canvas.height)
      }
    })
  },[audio,index,rate])
  return <canvas width={174} height={114} ref={ref} aria-hidden="true"/>
}

export function MixerEq({p,i,edit,controls,rate,latency,audio,visible}:{
  p:Project;i:number;edit:Edit;controls:MixerControls;rate:number;latency:()=>void;audio:DawAudio;visible:boolean
}) {
  const [open,setOpen]=useState(true)
  const [detail,setDetail]=useState(false)
  const [faders,showFaders]=useState(true)
  const [analyzer,analyze]=useState(true)
  const panel=useRef<HTMLDivElement>(null)
  const wheel=useRef({group:'',index:-1,at:0})
  const [hot,setHot]=useState(1)
  const {menu}=usePopup()
  const bands=useBands(p,i,controls)
  const delay=p.inserts[i]!.latency??0
  const target=(index:number,field:keyof MixerBand)=>({insert:i,target:bandTarget(index,field)})
  const db=response(bands,rate)
  const hz=(x:number)=>10*1600**x
  const x=(hz:number)=>100*Math.log(hz/10)/Math.log(1600)
  const path=Array.from({length:141},(_,n)=> (n===0?'M':'L')+(100*n/140).toFixed(2)+' '+(50-db(hz(n/140))*2.5).toFixed(2)).join('')
  const focus=bands[hot]!
  const update=(n:number,gain:number,frequency:number,group:string)=>{
    const values=[{target:target(n,'frequency'),value:frequency},{target:target(n,'gain'),value:gain}]
    if(controls.changeMany)controls.changeMany(values,group)
    else for(const t of values)controls.change(t.target,t.value,group)
  }
  useEffect(()=>{
    const el=panel.current
    if(!el)return
    const adjust=(e:WheelEvent)=>{
      const dot=(e.target as Element).closest<HTMLElement>('[data-eq-band]')
      if(!dot||!e.deltaY)return
      e.preventDefault()
      const n=Number(dot.dataset.eqBand)
      const t=performance.now()
      if(n!==wheel.current.index||t-wheel.current.at>320)wheel.current={group:uid(),index:n,at:t}
      wheel.current.at=t
      controls.change(target(n,'width'),clamp(bands[n]!.width-Math.sign(e.deltaY)*(e.shiftKey?.002:.02),0,1),wheel.current.group)
      setHot(n)
    }
    el.addEventListener('wheel',adjust,{passive:false})
    return ()=>el.removeEventListener('wheel',adjust)
  })
  const reset=(n?:number)=>edit(d=>{
    const t=d.inserts[i]!
    if(n===undefined)delete t.eq
    else if(t.eq)t.eq[n]=defaultBands()[n]!
  })
  return <div className={'dw-mix-eq'+(open?' expanded':'')+(detail?' detailed':'')}>
    {open&&<div className="dw-eq-row">
      <div ref={panel} className="dw-eq-monitor" title="Mixer EQ · drag the points to change frequency and gain · right-click for options"
        onContextMenu={e=>menu(e,[
          {text:'Show analyzer',checked:analyzer,run:()=>analyze(!analyzer)},
          {text:'Show gain faders',checked:faders,run:()=>showFaders(!faders)},null,
          {text:'Reset equalizer',run:()=>reset()},
          ...bands.map((_,n)=>({text:'Reset '+bandNames[n]!.toLowerCase(),run:()=>reset(n)})),
        ])}>
        {visible&&analyzer&&<Spectrum audio={audio} rate={rate} index={i}/>}
        <svg preserveAspectRatio="none" viewBox="0 0 100 100" aria-hidden="true">
          <path d={path+'L100 50H0Z'} fill="#3593ad38"/>
          <path d={path} fill="none" stroke="currentColor" strokeWidth="1.4" vectorEffect="non-scaling-stroke"/>
        </svg>
        {bands.map((b,n)=><button key={n} className="dw-eq-dot" data-eq-band={n}
          title={bandNames[n]+' · '+frequency(b.frequency)+' · '+signed(b.gain)+' · Width '+Math.round(b.width*100)+'% · Scroll for width'}
          aria-label={bandNames[n]+' equalizer point'} onFocus={()=>setHot(n)}
          onKeyDown={e=>{
            if(!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Home'].includes(e.key))return
            e.stopPropagation()
            e.preventDefault()
            if(e.key==='Home')return reset(n)
            const step=(e.shiftKey?.1:1)*(['ArrowLeft','ArrowDown'].includes(e.key)?-1:1)
            if(e.key==='ArrowLeft'||e.key==='ArrowRight')
              controls.change(target(n,'frequency'),clamp(b.frequency*2**(step/12),10,16000))
            else controls.change(target(n,'gain'),clamp(b.gain+step*.5,-18,18))
          }}
          style={{left:clamp(x(b.frequency),2,98)+'%',top:clamp(50-db(b.frequency)*2.5,5,95)+'%'}}
          onPointerEnter={()=>setHot(n)}
          onPointerDown={e=>{
            if(e.button!==0)return
            const r=e.currentTarget.parentElement!.getBoundingClientRect()
            const group=uid()
            drag(e,(dx,dy,ev)=>{
              const scale=ev.shiftKey?.2:1
              update(n,clamp(b.gain-scale*dy/r.height*40,-18,18),hz(clamp(x(b.frequency)/100+scale*dx/r.width,0,1)),group)
            })
          }}
          onDoubleClick={()=>reset(n)}
          onContextMenu={e=>controls.menu(e,target(n,'gain'),[
            {text:'Reset '+bandNames[n]!.toLowerCase(),run:()=>reset(n)},null,
          ])}/>)}
        <small>{frequency(focus.frequency)} · {signed(focus.gain)}</small>
        <div className="dw-eq-labels">
          {bands.map((b,n)=><span key={n} className={n===hot?'hot':''}>{frequency(b.frequency)} <b>{signed(b.gain)}</b></span>)}
        </div>
      </div>
      {faders&&bands.map((b,n)=><button key={n} role="slider" aria-label={bandNames[n]+' gain'} aria-valuenow={b.gain}
        aria-valuemin={-18} aria-valuemax={18} aria-valuetext={signed(b.gain)} title={bandNames[n]+' · '+signed(b.gain)}
        className="dw-eq-level" onPointerEnter={()=>setHot(n)}
        onDoubleClick={()=>controls.change(target(n,'gain'),0)}
        onKeyDown={e=>{
          if(!['ArrowUp','ArrowDown'].includes(e.key))return
          e.preventDefault()
          e.stopPropagation()
          controls.change(target(n,'gain'),clamp(b.gain+(e.key==='ArrowUp'?.5:-.5),-18,18))
        }}
        onPointerDown={e=>{
          if(e.button!==0)return
          const r=e.currentTarget.getBoundingClientRect()
          const group=uid()
          const move=(y:number)=>controls.change(target(n,'gain'),clamp(Math.round((.5-(y-r.top-5)/(r.height-10))*360)/10,-18,18),group)
          move(e.clientY)
          drag(e,(_,__,ev)=>move(ev.clientY))
        }}
        onContextMenu={e=>controls.menu(e,target(n,'gain'))}>
        <i style={{top:'calc(5px + (100% - 10px) * '+(.5-b.gain/36)+')'}}/>
      </button>)}
    </div>}
    <div className="dw-eq-foot">
      <button className="dw-eq-title" title={open?'Collapse equalizer':'Show equalizer'} onClick={()=>setOpen(!open)}
        onContextMenu={e=>menu(e,[{text:'Reset all EQ bands',run:()=>edit(d=>{delete d.inserts[i]!.eq})},
          {text:'Show analyzer',checked:analyzer,run:()=>analyze(!analyzer)},
          {text:'Show gain faders',checked:faders,run:()=>showFaders(!faders)},
          {text:'Fine controls',checked:detail,run:()=>{setDetail(!detail);setOpen(true)}}])}>
        {open?<ChevronDown size={11}/>:<ChevronRight size={11}/>}<span>Equalizer</span>
      </button>
      {open&&<button className="dw-eq-more" aria-pressed={detail} title="Show EQ frequency and width knobs" onClick={()=>setDetail(!detail)}>•••</button>}
      <button className={'dw-eq-delay'+(delay?' adjusted':'')} title="Track latency compensation" onClick={latency}>
        <Clock3 size={11}/>{delay?+delay.toFixed(2)+' ms':'PDC'}
      </button>
    </div>
    {open&&<div className="dw-eq-knobs">
      {(['frequency','width'] as const).map(field=><div key={field}><span>{field==='frequency'?'Freq':'Width'}</span>
        {bands.map((b,n)=>{
          const t=target(n,field)
          const defaults=defaultBands()[n]!
          return <Knob key={n} title={bandNames[n]+' '+field} size={15} step={.001}
            value={field==='frequency'?eqPosition(b.frequency):b.width}
            reset={field==='frequency'?eqPosition(defaults.frequency):defaults.width}
            display={field==='frequency'?v=>frequency(bandValue('frequency',v)):undefined}
            menu={e=>controls.menu(e,t)} set={(v,g)=>{setHot(n);controls.change(t,bandValue(field,v),g)}}/>
        })}</div>)}
    </div>}
  </div>
}
