import { useEffect, useRef, useState, type MouseEvent, type ReactNode } from 'react'
import { drag } from './controls'
import { clamp, uid, type Automation, type Effect } from './model'
import { settings, controls } from './fx'
import { channelTransfer } from './fxChannel'
import { dynamicsBank } from './fxDynamicsBank'
import { inspectSlot } from './fxStudioScope'
import { AutomateEffect, type MixerControls } from './MixerLevel'
import './fxDynamics.css'

type Props={fx:Effect;patch:(value:Partial<Effect>,group?:string)=>void}

export function DynamicsBanks({fx,patch}:Props){
  const [side,setSide]=useState(0)
  const [message,setMessage]=useState('')
  function apply(op:'swap'|'copy'){
    const next=dynamicsBank(fx,op)
    if(!next){setMessage(op==='swap'?'Copy first':'Curves too long');return}
    patch(next)
    if(op==='swap')setSide(1-side)
    setMessage(op==='copy'?'Copied':'')
  }
  return <div className="dw-studio-tabs dw-dyn-banks">
    {['A','B'].map((value,i)=><button type="button" key={value} aria-label={'Compare bank '+value}
      aria-pressed={i===side} onClick={()=>{if(i!==side)apply('swap')}}>{value}</button>)}
    <button type="button" title="Copy settings and curves to the other bank"
      onBlur={()=>setMessage('')} onClick={()=>apply('copy')}>{message||(side?'B → A':'A → B')}</button>
  </div>
}

const theme=['#89c5fc','#a8eb96','#f5ac69','#dba8fe']
const y=(level:number)=>clamp((18-level)/102,0,1)
const db=(amplitude:number)=>20*Math.log10(Math.max(.00001,amplitude))
const fmt=(v:number)=>v<=-80?'−∞':(v>0?'+':'')+v.toFixed(1)

// One small rolling envelope per selected band, captured before slot mix.
// Inactive editors don't request data or keep any analysers alive.
export function DynamicsScope({fx,band=0,children}:{fx:Effect;band?:number;children?:ReactNode}){
  const multi=fx.type==='maximus'
  const [visible,setVisible]=useState(15)
  const [frozen,setFrozen]=useState(false)
  const [zoom,setZoom]=useState(false)
  const scope=useRef<HTMLCanvasElement>(null)
  const labels=useRef<(HTMLOutputElement|null)[]>([])
  const held=useRef<Float32Array|undefined>(undefined)
  const lines=multi?3:4
  const length=multi?256:400
  const count=zoom?100:length
  useEffect(()=>{
    const canvas=scope.current!
    const g=canvas.getContext('2d')
    if(!g)return
    let timer=0,lastValues:Float32Array|null|undefined=null
    const draw=()=>{
      const w=canvas.clientWidth,h=canvas.clientHeight,d=Math.min(2,window.devicePixelRatio||1)
      const values=frozen?held.current:inspectSlot(fx)
      const resize=canvas.width!==Math.round(w*d)||canvas.height!==Math.round(h*d)
      if(!frozen)held.current=values
      if(values===lastValues&&!resize)return
      lastValues=values
      if(resize){canvas.width=Math.round(w*d);canvas.height=Math.round(h*d);g.scale(d,d)}
      g.clearRect(0,0,w,h)
      const start=multi?769*band:0
      const at=values?.[start]??0
      for(let channel=0;channel<lines;channel++){
        let peak=channel===2?1:0
        g.beginPath()
        const show=!!(visible&(1<<channel))&&!!values
        if(values){
          for(let t=0;t<count;t++){
            const row=start+1+lines*((at+length-count+t)%length)
            const value=channel===2&&!values[row]?1:values[row+channel]!
            if(t>=count-8)peak=channel===2?Math.min(peak,value):Math.max(peak,value)
            if(!show)continue
            const x=t*w/(count-1),level=y(db(value))*h
            if(t===0)g.moveTo(x,level)
            else g.lineTo(x,level)
          }
        }
        if(show){
          g.strokeStyle=theme[channel]!
          g.lineWidth=channel===3?1:1.45
          g.stroke()
          if(channel<2){
            g.lineTo(w,h);g.lineTo(0,h);g.closePath()
            const fill=g.createLinearGradient(0,0,0,h)
            fill.addColorStop(0,theme[channel]+'75')
            fill.addColorStop(1,theme[channel]+'12')
            g.fillStyle=fill
            g.fill()
          }
        }
        const label=labels.current[channel]
        if(label)label.textContent=fmt(db(peak))
      }
    }
    let next=0
    const frame=(at:number)=>{
      if(at>next){draw();next=at+33}
      timer=requestAnimationFrame(frame)
    }
    draw()
    timer=requestAnimationFrame(frame)
    return ()=>cancelAnimationFrame(timer)
  },[fx,frozen,band,multi,lines,visible,count,length])
  return <div className="dw-dyn-scope">
    <div className="dw-dyn-values">
      {['IN','OUT','GR','KEY'].slice(0,lines).map((name,i)=>
        <button key={name} type="button" aria-pressed={!!(visible&(1<<i))} style={{color:theme[i]}}
          title={['Input level','Output level','Gain reduction','Detector level'][i]}
          onClick={()=>setVisible(visible^(1<<i))}>{name} <output ref={el=>{labels.current[i]=el}}>{i===2?'0.0':'−∞'}</output></button>)}
      <span>dB</span>
      <button type="button" className="dw-dyn-zoom" aria-pressed={zoom} title="Switch time scale"
        onClick={()=>setZoom(!zoom)}>{count/100} s</button>
      <button type="button" aria-pressed={frozen} onClick={()=>setFrozen(!frozen)}>Freeze</button>
    </div>
    <div className="dw-dyn-field">
      {[12,0,-12,-24,-36,-48,-60,-72].map(value=>
        <i key={value} className={value?'':'zero'} style={{top:y(value)*100+'%'}}><span>{value}</span></i>)}
      <canvas ref={scope} aria-label="Input, output and gain reduction history"/>
      {children}
    </div>
  </div>
}

type LimitProps=Props&{tab:number;insert?:number;slot?:number;mixer?:MixerControls;lanes?:Automation[]}
export function LimiterDisplay({fx,patch,tab,insert=0,slot=0,mixer,lanes}:LimitProps){
  const id=['limitCeiling','compThreshold','gateThreshold'][tab]!
  const spec=controls('limiter',fx.amount)[id]!
  const p=settings(fx)
  const draw=(value:number,set:(n:number,group?:string)=>void,menu?:(e:MouseEvent)=>void)=>{
    const read=(key:string)=>key===id?value:p(key)
    const color=theme[[1,0,2][tab]!]!
    const path=Array.from({length:200},(_,i)=>{
      const input=10**((-84+102*i/199)/20)
      return (i?'L':'M')+i+' '+(y(db(Math.abs(channelTransfer(read,input))))*100).toFixed(3)
    }).join('')
    return <div className="dw-dyn-main">
      <div className="dw-dyn-transfer">
        <div>Transfer <span>{spec.name} · {fmt(value)} dB</span></div>
        <svg viewBox="0 0 199 100" preserveAspectRatio="none" aria-label="Level response in decibels">
          <path d="M0 100 L199 0" fill="none" stroke="#8fa7b077" strokeDasharray="3 3"/>
          <path d={path} fill="none" stroke={color} strokeWidth="1.65" vectorEffect="non-scaling-stroke"/>
        </svg>
      </div>
      <DynamicsScope fx={fx}>
        <button type="button" className="dw-dyn-threshold" style={{top:y(value)*100+'%',color}}
          title={'Drag to adjust '+spec.name.toLowerCase()+', double-click to reset'} role="slider" aria-label={spec.name+' line'}
          aria-valuemin={spec.min} aria-valuemax={spec.max} aria-valuenow={value}
          onContextMenu={menu} onDoubleClick={()=>set(spec.initial)}
          onKeyDown={e=>{
            if(e.key==='ArrowUp'||e.key==='ArrowDown'){
              e.preventDefault()
              set(clamp(value+(e.key==='ArrowUp'?1:-1)*(e.shiftKey?.1:1),spec.min,spec.max))
            }
          }}
          onPointerDown={e=>{
            if(e.button!==0)return
            const h=e.currentTarget.parentElement!.getBoundingClientRect().height
            const group=uid()
            drag(e,(_,dy,ev)=>set(clamp(value-dy/h*(ev.shiftKey?10.2:102),spec.min,spec.max),group))
          }}><span>{fmt(value)}</span></button>
      </DynamicsScope>
    </div>
  }
  return mixer?<AutomateEffect controls={mixer} lanes={lanes} insert={insert} slot={slot} fx={fx}
    parameter={id}>{draw}</AutomateEffect>:draw(p(id),(v,g)=>patch({params:{...fx.params,[id]:v}},g))
}
