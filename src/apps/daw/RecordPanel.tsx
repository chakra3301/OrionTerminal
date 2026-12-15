import { useEffect, useState, useSyncExternalStore } from 'react'
import { AudioLines, Mic } from 'lucide-react'
import { CaptureMatrix } from './CaptureMatrix'
import { channelPins, maxPins, multiPlan, suggestedRoutes } from './captureRoutes'
import { audioInputs, nativeCapture, type AudioInput, type CaptureSettings, type Readout } from './capture'
import { Dialog } from './controls'
import { clamp, type Project } from './model'
import { printable } from './printCapture'
import { capturePlan, type CaptureRoute, type TakeMode } from './takePlan'
import { PitchMonitorPanel, PitchReadout } from './PitchMonitorPanel'
import { monitorDefaults } from './pitchMonitor'
import type { TimeRange } from './audioPlan'

const time=(seconds:number)=>Math.floor(seconds/60)+':'+String(Math.floor(seconds%60)).padStart(2,'0')
export function InputMeter({display}:{display:Readout}) {
  const frame=useSyncExternalStore(display.subscribe,display.get)
  const db=20*Math.log10(Math.max(frame.peak,.0001))
  return <div className="dw-input-meter">
    <span>{frame.lead>0?'Count-in '+Math.ceil(frame.lead)+'s':'Recording '+time(frame.seconds)}</span>
    <div title={time(frame.remaining)+' available'}>
      <i style={{width:(100-clamp(100+db*2,0,100))+'%'}}/>
    </div>
    <small>{db<=-80?'−∞':db.toFixed(1)} dB</small>
    {frame.routes.length>0&&<section className="dw-capture-levels">
      {frame.routes.map(r=><span key={r.bus} title={'Input '+r.input+' → Insert '+r.bus+' · '+(20*Math.log10(Math.max(1e-4,r.peak))).toFixed(1)+' dB'}>
        <b>{r.bus}</b><em className={r.peak>=.999?'clip':''} style={{width:clamp(100+40*Math.log10(Math.max(r.peak,.0001)),0,100)+'%'}}/>
      </span>)}
    </section>}
    <PitchReadout frame={frame} mute={display.mute}/>
  </div>
}

type Props={waitForInput?:boolean;armed?:number[];last?:{device:string|number;routes:CaptureRoute[]};beats:number;bar:number; close:()=>void; start:(s:CaptureSettings)=>void; project:Project;step:number;range?:TimeRange;loop:boolean;bus?:number;arm:(n?:number)=>void}
export function RecordPanel({waitForInput=false,armed=[],last,beats,bar,close,start,project,step,range,loop,bus,arm}:Props) {
  const buses=project.inserts
  const [multi,multitrack]=useState(armed.length>1)
  const [routes,assign]=useState(()=>suggestedRoutes(project,armed))
  const changes=(rows:CaptureRoute[])=>{assign(rows);setError('')}
  const [mode,setMode]=useState<TakeMode>(range?loop?'passes':'punch':'linear')
  const [bars,setBars]=useState(1)
  const [print,setPrint]=useState(false)
  const enabled=printable(project,bus)
  const [inputs,setInputs]=useState<AudioInput[]>()
  const [error,setError]=useState('')
  const [selected,select]=useState(0)
  const [first,setFirst]=useState(0)
  const [channels,setChannels]=useState<1|2>(1)
  const [bits,setBits]=useState<16|24>(24)
  const [count,setCount]=useState(beats)
  const [wait,setWait]=useState(waitForInput)
  const [monitor,setMonitor]=useState(monitorDefaults)
  const [offset,setOffset]=useState('0')
  const [refresh,reload]=useState(0)
  useEffect(()=>{
    let active=true
    setError('')
    setInputs(undefined)
    void audioInputs().then(rows=>{
      if(!active)return
      const match=last&&armed.length>1&&last.routes.length===armed.length&&last.routes.every((r,i)=>r.bus===armed[i])
      const previous=match?rows.findIndex(row=>row.id===last.device):-1
      if(match&&previous>=0)assign(last.routes)
      select(previous>=0?previous:Math.max(0,rows.findIndex(row=>row.active)))
      setInputs(rows)
      setChannels(1)
      setFirst(0)
    }).catch(e=>{if(active)setError(String(e))})
    return ()=>{active=false}
  },[refresh])
  const input=inputs?.[selected]
  const available=nativeCapture?input?.channels??0:maxPins
  const width=multi?routes.reduce((sum,r)=>sum+r.channels,0):channels
  const seconds=input&&input.rate&&width?(96*1024*1024-64)/(input.rate*width*(bits/8)):0
  let warning=''
  if(input&&multi)try{channelPins(routes,available)}catch(e){warning=e instanceof Error?e.message:String(e)}
  return <Dialog title="Record audio" close={close}>
    <div className={input?'dw-record-dual':undefined}><div className="dw-record-input">
      <div className="dw-record-source"><Mic size={15}/><strong>{nativeCapture?'Core Audio':'Audio input'}</strong>
        <button onClick={()=>reload(refresh+1)}>Refresh devices</button></div>
      {!input?<p>{error||(inputs?'No input devices found. Connect an audio input and refresh.':'Checking audio devices…')}</p>:<>
        <div className="dw-record-kind" role="group" aria-label="Input configuration">
          <button aria-pressed={!multi} onClick={()=>{multitrack(false);setError('')}}>Single input</button>
          <button aria-pressed={multi} onClick={()=>{multitrack(true);setError('');setMonitor(monitorDefaults)}}>Multitrack</button>
        </div>
        <label>Device<select value={selected} onChange={e=>{
          select(+e.target.value)
          setFirst(0)
          setChannels(1)
          setError('')
        }}>
          {inputs?.map((row,i)=><option key={i} value={i}>{row.name}{row.active&&nativeCapture?' · Default':''}</option>)}
        </select></label>
        {!multi&&<><label>Input<select value={first+'-'+channels} onChange={e=>{
          const [a,b]=e.target.value.split('-')
          setFirst(Number(a))
          setChannels(b==='1'?1:2)
        }}>
          {Array.from({length:nativeCapture?input.channels:1},(_,i)=><option key={i} value={i+'-1'}>{nativeCapture?'Mono · Input '+(i+1):'Mono'}</option>)}
          {Array.from({length:Math.floor(input.channels/2)},(_,i)=><option key={i} value={i*2+'-2'}>Stereo · {i*2+1} + {i*2+2}</option>)}
        </select></label>
        <label>Route take to<select value={bus??''} onChange={e=>arm(e.target.value===''?undefined:Number(e.target.value))}>
          <option value="">Free mixer track</option>
          {buses.map((b,i)=><option key={i} value={i}>{i?i+' · ':''}{b.name}</option>)}
        </select></label></>}
        <label>Format<select value={bits} onChange={e=>setBits(e.target.value==='24'?24:16)}>
          <option value={24}>WAV · 24-bit PCM</option><option value={16}>WAV · 16-bit PCM</option>
        </select></label>
        <label>Count-in<select value={count} onChange={e=>setCount(+e.target.value)}>
          <option value={0}>None</option>{Array.from(new Set([bar,bar*2,...(beats?[beats]:[])])).map(n=><option key={n} value={n}>{n} {n===1?'beat':'beats'}</option>)}
        </select></label>
        <label title="Positive values trim additional milliseconds from the start.">Correction (ms)
          <input type="number" min={-500} max={500} value={offset} onChange={e=>setOffset(e.target.value)}/>
        </label>
        <label>Recording mode<select aria-label="Recording mode" value={mode} onChange={e=>setMode(e.target.value as TakeMode)}>
          <option value="linear">One continuous take</option>
          <option value="punch">Punch in and out</option>
          <option value="passes">Loop recording · take lanes</option>
        </select></label>
        {mode!=='linear'&&<label>Region{range?<span>Playlist selection</span>:<select aria-label="Recording region" value={bars} onChange={e=>setBars(+e.target.value)}>
          {[1,2,4,8,16,32].map(n=><option key={n} value={n}>{n} {n===1?'bar':'bars'} from playhead</option>)}
        </select>}</label>}
        {!multi&&<label>Processing<select aria-label="Recording processing" value={enabled&&print?'print':'dry'} onChange={e=>setPrint(e.target.value==='print')}>
          <option value="dry">Dry · keep insert live</option>
          <option value="print" disabled={!enabled}>Print insert effects · stereo</option>
        </select></label>}
        <div className="dw-record-source"><AudioLines size={15}/>
          <strong>{seconds?input.rate/1000+' kHz · '+time(seconds)+' per take':multi?'Device sample rate · 96 MiB total':'Device sample rate · 96 MiB per take'}</strong></div>
        <label className="dw-capture-wait"><input type="checkbox" checked={wait} onChange={e=>setWait(e.currentTarget.checked)}/> Wait for a MIDI or typing keyboard note</label>
        <p>{wait?'Start recording opens the input. The next note starts '+(count?'the count-in.':'the take.')+' Cancel to discard.':'Audio input starts when you press Start recording.'}</p>
        {mode==='passes'&&<p>Each loop gets a take lane. The latest full take plays on the comp track.</p>}
        {mode==='punch'&&<p>Recording stops at the end of the selected region.</p>}
        {!multi&&enabled&&print&&<p>Insert effects are applied after capture. The print skips the original insert. The WAV keeps the pre-insert audio.</p>}
        {(warning||error)&&<p role="alert">{warning||error}</p>}
      </>}
    </div>
    {input&&(multi?<CaptureMatrix project={project} routes={routes} set={changes} available={available} native={nativeCapture}/>:<PitchMonitorPanel value={monitor} change={setMonitor} stereo={channels===2}/>)}
    </div>
    <div className="dw-actions"><button onClick={close}>Cancel</button>
      <button disabled={!input||!!warning} onClick={()=>{
        if(!input)return
        try {
          const single=capturePlan(project,mode,range,step,bars,!multi&&enabled&&print?bus:undefined)
          const plan=multi?multiPlan(project,single,routes,available):single
          const primary=plan.routes?.[0]
          start({waitForInput:wait,device:input.id,first:primary?.first??first,channels:primary?.channels??channels,bits,offset:clamp(Math.round(Number(offset)||0),-500,500),beats:count,plan,
            monitor:!multi&&(monitor.level||monitor.mask)?{...monitor,side:channels===2?monitor.side:0}:undefined})
        } catch(e){setError(e instanceof Error?e.message:String(e))}
      }}>Start recording</button></div>
  </Dialog>
}
