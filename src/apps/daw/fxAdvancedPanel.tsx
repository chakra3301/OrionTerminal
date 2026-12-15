import { useEffect, useMemo, useRef, useState, type PointerEvent } from 'react'
import { ChevronLeft, ChevronRight, FolderOpen, X } from 'lucide-react'
import { drag, Tool } from './controls'
import { controls, dynamicsBands, gateSteps, hz, settings, stepPattern, type DynamicsBand } from './fx'
import { dynamicsDb, gatePattern } from './fxAdvanced'
import { MonitorCanvas, type Monitor } from './fxDisplay'
import { impulseLength } from './fxImpulse'
import { bakeResponse, irHz, rawResponse } from './fxImpulseDsp'
import { ImpulseAlignment, ImpulseGraph, impulsePeak } from './fxImpulsePanel'
import { WaveMap } from './fxShapePanel'
import { loadResponse } from './fxRelink'
import { libraryTransfer } from './LibraryTree'
import type { Library } from './library'
import { irEqLevel } from './fxConvolver'
import { frequencyX, xFrequency } from './fxMath'
import { clamp, uid, type Effect } from './model'

type Props={
  fx:Effect
  patch:(fields:Partial<Effect>,group?:string)=>void
}
const colors={low:'#a4d9f4',mid:'#b9e777',high:'#ffbb70'}
const percent=(n:number)=>100*n+'%'
const transferX=(db:number)=>(db+72)/84

export function DynamicsDisplay({fx,patch,band,select,...monitor}:Props & Monitor & {
  band:DynamicsBand; select:(v:DynamicsBand)=>void
}) {
  const p=settings(fx)
  const mode=p(band+'Mode')
  const threshold=p(band+'Threshold'),ratio=p(band+'Ratio')
  const knee=p(band+'Knee'),gain=p(band+'Gain')
  const set=(key:string,v:number,group?:string)=>patch({params:{...fx.params,[key]:v}},group)
  const split=[frequencyX(p('lowSplit')),frequencyX(p('highSplit'))]
  const transfer=(db:number)=>dynamicsDb(db,threshold,ratio,knee,mode)+gain
  const points=Array.from({length:201},(_,i)=>{
    const db=i/200*84-72
    return (i/2)+','+(100-100*transferX(transfer(db)))
  }).join(' ')
  const color=colors[band]
  return <div className="dw-fxp-dynamics">
    <div className="dw-fxp-listen">
      {dynamicsBands.map(id=>{
        const name=id[0]!.toUpperCase()+id.slice(1)
        const key=id+'Listen',listen=p(key)
        return <div key={id} style={{color:colors[id]}}>
          <button type="button" aria-pressed={band===id} aria-label={name+' band'} onClick={()=>select(id)}>{name}</button>
          <Tool title={'Solo '+id} active={listen===2} onClick={()=>set(key,listen===2?0:2)}>S</Tool>
          <Tool title={'Mute '+id} active={listen===1} onClick={()=>set(key,listen===1?0:1)}>M</Tool>
        </div>
      })}
    </div>
    <div className="dw-fxp-dynamics-graphs">
      <div className="dw-fxp-chart">
        <div className="dw-fxp-caption"><span>Crossovers</span><span>{hz(p('lowSplit'))} · {hz(p('highSplit'))}</span></div>
        <div className="dw-fxp-splits">
          <MonitorCanvas {...monitor}/>
          {dynamicsBands.map((id,i)=><button key={id} type="button" className="dw-fxp-range"
            aria-label={'Select '+id+' range'} aria-pressed={id===band} onClick={()=>select(id)}
            style={{left:percent(i?split[i-1]!:0),right:percent(i===2?0:1-split[i]!),color:colors[id]}}>
            {id}
          </button>)}
          {['lowSplit','highSplit'].map((key,i)=>{
            const spec=controls(fx.type,fx.amount)[key]!
            return <button type="button" className="dw-fxp-split" key={key} style={{left:percent(split[i]!)}}
              title={'Drag '+spec.name+' · '+hz(p(key))} aria-label={'Drag '+spec.name}
              onDoubleClick={()=>set(key,spec.initial)}
              onPointerDown={e=>{
                if(e.button!==0)return
                const w=e.currentTarget.parentElement!.clientWidth
                const group=uid()
                drag(e,dx=>set(key,clamp(xFrequency(split[i]!+dx/w),spec.min,spec.max),group))
              }}/>
          })}
        </div>
        <div className="dw-fxp-caption"><span>20 Hz</span><span>200</span><span>2k</span><span>20 kHz</span></div>
      </div>
      <div className="dw-fxp-chart">
        <div className="dw-fxp-caption"><span style={{color}}>Input / output</span><span>−72 to +12 dB</span></div>
        <div className="dw-fxp-transfer">
          <svg viewBox="0 0 100 100" preserveAspectRatio="none" role="img" aria-label="Gain curve">
            <path d="M0 100L100 0" className="dw-fxp-guide"/>
            <path d={'M'+(100*transferX(threshold))+' 0V100'} stroke={color} opacity=".44"/>
            <polyline points={points} fill="none" stroke={color} strokeWidth="1.7" vectorEffect="non-scaling-stroke"/>
          </svg>
          <button className="dw-fxp-point" style={{background:color,left:percent(transferX(threshold)),
            top:percent(clamp(1-transferX(transfer(threshold)),0,1))}} type="button"
            title="Drag horizontally for threshold, vertically for output gain" aria-label="Threshold and gain"
            onPointerDown={e=>{
              if(e.button!==0)return
              const rect=e.currentTarget.parentElement!.getBoundingClientRect(),group=uid()
              drag(e,(dx,dy)=>patch({params:{...fx.params,
                [band+'Threshold']:clamp(threshold+dx/rect.width*84,-60,0),
                [band+'Gain']:clamp(gain-dy/rect.height*84,-24,18),
              }},group))
            }}/>
        </div>
        <MonitorCanvas {...monitor} dynamics/>
      </div>
    </div>
  </div>
}

export function GateDisplay({fx,patch,bpm}:Props & {bpm:number}){
  const p=settings(fx)
  const pattern=gatePattern(fx,bpm)
  const values=gateSteps.map(p)
  const apply=(steps:number[],group?:string)=>patch({params:{...fx.params,...stepPattern(steps)}},group)
  const set=(i:number,v:number)=>apply(values.map((old,j)=>i===j?clamp(v,0,1):old))
  const paint=(e:PointerEvent<HTMLDivElement>)=>{
    if(e.button!==0)return
    const rect=e.currentTarget.getBoundingClientRect()
    const group=uid()
    let last=-1
    const change=(x:number,y:number)=>{
      const i=clamp(Math.floor(16*(x-rect.left)/rect.width),0,15)
      const v=clamp(Math.round(100*(rect.bottom-y)/rect.height)/100,0,1)
      if(last!==-1&&i!==last){
        for(let j=last+Math.sign(i-last);j!==i;j+=Math.sign(i-last))
          values[j]=values[last]!+(v-values[last]!)*(j-last)/(i-last)
      }
      values[i]=v
      last=i
      apply(values,group)
    }
    change(e.clientX,e.clientY)
    drag(e,(_,__,ev)=>change(ev.clientX,ev.clientY))
  }
  const trace=Array.from({length:1024},(_,i)=>i+','+(98-96*(1-p('depth')*(1-pattern.sample(i/1024))))).join(' ')
  return <div className="dw-fxp-chart dw-fxp-gate">
    <div className="dw-fxp-caption">
      <span>Gate · {bpm} BPM · {pattern.period.toFixed(2)} s</span>
      <div>
        <Tool title="Rotate left" onClick={()=>apply([...values.slice(1),values[0]!])}><ChevronLeft size={12}/></Tool>
        <Tool title="Rotate right" onClick={()=>apply([values[15]!,...values.slice(0,-1)])}><ChevronRight size={12}/></Tool>
        <Tool title="Invert steps" onClick={()=>apply(values.map(v=>1-v))}>Invert</Tool>
        <Tool title="Fill steps" onClick={()=>apply([1])}>Fill</Tool>
        <Tool title="Clear steps" onClick={()=>apply([0])}>Clear</Tool>
      </div>
    </div>
    <div className="dw-fxp-sequence" onPointerDown={paint}>
      {values.map((v,i)=><button type="button" role="slider" aria-label={'Step '+(i+1)} key={i}
        aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(100*v)}
        title={'Step '+(i+1)+' · '+Math.round(100*v)+'%'} onContextMenu={e=>{e.preventDefault();set(i,0)}}
        onDoubleClick={()=>set(i,1)}
        onKeyDown={e=>{
          if(e.key==='ArrowUp')set(i,v+.05)
          else if(e.key==='ArrowDown')set(i,v-.05)
          else if(e.key==='Home')set(i,0)
          else if(e.key==='End')set(i,1)
          else return
          e.preventDefault();e.stopPropagation()
        }}>
        <i style={{height:percent(v)}}/><span>{i+1}</span>
      </button>)}
      <svg viewBox="0 0 1024 100" preserveAspectRatio="none">
        <polyline points={trace} fill="none" stroke="#dbffad" strokeWidth="1.4" vectorEffect="non-scaling-stroke"/>
      </svg>
    </div>
  </div>
}

const views={response:'Impulse',irLevel:'Level',irPan:'Pan',irWidth:'Separation',irEqualizer:'EQ'}
export function ImpulseDisplay({fx,patch,library}:Props & {library?:Library}) {
  const input=useRef<HTMLInputElement>(null)
  const [view,select]=useState('response')
  const [over,highlight]=useState(false)
  const [error,report]=useState('')
  const [busy,load]=useState(false)
  const mounted=useRef(true)
  const current=useRef(fx)
  current.current=fx
  useEffect(()=>{mounted.current=true;return ()=>{mounted.current=false}},[])
  const ir=fx.impulse,p=settings(fx)
  const space=p('space'),reverse=!!p('reverse')
  const scale=p('time'),pdc=p('irPdc')
  const duration=impulseLength(ir,space,scale)
  const pair=useMemo(()=>rawResponse(fx,space),[ir?.pcm,space])
  const {index,peak}=useMemo(()=>impulsePeak(pair,reverse),[pair,reverse])
  const graph=!fx.impulsePath&&<ImpulseGraph pair={pair} peak={peak} reverse={reverse}
    duration={duration} scale={scale} view={view} pdc={pdc}/>
  const exchange=!!fx.maps?.irEqualizer&&scale>1.5&&!fx.impulsePath
  const choose=async(file:File|Promise<File>)=>{
    if(busy)return
    report('');load(true)
    try{
      const result=await loadResponse(await file)
      if(mounted.current&&current.current.impulse?.pcm===ir?.pcm&&current.current.impulsePath===fx.impulsePath){
        const params=current.current.params
        patch({impulse:result.impulse,impulsePath:undefined,params:{...params,irPeak:result.peak,irPdc:fx.impulsePath?params?.irPdc??0:0}})
        select('response')
      }
    }catch(e){if(mounted.current)report(e instanceof Error?e.message:String(e))}
    finally{if(mounted.current)load(false)}
  }
  const describe=(x:number,y:number)=>view==='irEqualizer'?
    Math.round(irHz(x))+' Hz · '+(y?(20*Math.log10(irEqLevel(y))).toFixed(1):'−∞')+' dB':
    (duration*x).toFixed(3)+' s · '+Math.round(y*200-(view==='irLevel'?0:100))+'%'
  return <>
    <div className="dw-studio-bar">
      <div className="dw-studio-tabs">{Object.entries(views).map(([id,label])=>
        <button key={id} type="button" aria-pressed={view===id} onClick={()=>select(id)}>{label}</button>)}</div>
      {view==='response'&&<ImpulseAlignment fx={fx} pdc={pdc} peak={Math.round(index*scale)} patch={patch}
        edit={()=>select('irEqualizer')}/>}
      {view!=='response'&&<button type="button" className="dw-studio-action" disabled={!fx.maps?.[view]}
        onClick={()=>{const maps={...fx.maps};delete maps[view];patch({maps})}}>Reset envelope</button>}
    </div>
    {view==='response'?<div className="dw-fxp-chart dw-fxp-impulse" data-over={over}
      onDragOver={e=>{
        if(!e.dataTransfer.types.includes('Files')&&!e.dataTransfer.types.includes(libraryTransfer))return
        e.preventDefault();e.stopPropagation();highlight(true);e.dataTransfer.dropEffect='copy'
      }}
      onDragLeave={e=>{if(!e.currentTarget.contains(e.relatedTarget as Node|null))highlight(false)}}
      onDrop={e=>{
        e.preventDefault();e.stopPropagation();highlight(false)
        if(busy)return
        const local=e.dataTransfer.files[0],id=e.dataTransfer.getData(libraryTransfer)
        const entry=/^\d+$/.test(id)&&library?.entries[Number(id)]
        if(local)void choose(local)
        else if(entry)void choose(entry.file())
      }}>
    <div className="dw-fxp-caption">
      <Tool title="Load impulse response" disabled={busy} onClick={()=>input.current?.click()}><FolderOpen size={12}/>{busy?'Loading…':'Load response'}</Tool>
      <Tool title="Apply stretch, direction, envelopes, self and EQ to this impulse" disabled={busy||!!fx.impulsePath}
        onClick={()=>{
          try{patch(bakeResponse(fx,p));report('')}
          catch(e){report(e instanceof Error?e.message:String(e))}
        }}>Apply edits</Tool>
      <span>{ir?.name??fx.impulsePath??['Room','Plate','Hall','Cabinet'][space]}</span>
      {(ir||fx.impulsePath)&&<Tool title="Remove impulse" disabled={busy} onClick={()=>patch({impulse:undefined,
        impulsePath:undefined,params:{...fx.params,irPeak:1,irNorm:0,irPdc:0}})}><X size={12}/></Tool>}
      <b>{fx.impulsePath?'Bypassed':duration.toFixed(3)+' s'}</b>
    </div>
    <input hidden type="file" accept=".wav,.aif,.aiff,.aifc,.wv,.flac,.mp3" aria-label="Impulse response file" ref={input} onChange={e=>{
      const file=e.target.files?.[0]
      e.target.value=''
      if(file)void choose(file)
    }}/>
    {fx.impulsePath?<span role="alert">Missing impulse · Drop the matching audio file here</span>:graph}
    {error?<span role="alert">{error}</span>:exchange?
      <span role="alert">Apply edits before FLP or FST export. FL can substitute a different impulse with this EQ and stretch.</span>:
      <span>{ir?'Embedded · 44.1 kHz stereo':'Drop a response here · WAV, AIFF, WV, MP3 or FLAC up to 8 seconds'}</span>}
  </div>:<WaveMap key={view} describe={describe} background={graph}
    fx={{...fx,type:'waveshaper',params:{bipolar:0},curve:fx.maps?.[view]??[0,1].map(x=>({x,y:.5,tension:0,shape:0}))}}
    patch={({curve},group)=>{if(curve)patch({maps:{...fx.maps,[view]:curve}},group)}}/>}
  </>
}
