import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent as Pointer } from 'react'
import { ChevronLeft, ChevronRight, Copy, ClipboardPaste, Pencil, Play, Redo2, Repeat, RotateCcw, Spline, Square, Trash2, Undo2, X } from 'lucide-react'
import { drag } from './controls'
import { afterStep, type Curve } from './curve'
import { changed, defaultTension, dragShape, dragTension, geometry, hitPoint, pointValue, ramp, shapes, shapeLabels, type Shape } from './editorsCurves'
import { clamp, type AutomationPoint } from './model'
import { peakOf, regionOf, type Region, type Wave } from './waveData'
import { drawWave } from './waveDraw'
import { bakeEnvelopes, defaultAt, labels, preset, presets, straight, units, type Lane, type Envelopes } from './waveEnvelopeDsp'
import { runAudioJob } from './wavePitch'
import { useWaveMonitor } from './waveRepairAudio'
import { patchAudio } from './waveRepairDsp'
import './waveEnvelope.css'

type Props={region:Region;name:string;previous?:Wave;clipboard?:Wave;close:(region?:Region)=>void}
type Settings={lanes:Envelopes;mix:'previous'|'clipboard'|'original'}
type Result={source:Wave;settings:Settings;audio:Wave;peak:number}
const errorText=(e:unknown)=>e instanceof Error?e.message:String(e)
const excerpt=({left,right,rate}:Wave,a:number,b:number):Wave=>({left:left.subarray(a,b),right:right.subarray(a,b),rate})
const seconds=(n:number)=>Number(n.toFixed(4))+' s'
const lanes=Object.keys(labels) as Lane[]
const colors={level:'#ffcd72',pan:'#b2ec9b',width:'#8ce6f7',scratch:'#f69b9e',mix:'#d8b3ff'}
function describe(lane:Lane,v:number,duration:number) {
  const signed=Math.round((v-.5)*200)
  if(lane==='level')return v?(20*Math.log10(v*2)).toFixed(1)+' dB':'−∞ dB'
  if(lane==='pan')return signed?Math.abs(signed)+'% '+(signed>0?'left':'right'):'Center'
  if(lane==='width')return signed===100?'Mono':(100-signed)+'% width'
  if(lane==='scratch')return seconds(v*duration)
  return Math.round(v*100)+'% source'
}

export function WaveEnvelope({region,name,previous,clipboard,close}:Props) {
  const {wave}=region,[a,b]=regionOf(region)
  const total=b-a,duration=total/wave.rate
  const source=useMemo(()=>excerpt(wave,a,b),[wave,a,b])
  const prior=useMemo(()=>previous&&previous.rate===wave.rate&&previous.left.length===wave.left.length?
    excerpt(previous,a,b):undefined,[wave,previous,a,b])
  const copied=clipboard&&clipboard.rate===wave.rate&&clipboard.left.length>=total?clipboard:undefined
  const [state,set]=useState<Settings>({lanes:{},mix:prior?'previous':copied?'clipboard':'original'})
  const [layer,choose]=useState<Lane>('level')
  const [past,undo]=useState<Settings[]>([]),[future,redo]=useState<Settings[]>([])
  const [index,mark]=useState(0)
  const [copy,store]=useState<Curve>()
  const [paint,pencil]=useState(false)
  const [snap,grid]=useState(0)
  const [offset,move]=useState(0)
  const [result,save]=useState<Result>()
  const [error,fail]=useState('')
  const [busy,report]=useState<number>()
  const [readout,hint]=useState('')
  const [area,resize]=useState({width:800,height:280,x:0,px:800/units})
  const canvas=useRef<HTMLCanvasElement>(null)
  const ref=useRef<HTMLElement>(null),cursor=useRef<HTMLElement>(null)
  const task=useRef<AbortController|null>(null)
  const count=Math.min(wave.rate*10,total),end=offset+count
  const listen=useMemo(()=>excerpt(source,offset,end),[source,offset,end])
  const fresh=result?.source===listen&&result.settings===state
  const monitor=useWaveMonitor(listen,result?.source===listen?result.audio:undefined,cursor,fail)
  const reference=state.mix==='previous'?prior:state.mix==='clipboard'?copied:source
  const points=state.lanes[layer]??straight(layer)
  const which=clamp(index,0,points.length-1),point=points[which]!
  const {d,dots,handles}=geometry(points,defaultAt(layer,0),area)
  const active=Object.values(state.lanes).some(p=>!!p?.length)
  const rendering=busy!==undefined
  useLayoutEffect(()=>{
    ref.current?.focus({preventScroll:true})
    const el=canvas.current!
    function update(){
      const width=el.clientWidth,height=el.clientHeight
      if(width<2||height<20)return
      resize({width,height,x:0,px:width/units})
      drawWave(el,source,[0,total],'wave')
    }
    const observer=new ResizeObserver(update)
    observer.observe(el)
    update()
    return ()=>{observer.disconnect();task.current?.abort()}
  },[source,total])
  useEffect(()=>{
    if(rendering)return
    const request=new AbortController()
    const timer=window.setTimeout(()=>{
      void runAudioJob(bakeEnvelopes(source,state.lanes,reference,[offset,end]),request.signal,()=>{}).then(audio=>{
        if(!request.signal.aborted)save({source:listen,settings:state,audio,peak:peakOf(audio)})
      }).catch(e=>{if(!request.signal.aborted)fail(errorText(e))})
    },55)
    return ()=>{clearTimeout(timer);request.abort()}
  },[source,state,reference,listen,offset,end,rendering])
  function saveUndo(){undo([state,...past].slice(0,64));redo([])}
  function change(next:Settings,continued=false) {
    if(!continued)saveUndo()
    set(next)
    fail('')
  }
  function write(next?:Curve,continued=false){
    change({...state,lanes:{...state.lanes,[layer]:next?.length?next:undefined}},continued)
  }
  function history(forward:boolean) {
    const list=forward?future:past
    if(!list.length)return
    if(forward){undo([state,...past]);redo(future.slice(1))}
    else {redo([state,...future]);undo(past.slice(1))}
    set(list[0]!)
  }
  function remove(i:number){
    write(points.filter((_,n)=>i!==n))
    mark(Math.max(0,i-1))
  }
  function stamp(time:number,value:number,free:boolean) {
    const grid=snap&&!free?units/snap:.01
    return {step:clamp(Math.round(time/grid)*grid,0,units),value:clamp(value,0,1)}
  }
  function gesture(e:Pointer<HTMLDivElement>) {
    if(e.button!==0&&e.button!==2)return
    e.preventDefault()
    const rect=e.currentTarget.getBoundingClientRect()
    const x=e.clientX-rect.left,y=e.clientY-rect.top
    const at=(dx:number,dy:number,free:boolean)=>stamp((x+dx)/area.px,pointValue(y+dy,area.height),free)
    const dot=hitPoint(points,area,x,y)
    const handle=handles.find(h=>(h.x-x)**2+(h.y-y)**2<=42)
    let moved=false
    function update(next:Curve){write(next,moved);moved=true}
    if(dot>=0&&!paint&&!e.shiftKey){
      if(e.button===2)return remove(dot)
      mark(dot)
      const p=points[dot]!
      return drag(e,(dx,dy,ev)=>{
        if(!moved&&Math.abs(dx)+Math.abs(dy)<2)return
        const q=stamp(p.step+dx/area.px,p.value-dy/(area.height-12),ev.altKey)
        if(Math.abs(dx)<3||ev.ctrlKey||ev.metaKey)q.step=p.step
        update(changed(points,dot,q))
      })
    }
    if(handle&&!paint&&!e.shiftKey){
      const i=handle.index
      mark(i)
      if(e.button===2)return write(changed(points,i,{shape:'linear',tension:0}))
      return drag(e,(_,dy)=>{
        const p=points[i]!
        const tension=dragTension(p,points[i+1]!,dy,pointValue(handle.y+dy,area.height))
        update(changed(points,i,{shape:dragShape(p),tension}))
      })
    }
    const start=at(0,0,e.altKey)
    let buffer=points,last=start
    const stroke=(p:AutomationPoint)=>{
      buffer=e.shiftKey?ramp(points,0,start,p):paint?ramp(buffer,0,last,p):ramp(points,0,p,p)
      last=p
      mark(afterStep(buffer,p.step)-1)
      update(buffer)
    }
    stroke(start)
    drag(e,(dx,dy,ev)=>stroke(at(dx,dy,ev.altKey)))
  }
  async function apply(){
    if(rendering||!active)return
    monitor.stop()
    const work=task.current=new AbortController()
    report(0)
    try {
      const audio=fresh&&count===total?result.audio:
        await runAudioJob(bakeEnvelopes(source,state.lanes,reference),work.signal,report)
      if(!work.signal.aborted)close(patchAudio(region,audio))
    } catch(e){if(!work.signal.aborted){fail(errorText(e));report(undefined)}}
    finally{if(task.current===work)task.current=null}
  }
  function cancel(){task.current?.abort();close()}
  function keyboard(e:KeyboardEvent<HTMLElement>){
    e.stopPropagation()
    const key=e.key.toLowerCase(),mod=e.ctrlKey||e.metaKey
    if(key==='escape')cancel()
    else if(key==='tab'){
      const buttons=e.currentTarget.querySelectorAll<HTMLElement>('button:enabled,input:enabled,select:enabled')
      if(e.shiftKey&&(e.target===buttons[0]||e.target===ref.current))buttons[buttons.length-1]?.focus()
      else if(!e.shiftKey&&e.target===buttons[buttons.length-1])buttons[0]?.focus()
      else return
    }
    else if(rendering)return
    else if(mod&&key==='z')history(e.shiftKey)
    else if(mod&&key==='y')history(true)
    else if(mod&&key==='e')void apply()
    else if(e.target instanceof HTMLInputElement||e.target instanceof HTMLSelectElement)return
    else if(key===' '){if(!e.repeat)void monitor.play()}
    else if(key==='delete'||key==='backspace')remove(which)
    else if(mod&&key==='c')store(points)
    else if(mod&&key==='v'&&copy)write(copy)
    else return
    e.preventDefault()
  }
  function field(key:'step'|'value') {
    const seconds=key==='step'
    const scale=seconds?duration/units:100
    return <label>{seconds?'Time':'Level'}
      <input key={layer+'-'+which+'-'+point[key]} type="number" min="0" max={seconds?duration:100}
        step="any" aria-label={seconds?'Point time':'Point level'} defaultValue={Number((point[key]*scale).toFixed(6))}
        onKeyDown={e=>{if(e.key==='Enter')e.currentTarget.blur()}}
        onBlur={e=>{
          const v=clamp(e.target.valueAsNumber/scale,0,seconds?units:1)
          e.target.value=String(point[key]*scale)
          if(Number.isFinite(v)&&Math.abs(v-point[key])>1e-7)write(changed(points,which,{[key]:v}))
        }}/>{seconds?'s':'%'}
    </label>
  }
  return <section ref={ref} tabIndex={-1} onKeyDown={keyboard} onKeyUp={e=>e.stopPropagation()} role="dialog"
    aria-label="Audio envelopes" aria-modal="true" className="daw-wave dw-env">
    <header><Spline size={16}/> Envelopes <b>{name}</b>
      <button onClick={cancel} title="Close envelopes"><X size={15}/></button>
    </header>
    <div className="dw-wav-scroll">
      <div className="dw-wav-tools" inert={rendering}>
        <div className="dw-wav-block">
          <button title="Loop preview" aria-pressed={monitor.loop} onClick={()=>monitor.repeat(!monitor.loop)}><Repeat size={14}/></button>
          <button title="Preview envelopes (Space)" aria-pressed={monitor.playing} onClick={()=>void monitor.play()}>
            {monitor.playing?<Square size={12}/>:<Play size={13}/>}
          </button>
          <button title="Bypass envelopes" aria-pressed={monitor.original} onClick={()=>monitor.bypass(!monitor.original)}>Original</button>
        </div>
        <div className="dw-wav-block">
          <button title="Undo envelope" disabled={!past.length} onClick={()=>history(false)}><Undo2 size={14}/></button>
          <button title="Redo envelope" disabled={!future.length} onClick={()=>history(true)}><Redo2 size={14}/></button>
        </div>
        <div className="dw-wav-block">
          {lanes.map(id=><button key={id} aria-pressed={id===layer} onClick={()=>{choose(id);mark(0)}}>
            <i style={{background:state.lanes[id]?colors[id]:undefined}}/>{labels[id]}
          </button>)}
        </div>
        <select aria-label="Envelope preset" value="" onChange={e=>{write(preset(e.target.value));mark(0)}}>
          <option value="" disabled>Preset</option>
          {presets[layer].map(name=><option key={name}>{name}</option>)}
        </select>
      </div>
      <div className="dw-wav-tools secondary" inert={rendering}>
        <div className="dw-wav-block">
          <button title="Move or insert a point" aria-pressed={!paint} onClick={()=>pencil(false)}><Spline size={14}/> Points</button>
          <button title="Freehand envelope" aria-pressed={paint} onClick={()=>pencil(true)}><Pencil size={13}/> Draw</button>
        </div>
        <label>Snap <select aria-label="Envelope divisions" value={snap} onChange={e=>grid(+e.target.value)}>
          {[0,4,8,12,16,24,32,64].map(n=><option key={n} value={n}>{n?'1/'+n:'Off'}</option>)}
        </select></label>
        <div className="dw-wav-block">
          <button title="Copy curve" onClick={()=>store(points)}><Copy size={13}/></button>
          <button title="Paste curve" disabled={!copy} onClick={()=>write(copy)}><ClipboardPaste size={14}/></button>
          <button title="Reset envelope" disabled={!state.lanes[layer]} onClick={()=>write()}><RotateCcw size={13}/> Reset</button>
        </div>
        {layer==='mix'&&<label>Source <select value={state.mix} onChange={e=>change({...state,mix:e.target.value as Settings['mix']})}>
          <option value="original">Original</option>
          <option value="previous" disabled={!prior}>Previous edit</option>
          <option value="clipboard" disabled={!copied}>Clipboard</option>
        </select></label>}
        {count<total&&<label>Listen from <input aria-label="Preview start" type="range" min={0} max={total-count}
          value={offset} onChange={e=>move(+e.target.value)}/>{seconds(offset/wave.rate)}</label>}
      </div>
      <div className="dw-wav-info"><span>{labels[layer]}</span><span>{readout||describe(layer,point.value,duration)}</span>
        <b>{seconds(a/wave.rate)} – {seconds(b/wave.rate)} · {wave.rate} Hz</b>
        <strong className={fresh&&result.peak>1?'over':''}>{fresh?(result.peak?(20*Math.log10(result.peak)).toFixed(1):'−∞')+' dBFS':'Preview…'}</strong>
      </div>
      <div className="dw-env-ruler">{Array.from({length:8},(_,i)=><span key={i}>{seconds(duration*i/8)}</span>)}</div>
      <div className="dw-env-plot" inert={rendering} style={{color:colors[layer],backgroundSize:(100/(snap||16))+'% 100%, 100% 12.5%'}}
        onPointerDown={gesture} onPointerLeave={()=>hint('')}
        onPointerMove={e=>{
          const rect=e.currentTarget.getBoundingClientRect()
          hint(seconds((e.clientX-rect.left)/area.width*duration)+' · '+describe(layer,pointValue(e.clientY-rect.top,area.height),duration))
        }}>
        <canvas ref={canvas} aria-hidden="true"/>
        <div className="dw-env-span" style={{left:offset/total*100+'%',width:count/total*100+'%'}}><i hidden ref={cursor}/></div>
        <svg width={area.width} height={area.height} aria-label={labels[layer]+' curve'}>
          <path d={d+' V'+area.height+' H-7Z'} fill="currentColor" opacity={.14}/>
          <path d={d} fill="none" stroke="currentColor" strokeWidth={1.7}/>
          {handles.map(p=><circle key={p.index} cx={p.x} cy={p.y} r={3.8} stroke="currentColor" fill="#213044" strokeWidth={1.5}>
            <title>Drag for curve tension · Right-click to reset</title>
          </circle>)}
          {dots.map(p=><circle key={p.index} cx={p.x} cy={p.y} r={p.index===which?5:4} fill="currentColor"
            stroke={p.index===which?'white':'#223344'} strokeWidth={1.4}/>)}
        </svg>
      </div>
      <div className="dw-wav-tools" inert={rendering}>
        <div className="dw-wav-block">
          <button title="Previous point" disabled={!which} onClick={()=>mark(which-1)}><ChevronLeft size={13}/></button>
          <span>{which+1} / {points.length}</span>
          <button title="Next point" disabled={which===points.length-1} onClick={()=>mark(which+1)}><ChevronRight size={13}/></button>
        </div>
        {field('step')}{field('value')}
        <label>Shape <select value={point.shape??'linear'} disabled={which===points.length-1} onChange={e=>
          write(changed(points,which,{shape:e.target.value as Shape,tension:defaultTension(e.target.value as Shape)}))}>
          {shapes.map(s=><option value={s} key={s}>{shapeLabels[s]}</option>)}
        </select></label>
        <label>Tension <input type="range" min={-1} max={1} step={.001} disabled={which===points.length-1||point.shape==='hold'}
          value={point.tension??0} onPointerDown={saveUndo}
          onKeyDown={e=>{if(!e.repeat&&/^(Arrow(Up|Down|Left|Right)|Page(Up|Down)|Home|End)$/.test(e.key))saveUndo()}}
          onChange={e=>write(changed(points,which,{shape:dragShape(point),tension:+e.target.value}),true)}/>
          {Math.round((point.tension??0)*100)}%</label>
        <button title="Remove point" onClick={()=>remove(which)}><Trash2 size={13}/></button>
      </div>
      {error&&<p role="alert">{error}</p>}
      <footer>
        <small>Drag points or curve handles · Shift-drag for a line · Alt for free placement · Right-click a point to remove</small>
        <button onClick={cancel}>Cancel</button>
        <button className="primary" title="Apply all envelopes (Ctrl+E)" disabled={!active||rendering} onClick={()=>void apply()}>
          {rendering?Math.floor(100*busy)+'%':'Apply envelopes'}
        </button>
      </footer>
    </div>
  </section>
}
