import { useState, type CSSProperties, type MouseEvent, type ReactNode } from 'react'
import { Grid2x2, LockKeyhole, Trash2, UnlockKeyhole } from 'lucide-react'
import { drag, Knob } from './controls'
import { defaultWaveCurve, settings } from './fx'
import { distortionResponse, modeDescriptions, segmentKinds, shapeBetween, shapeColors, type ShapePoint } from './fxShapeMath'
import { clamp, uid, type Effect } from './model'
import './fxShape.css'

type Props={fx:Effect;patch:(values:Partial<Effect>,group?:string)=>void}
const coordinates=(x:number,y:number)=>({left:(x*100)+'%',top:((1-y)*100)+'%'})
const axis=(v:number,bipolar:boolean)=>((bipolar?2*v-1:v)*100).toFixed(1)+'%'
const modeStyle=(mode:number)=>({'--profile':shapeColors[mode]} as CSSProperties)

function curvePath(points:ShapePoint[]){
  const pair=(x:number,y:number)=>(x*1000).toFixed(2)+','+(500-y*500).toFixed(2)
  let path='M'+pair(0,points[0]!.y)
  for(let i=0;i<points.length;i++){
    const b=points[i]!,a=points[i-1]
    if(a&&b.x>a.x){
      if(b.shape===2)path+='L'+pair(b.x,a.y)
      else{
        const count=Math.ceil(768*(b.x-a.x))
        for(let j=1;j<count;j++){
          const f=j/count
          path+='L'+pair(a.x+(b.x-a.x)*f,a.y+(b.y-a.y)*shapeBetween(b,f))
        }
      }
    }
    path+='L'+pair(b.x,b.y)
  }
  return path+'L'+pair(1,points.at(-1)!.y)
}

function Plot({path,bipolar,background}:{path:string;bipolar:boolean;background?:ReactNode}){
  return <svg viewBox="0 0 1000 500" preserveAspectRatio="none" aria-hidden="true">
    <path d={background?'M0 250H1000':'M0 500L1000 0'} className="dw-fxp-guide"/>
    {bipolar&&<path d="M0 250H1000M500 0V500" stroke="#a0b6bf69"/>}
    <path d={path+(bipolar?'V250H0Z':'V500H0Z')} fill="currentColor" opacity=".1"/>
    <path d={path} stroke="currentColor" fill="none" strokeWidth="2" strokeLinejoin="round"/>
  </svg>
}

export function WaveMap({fx,patch,describe,tape,background}:Props&{describe?:(x:number,y:number)=>string;tape?:'time'|'volume';background?:ReactNode}) {
  const [selection,select]=useState(1)
  const [snap,setSnap]=useState(false)
  const [lock,setLock]=useState(false)
  const points=fx.curve??defaultWaveCurve()
  const active=Math.min(selection,points.length-1)
  const endpoint=(i:number)=>!i||i===points.length-1
  const point=points[active]!
  const bipolar=!!settings(fx)('bipolar')
  const label=(q:ShapePoint)=>describe?.(q.x,q.y)??('In '+axis(q.x,bipolar)+' · Out '+axis(q.y,bipolar))
  const quantize=(v:number,fine=false,steps=16)=>clamp(snap&&!fine?Math.round(v*steps)/steps:v,0,1)
  const yGrid=tape==='time'?32:16
  function change(i:number,values:Partial<ShapePoint>,group?:string){
    patch({curve:points.map((q,j)=>i===j?{...q,...values}:q)},group)
  }
  function remove(i:number){
    if(lock||endpoint(i))return
    select(i-1)
    patch({curve:points.filter((_,j)=>j!==i)})
  }
  function add(e:MouseEvent<HTMLDivElement>){
    e.preventDefault()
    if(e.currentTarget!==e.target||lock||points.length>=2048)return
    const box=e.currentTarget.getBoundingClientRect()
    const x=quantize((e.clientX-box.left)/box.width,e.altKey)
    const y=quantize(1-(e.clientY-box.top)/box.height,e.altKey,yGrid)
    const next=points.findIndex(q=>q.x>x)
    const i=clamp(next<0?points.length-1:next,1,points.length-1)
    const row=points.slice()
    row.splice(i,0,{x:clamp(x,points[i-1]!.x,points[i]!.x),y,tension:0,shape:0})
    select(i)
    patch({curve:row})
  }
  const hint='Double-click or right-click to add a point. Right-click a point to remove. Drag diamonds to change tension.'
  return <div className="dw-wave-map">
    <div className="dw-wave-tools">
      <button type="button" title="Snap to 1/16 grid · hold Alt to bypass" aria-pressed={snap} onClick={()=>setSnap(!snap)}>
        <Grid2x2 size={12}/> Snap
      </button>
      <button type="button" title="Lock point positions horizontally" aria-pressed={lock} onClick={()=>setLock(!lock)}>
        {lock?<LockKeyhole size={12}/>:<UnlockKeyhole size={12}/>} Lock X
      </button>
      <button type="button" title="Delete selected point" disabled={lock||endpoint(active)} onClick={()=>remove(active)}>
        <Trash2 size={12}/>
      </button>
      <span>Segment</span>
      <select aria-label="Segment shape" value={point.shape} disabled={!active}
        onChange={e=>change(active,{shape:Number(e.target.value)})}>
        {segmentKinds.map((name,i)=><option key={i} value={i}>{name}</option>)}
      </select>
      <span>Tension</span>
      <div inert={!active||point.shape===2}>
        <Knob title="Tension" value={point.tension} size={19} min={-1} max={1}
          display={v=>Math.round(v*100)+'%'} set={(tension,g)=>change(active,{tension},g)}/>
      </div>
      <output>{Math.round(point.tension*100)}%</output>
      <output>{label(point)}</output>
    </div>
    <div className="dw-wave-field">
      <div className="dw-wave-grid" title={hint} onDoubleClick={add} onContextMenu={add}>
        {background}
        <Plot path={curvePath(points)} bipolar={bipolar} background={background}/>
        {tape&&<>
          <div aria-hidden="true" className="dw-gross-grid">
            {Array.from({length:5},(_,i)=><span key={i} style={{left:i*25+'%'}}>{i}</span>)}
            {Array.from({length:9},(_,i)=><small key={i} style={{top:i*12.5+'%'}}>
              {tape==='time'?(i?'−'+i:'0'):i%2?'':(100-i*12.5)+'%'}
            </small>)}
            {tape==='time'&&<svg viewBox="0 0 100 100" preserveAspectRatio="none">
              <path d="M0 0 L100 50" strokeDasharray="3 5" stroke="#ffc08650"/>
              <path d="M0 0 L100 100" strokeDasharray="3 5" stroke="#d7b3ff63"/>
            </svg>}
          </div>
          <i className="dw-gross-playhead" aria-hidden="true"/>
        </>}
        {points.map((q,i)=>{
          const a=points[i-1]
          if(!a||q.x-a.x<.03125||q.shape===2)return null
          const x=(q.x+a.x)/2,f=q.shape===1||q.shape===8||q.shape===12?.25:.5
          const y=a.y+(q.y-a.y)*shapeBetween(q,f)
          return <button key={'t'+i} type="button" className="dw-wave-tension" aria-label={'Segment '+i+' tension'}
            title={'Tension '+Math.round(q.tension*100)+'% · drag vertically or double-click to reset'}
            style={coordinates(f===.5?x:a.x+(q.x-a.x)*f,y)} onDoubleClick={()=>change(i,{tension:0})}
            onContextMenu={e=>{e.preventDefault();change(i,{tension:0})}}
            onPointerDown={e=>{
              if(e.button)return
              const id=uid()
              select(i)
              drag(e,(_,dy,ev)=>change(i,{tension:clamp(q.tension+Math.sign(a.y-q.y||-1)*dy/(ev.shiftKey?700:140),-1,1)},id))
            }}/>
        })}
        {points.map((q,i)=>{
          const position=(x:number,y:number)=>({
            x:lock||endpoint(i)?q.x:clamp(x,points[i-1]!.x,points[i+1]!.x),
            y:clamp(y,0,1),
          })
          return <button type="button" key={'p'+i} aria-label={'Curve point '+(i+1)} className="dw-wave-handle"
            title={label(q)}
            aria-pressed={i===active} style={coordinates(q.x,q.y)}
            onFocus={()=>select(i)}
            onContextMenu={e=>{e.preventDefault();remove(i)}}
            onKeyDown={e=>{
              const step=snap?1/16:e.shiftKey?.001:.01
              const dx=e.key==='ArrowRight'?step:e.key==='ArrowLeft'?-step:0
              const dy=e.key==='ArrowUp'?step:e.key==='ArrowDown'?-step:0
              if(dx||dy)change(i,position(q.x+dx,q.y+dy))
              else if(e.key==='Delete'||e.key==='Backspace')remove(i)
              else return
              e.stopPropagation()
              e.preventDefault()
            }}
            onPointerDown={e=>{
              if(e.button)return
              const box=e.currentTarget.parentElement!.getBoundingClientRect(),id=uid()
              select(i)
              drag(e,(dx,dy,ev)=>{
                const k=ev.shiftKey?.125:1
                change(i,position(quantize(q.x+dx*k/box.width,ev.altKey),quantize(q.y-dy*k/box.height,ev.altKey,yGrid)),id)
              })
            }}/>
        })}
      </div>
    </div>
    <div className="dw-wave-foot"><span>{points.length} points</span>Double-click to add · Right-click to remove · Drag diamonds for tension</div>
  </div>
}

function Modes({fx,patch,count}:{count:number}&Props){
  const active=settings(fx)('mode')
  return <div className="dw-profile-modes">
    {['A','B','C','D'].slice(0,count).map((name,mode)=><button type="button" key={name}
      title={count===4?modeDescriptions[mode]:'Type '+name} aria-pressed={active===mode}
      style={modeStyle(mode)} onClick={()=>patch({params:{...fx.params,mode}})}>{name}</button>)}
  </div>
}

export function DistortionPlot({fx,patch,menu}:Props&{menu?:(e:MouseEvent)=>void}){
  const shape=distortionResponse(fx)
  const path=Array.from({length:513},(_,i)=>(i?'L':'M')+1000*i/512+','+(250-250*shape(i/256-1)).toFixed(2)).join('')
  return <div className="dw-fast-dist" style={modeStyle(settings(fx)('mode'))}>
    <div className="dw-wave-field">
      <div className="dw-wave-grid"><Plot path={path} bipolar/></div>
    </div>
    <div className="dw-fast-controls" onContextMenu={menu}>
      <span>Type</span>
      <Modes fx={fx} patch={patch} count={2}/>
    </div>
  </div>
}

type AmountProps=Props&{value:number;set:(v:number,g?:string)=>void;menu?:(e:MouseEvent)=>void}
export function EnhancerDisplay({fx,patch,value,set,menu}:AmountProps){
  const mode=settings(fx)('mode')
  const formatted=(v:number)=>(Math.round(v)/10).toFixed(1)+'%'
  return <div className="dw-enhance" style={modeStyle(mode)}>
    <div className="dw-enhance-dial">
      <svg viewBox="0 0 150 150" aria-hidden="true">
        {Array.from({length:61},(_,i)=><path key={i} d={i%5?'M75 11V17':'M75 7V17'}
          transform={'rotate('+(-145+290*i/60)+' 75 75)'} stroke={value>0&&i<=value*.06?'currentColor':'#53616a'}
          strokeWidth={i%5?2:3}/>)}
      </svg>
      <Knob title="Amount" value={value} set={set} min={0} max={1000} reset={500} step={1}
        size={98} display={formatted} menu={menu}/>
      <span>Amount</span>
      <output>{formatted(value)}</output>
    </div>
    <div className="dw-enhance-choice">
      <span>Mode</span>
      <Modes fx={fx} patch={patch} count={4}/>
      <strong>{modeDescriptions[mode]}</strong>
    </div>
  </div>
}
