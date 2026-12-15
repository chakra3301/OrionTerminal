import { useEffect,useMemo,useRef,useState,type MouseEvent } from 'react'
import { clamp,uid,type Effect,type Automation } from './model'
import { settings } from './fx'
import { drag } from './controls'
import { impulseData } from './fxImpulse'
import { loadResponse } from './fxRelink'
import { inspectSlot } from './fxStudioScope'
import { AutomateEffect,type MixerControls } from './MixerLevel'
import { libraryTransfer } from './LibraryTree'
import type { Library } from './library'

type Patch=(values:Partial<Effect>,group?:string)=>void
type SetValue=(value:number,group?:string)=>void
export type DeckProps={mixer?:MixerControls;insert?:number;slot?:number;lanes?:Automation[];library?:Library}

export function LoopDisplay({fx,patch}:{fx:Effect;patch:Patch}){
  const ref=useRef<HTMLCanvasElement>(null)
  const current=useRef(fx)
  current.current=fx
  const limiter=fx.type==='emphasizer'
  useEffect(()=>{
    const canvas=ref.current!,ctx=canvas.getContext('2d')
    if(!ctx)return
    let timer=0
    const render=()=>{
      clearTimeout(timer)
      const w=canvas.clientWidth,h=canvas.clientHeight
      if(canvas.width!==w)canvas.width=w
      if(canvas.height!==h)canvas.height=h
      ctx.clearRect(0,0,w,h)
      const state=inspectSlot(current.current)
      if(limiter){
        const width=Math.max(0,w-99)
        ctx.font='11px system-ui';ctx.textBaseline='middle'
        for(let i=0;i<3;i++){
          const y=(i+.5)*h/3,v=state?.[i]??0,gr=i===2
          const db=20*Math.log10(Math.max(1e-6,gr?1-v:v))
          const size=width*clamp(gr?-db/24:1+db/60,0,1)
          ctx.fillStyle='#acc8d7'
          ctx.fillText(['Left','Right','GR'][i]!,4,y)
          ctx.fillText(db<=-120?'−∞ dB':db.toFixed(1)+' dB',w-52,y)
          ctx.fillStyle='#101e28';ctx.fillRect(39,y-6,width,12)
          ctx.fillStyle=gr?'#ffc98a':'#98edbd';ctx.fillRect(39+(gr?width-size:0),y-6,size,12)
        }
      }else{
        for(let i=0;i<16;i++){
          ctx.fillStyle=i%4?'#9bdfff16':'#bddfff2d';ctx.fillRect(w*i/16,0,1,h)
        }
        ctx.fillStyle='#a1d7ea'
        for(let i=0;i<256;i++){
          const bin=4+((state?.[0]??0)+1+i)%256
          const level=Math.min(1,state?.[bin]??0)*h*.41
          ctx.fillRect(i*w/256,h/2-level,Math.ceil(w/256),1+2*level)
        }
        ctx.fillStyle=(state?.[3]??0)>.05?'#9cefa8':'#475968'
        ctx.fillRect(w-6,0,6,h)
        for(let j=0;j<2;j++){
          const x=w*(1+(state?.[j+1]??-1))
          if(x<=0)continue
          ctx.fillStyle=j?'#e6b684':'#a4ebb6'
          ctx.fillRect(x-2,j*h/2,3,h/2)
        }
        ctx.fillStyle='#cee3ed';ctx.font='10px system-ui';ctx.textBaseline='top'
        ctx.fillText('Loop A',6,5);ctx.fillText('Loop B',6,h-16)
      }
      timer=window.setTimeout(render,state?40:150)
    }
    const watch=new ResizeObserver(render)
    watch.observe(canvas)
    render()
    return ()=>{watch.disconnect();clearTimeout(timer)}
  },[limiter])
  function trigger(a:boolean,b:boolean){
    const params={...fx.params}
    if(a)params.clickA=((params.clickA??0)+1)%65536
    if(b)params.clickB=((params.clickB??0)+1)%65536
    patch({params})
  }
  return <div className="dw-loop-display">
    <canvas ref={ref} aria-label={limiter?'Output and gain reduction':'Loop history'}
      title={limiter?'Stereo levels · gain reduction':'Click above or below the waveform for one loop, or in the center for both'}
      onClick={limiter?undefined:e=>{
        const area=e.currentTarget.getBoundingClientRect(),y=(e.clientY-area.top)/area.height
        trigger(y<.64,y>.36)
      }}/>
    {!limiter&&<div className="dw-loop-triggers">{['Catch A','Both','Catch B'].map((label,i)=>
      <button key={label} className="dw-studio-action" onClick={()=>trigger(i!==2,i!==0)}>{label}</button>)}</div>}
  </div>
}

export function RecordDeck({fx,patch,mixer,insert=0,slot=0,lanes,library}:DeckProps & {fx:Effect;patch:Patch}){
  const current=useRef(fx)
  current.current=fx
  const input=useRef<HTMLInputElement>(null),arm=useRef<HTMLDivElement>(null),disc=useRef<HTMLDivElement>(null)
  const [busy,loading]=useState(false),[error,report]=useState('')
  const [over,highlight]=useState(false)
  const ir=fx.impulse,p=settings(fx)
  const wave=useMemo(()=>{
    if(!ir)return ''
    const [left,right]=impulseData(ir)
    const bins=new Float32Array(520)
    for(let i=0;i<ir.frames;i++){
      const n=Math.floor(i*520/ir.frames)
      bins[n]=Math.max(bins[n]!,Math.abs(left[i]!),Math.abs(right[i]!))
    }
    return Array.from(bins,(v,i)=>'M'+i+' '+(50-v*47).toFixed(1)+'v'+(1+v*94).toFixed(1)).join('')
  },[ir?.pcm])
  useEffect(()=>{
    let timer=0
    const render=()=>{
      const state=inspectSlot(current.current)
      const n=state?.[0]??current.current.params?.position??0
      if(arm.current)arm.current.style.left=(n*100)+'%'
      if(disc.current)disc.current.style.transform='rotate('+n*360+'deg)'
      timer=window.setTimeout(render,30)
    }
    render()
    return ()=>clearTimeout(timer)
  },[])
  async function load(file:File|Promise<File>){
    if(busy)return
    report('');loading(true)
    try{
      const {impulse,peak}=await loadResponse(await file)
      if(input.current&&current.current.impulse?.pcm===ir?.pcm&&current.current.impulsePath===fx.impulsePath){
        patch({impulse,impulsePath:undefined,params:{...current.current.params,irPeak:peak,active:1,hold:0,speed:.75,position:0}})
      }
    }catch(e){
      if(input.current)report(e instanceof Error?e.message.replaceAll('impulse','sample'):String(e))
    }finally{if(input.current)loading(false)}
  }
  const deck=(v:number,set:SetValue,menu?:(e:MouseEvent)=>void)=><>
    <button className="dw-scratch-platter" title="Drag up or down to scratch" aria-label="Turntable"
      onContextMenu={menu} onPointerDown={e=>{
        if(e.button!==0)return
        const group=uid()
        drag(e,(_dx,dy)=>set(clamp(v-dy*(.0008+p('sensitivity')*.008),0,1),group))
      }}>
      <div ref={disc}><b>ORION</b></div>
    </button>
    <div className="dw-scratch-side">
      <div className="dw-studio-bar">
        <button className="dw-studio-action" onClick={()=>input.current?.click()} disabled={busy}>{busy?'Loading…':'Load record'}</button>
        <span>{ir?.name??fx.impulsePath??'Drop audio here · 8 s max'}</span>
        {(ir||fx.impulsePath)&&<button className="dw-studio-action" disabled={busy} onClick={()=>patch({impulse:undefined,
          impulsePath:undefined,params:{...fx.params,irPeak:1}})}>Remove</button>}
      </div>
      <div className="dw-scratch-wave" title="Drag horizontally to scratch" onContextMenu={menu} onPointerDown={e=>{
        if(e.button!==0)return
        const area=e.currentTarget.getBoundingClientRect(),group=uid()
        const seek=(x:number)=>set(clamp((x-area.left)/area.width,0,1),group)
        seek(e.clientX);drag(e,(_dx,_dy,ev)=>seek(ev.clientX))
      }}>
        <svg viewBox="0 0 520 100" preserveAspectRatio="none"><path d={wave} stroke="currentColor" strokeWidth="1.1"/></svg>
        <div ref={arm}/>
      </div>
      <div className="dw-studio-bar">
        <div className="dw-studio-tabs">{['Reverse','Pause','Forward'].map((label,i)=>
          <button key={label} onClick={()=>patch({params:{...fx.params,active:1,hold:i===1?1:0,speed:.25+i*.25}})}
            aria-pressed={(p('hold')||p('speed')===.5?1:p('speed')<.5?0:2)===i}>{label}</button>)}</div>
        {ir?<span>{(ir.frames/44100).toFixed(2)} s</span>:<span>{fx.impulsePath?'Missing sample · drop a replacement':'Load a sample and start playback'}</span>}
      </div>
    </div>
  </>
  return <>
    <div className="dw-scratch" data-over={over} onDragOver={e=>{
      if(e.dataTransfer.types.includes('Files')||e.dataTransfer.types.includes(libraryTransfer)){
        e.preventDefault();e.stopPropagation();highlight(true)
      }
    }} onDragLeave={()=>highlight(false)} onDrop={e=>{
      e.preventDefault();e.stopPropagation();highlight(false)
      const file=e.dataTransfer.files[0],id=e.dataTransfer.getData(libraryTransfer)
      const entry=/^\d+$/.test(id)&&library?.entries[Number(id)]
      if(file)void load(file)
      else if(entry)void load(entry.file())
    }}>
      {mixer?<AutomateEffect controls={mixer} lanes={lanes} insert={insert} slot={slot} fx={fx} parameter="position">
        {deck}
      </AutomateEffect>:deck(p('position'),(position,g)=>patch({params:{...current.current.params,position}},g))}
    </div>
    <input type="file" ref={input} hidden aria-label="Record sample file" accept=".wav,.aif,.aiff,.aifc,.mp3,.flac,.wv" onChange={e=>{
      const file=e.currentTarget.files?.[0];e.currentTarget.value=''
      if(file)void load(file)
    }}/>
    {error&&<span role="alert">{error}</span>}
  </>
}
