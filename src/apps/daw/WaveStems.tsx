import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { AudioLines, Layers, Play, Repeat, RotateCcw, Square, X } from 'lucide-react'
import type { Channel } from './model'
import { peakOf, regionOf, type Region, type Wave } from './waveData'
import { drawWave } from './waveDraw'
import { runAudioJob } from './wavePitch'
import { useWaveMonitor } from './waveRepairAudio'
import { blendStems, splitStems, stemDefaults, stemFiles, stemNames, stemNormalization, type StemSettings } from './waveStemsDsp'
import './waveStems.css'

type Props={region:Region;name:string;placement?:Channel;close:()=>void;send:(files:File[],muteOriginal?:boolean)=>Promise<void>}
type Preview={settings:StemSettings;offset:number;audio:Wave[];peaks:number[]}
const db=(peak:number)=>!peak?'−∞':(20*Math.log10(peak)).toFixed(1)
const errorText=(e:unknown)=>e instanceof Error?e.message:String(e)
const adjust=<T,>(values:T[],i:number,next:T)=>values.map((v,j)=>i===j?next:v)
const seconds=(frames:number,rate:number)=>(frames/rate).toFixed(2)+' s'
const colors=['#f5b47b','#9ad9ab','#9dcbee','#cdafe8']
function Waveform({wave}:{wave?:Wave}){
  const canvas=useRef<HTMLCanvasElement>(null)
  useLayoutEffect(()=>{
    if(!wave)return
    const node=canvas.current!
    const paint=()=>drawWave(node,wave,[0,wave.left.length],'wave')
    const observer=new ResizeObserver(paint)
    observer.observe(node)
    paint()
    return ()=>observer.disconnect()
  },[wave])
  return <canvas ref={canvas} aria-hidden="true"/>
}

export function WaveStems({region,name,placement,close,send}:Props){
  const [a,b]=regionOf(region)
  const source=useMemo(()=>{
    const {left,right,rate}=region.wave
    return {left:left.subarray(a,b),right:right.subarray(a,b),rate}
  },[region,a,b])
  const {rate}=source,length=b-a
  const normalize=useMemo(()=>stemNormalization(source,placement),[source,placement])
  const [params,set]=useState(stemDefaults)
  const [offset,move]=useState(0)
  const [result,save]=useState<Preview>()
  const [gains,volume]=useState(()=>stemNames.map(()=>0))
  const [enabled,enable]=useState(()=>stemNames.map(()=>true))
  const [solo,listen]=useState<number>()
  const [muteOriginal,mute]=useState(false)
  const [error,fail]=useState('')
  const [progress,report]=useState<number>()
  const [sending,importing]=useState(false)
  const cursor=useRef<HTMLElement>(null),ref=useRef<HTMLElement>(null)
  const task=useRef<AbortController|null>(null)
  const busy=progress!==undefined
  const count=enabled.filter(Boolean).length
  const end=Math.min(length,offset+rate*8)
  const original=useMemo(()=>{
    const cut=(data:Wave['left'])=>{
      const part=data.subarray(offset,end)
      return normalize===1?part:part.map(n=>n*normalize)
    }
    return {left:cut(source.left),right:cut(source.right),rate}
  },[source,rate,offset,end,normalize])
  const preview=useMemo(()=>result?.offset===offset?
    blendStems(result.audio,solo===undefined?enabled:enabled.map((_,i)=>i===solo),gains):undefined,
    [result,offset,solo,gains,enabled])
  const monitor=useWaveMonitor(original,preview,cursor,fail)
  const fresh=!!result&&result.offset===offset&&result.settings===params
  const size=(length*4+44)*count/1024**2
  useLayoutEffect(()=>{
    ref.current?.focus({preventScroll:true})
    return ()=>task.current?.abort()
  },[])
  useEffect(()=>{
    if(busy)return
    const work=new AbortController()
    const timer=window.setTimeout(()=>{
      void runAudioJob(splitStems(source,params,normalize,[offset,end]),work.signal,()=>{}).then(audio=>{
        if(!work.signal.aborted)save({audio,settings:params,offset,peaks:audio.map(w=>peakOf(w))})
      }).catch(e=>{if(!work.signal.aborted)fail(errorText(e))})
    },65)
    return ()=>{work.abort();clearTimeout(timer)}
  },[source,params,offset,end,normalize,busy])
  function cancel(){
    if(sending)return
    if(!task.current)return close()
    task.current.abort()
    task.current=null
    report(undefined)
  }
  async function place(){
    if(task.current||!count||!fresh||size>170)return
    monitor.stop()
    fail('')
    report(0)
    const request=task.current=new AbortController()
    try{
      const files=await runAudioJob(stemFiles(source,name,params,normalize,enabled,gains),request.signal,report)
      if(request.signal.aborted)return
      importing(true)
      await send(files,!!placement&&muteOriginal)
      if(!request.signal.aborted){report(undefined);importing(false)}
    }catch(e){
      if(!request.signal.aborted){fail(errorText(e));report(undefined);importing(false)}
    }finally{if(task.current===request)task.current=null}
  }
  function keyboard(e:KeyboardEvent<HTMLElement>){
    e.stopPropagation()
    const key=e.key.toLowerCase()
    if(key==='escape')cancel()
    else if(key==='tab'){
      const buttons=e.currentTarget.querySelectorAll<HTMLElement>('button:enabled:not([inert] *),input:enabled:not([inert] *)')
      if(e.shiftKey&&(e.target===buttons[0]||e.target===ref.current))buttons[buttons.length-1]?.focus()
      else if(!e.shiftKey&&e.target===buttons[buttons.length-1])buttons[0]?.focus()
      else return
    }
    else if(busy)return
    else if(key===' '&&!(e.target instanceof HTMLInputElement&&e.target.type==='checkbox')){
      if(!e.repeat)void monitor.play()
    }
    else if(key>='1'&&key<='4'&&key.length===1)listen(solo===+key-1?undefined:+key-1)
    else return
    e.preventDefault()
  }
  const control=(key:keyof StemSettings,label:string,min=0,max=100)=><label>{label}
    <input type="range" min={min} max={max} value={params[key]} aria-label={label} onChange={e=>set({...params,[key]:+e.target.value})}
      onDoubleClick={()=>set({...params,[key]:stemDefaults[key]})}/>
    <output>{params[key]+(key==='bass'?' Hz':'%')}</output>
  </label>
  return <section ref={ref} tabIndex={-1} role="dialog" aria-modal="true" aria-label="Separate stems" className="daw-wave dw-stems"
    onKeyDown={keyboard} onKeyUp={e=>e.stopPropagation()}>
    <header><Layers size={16}/> Separate stems <b>{name}</b>
      <button title="Close stem editor" disabled={sending} onClick={cancel}><X size={16}/></button>
    </header>
    <div className="dw-wav-scroll">
      <div className="dw-wav-tools" inert={busy}>
        <div className="dw-wav-block">
          <button title="Loop preview" aria-pressed={monitor.loop} onClick={()=>monitor.repeat(!monitor.loop)}><Repeat size={14}/></button>
          <button title="Preview stems (Space)" aria-pressed={monitor.playing} disabled={!preview&&!monitor.original&&!monitor.playing}
            onClick={()=>void monitor.play()}>{monitor.playing?<Square size={11}/>:<Play size={13}/>} Listen</button>
          <button title="Hear original mix" aria-pressed={monitor.original} onClick={()=>monitor.bypass(!monitor.original)}>Original</button>
        </div>
        {control('drums','Percussion')}{control('bass','Bass cutoff',70,340)}{control('focus','Center focus')}
        <button title="Reset separation and levels" onClick={()=>{
          set(stemDefaults);listen(undefined);enable(stemNames.map(()=>true));volume(stemNames.map(()=>0))
        }}><RotateCcw size={12}/> Reset</button>
      </div>
      <div className="dw-wav-info">
        <AudioLines size={13}/>{seconds(length,rate)} · {rate} Hz
        <span>{placement?'Linked placement':region.selection[0]!==region.selection[1]?'Selection':'Full sample'}</span>
        <b>{!fresh?'Analyzing…':monitor.original?'Original mix':solo===undefined?'Selected stems':stemNames[solo]+' solo'}</b>
        <span>{seconds(offset,rate)} – {seconds(end,rate)}</span>
      </div>
      {length>rate*8&&<label className="dw-stem-locator">Preview start
        <input type="range" aria-label="Preview start" min={0} max={length-rate*8} value={offset} disabled={busy}
          onChange={e=>move(+e.target.value)}/>
      </label>}
      <div className="dw-stem-lanes" inert={busy}>
        {stemNames.map((label,i)=>{
          const selected=solo===undefined?enabled[i]:solo===i
          const gain=gains[i]!
          const peak=(result?.peaks[i]??0)*10**(gain/20)
          return <div className="dw-stem-lane" key={label} data-active={!!selected} style={{color:colors[i]}}>
            <div className="dw-stem-panel">
              <label title="Send this stem to the Playlist">
                <input type="checkbox" checked={enabled[i]} onChange={e=>enable(adjust(enabled,i,e.target.checked))}/>{label}
              </label>
              <button title={'Solo '+label+' ('+(i+1)+')'} aria-label={'Solo '+label}
                aria-pressed={solo===i} onClick={()=>listen(solo===i?undefined:i)}>S</button>
              <input type="range" min={-24} max={6} step={.25} aria-label={label+' gain'} value={gain}
                onDoubleClick={()=>volume(adjust(gains,i,0))} onChange={e=>volume(adjust(gains,i,+e.target.value))}/>
              <output>{gain>0?'+':''}{gain} dB</output>
            </div>
            <div className="dw-stem-preview">
              <Waveform wave={result?.audio[i]}/>
              <span className={peak>1?'hot':''}>{fresh?db(peak)+' dBFS':''}</span>
            </div>
          </div>
        })}
        <div className="dw-stem-head"><i ref={cursor} hidden/></div>
      </div>
      <div className="dw-stem-info">
        Spectral separation estimates each part. Center lead includes centered instruments. Check tracks to send and use 1–4 to solo.
      </div>
      {(error||size>170)&&<p role="alert">{size>170?'Over 170 MiB. Select fewer tracks or a shorter range.':error}</p>}
      <footer>
        {placement&&<label><input type="checkbox" checked={muteOriginal} disabled={busy}
          onChange={e=>mute(e.target.checked)}/> Mute original clip</label>}
        <small>{busy?(sending?'Sending audio…':'Separating · '+Math.floor(progress*100)+'%'):count+' tracks · '+size.toFixed(1)+' MiB'}</small>
        <button disabled={sending} onClick={cancel}>{busy?'Stop':'Cancel'}</button>
        <button className="primary" disabled={!fresh||busy||!count||size>170} onClick={()=>void place()}>Send stems to Playlist</button>
      </footer>
    </div>
  </section>
}
