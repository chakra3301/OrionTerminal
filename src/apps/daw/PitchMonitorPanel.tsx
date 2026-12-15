import { useState } from 'react'
import { Headphones, AudioWaveform, VolumeX } from 'lucide-react'
import { scaleNames, scaleSteps, type Scale } from './editorsTools'
import { noteName } from './editorsTimeline'
import { type MonitorSettings } from './pitchMonitor'
import type { Readout } from './capture'
import './pitchMonitor.css'

const names=['C','C♯','D','D♯','E','F','F♯','G','G♯','A','A♯','B']
const keys=(root:number,scale:Scale)=>scaleSteps(scale).reduce((a,x)=>a|(1<<((x+root)%12)),0)

export function PitchReadout({frame,mute}:{frame:ReturnType<Readout['get']>;mute:()=>void}){
  const pitch=frame.aim?Math.round(69+12*Math.log2(frame.aim/frame.reference)):0
  const cents=frame.aim&&frame.hz?Math.round(1200*Math.log2(frame.hz/frame.aim)):0
  return <>
    {frame.tuning&&<span className="dw-input-pitch" title="Detected pitch and target · cents from target">
      {frame.aim?<>{frame.hz.toFixed(1)} Hz → <b>{noteName(pitch)}</b> {cents>0?'+':''}{cents}¢</>:'Listening for pitch…'}
    </span>}
    {frame.monitoring&&<button type="button" className="dw-input-mute" onClick={mute}
      title="Mute headphones for the rest of this take"><VolumeX size={14}/> Mute monitor</button>}
  </>
}

export function PitchMonitorPanel({value:s,change,stereo}:{
  value:MonitorSettings;change:(next:MonitorSettings)=>void;stereo:boolean
}){
  const [root,setRoot]=useState(0)
  const [scale,setScale]=useState<Scale>('Chromatic')
  const [custom,setCustom]=useState(false)
  const update=(fields:Partial<MonitorSettings>)=>change({...s,...fields})
  function select(root:number,scale:Scale){
    setRoot(root)
    setScale(scale)
    setCustom(false)
    update({mask:keys(root,scale)})
  }
  const mode=!s.mask?'off':s.print?'print':s.level?'listen':'guide'
  return <section className="dw-input-tune" aria-label="Headphone monitor and vocal tuning">
    <div className="dw-record-source"><Headphones size={16}/><strong>Input monitoring</strong>
      <button type="button" aria-pressed={!!s.level} aria-label="Monitor with headphones"
        onClick={()=>update({level:s.level?0:8})}>{s.level?'Headphones on':'Enable headphones'}</button>
    </div>
    <p className="warning">Connect headphones first. Monitoring through speakers can cause loud feedback.</p>
    {!!s.level&&<label>Monitor level<input aria-label="Monitor level" type="range" min={1} max={50} value={s.level}
      onChange={e=>update({level:+e.target.value})}/><output>{(20*Math.log10(s.level/100)).toFixed(0)} dB</output></label>}
    <div className="dw-record-source"><AudioWaveform size={16}/><strong>Vocal pitch</strong>
      {!!s.mask&&<span title="Additional processing delay before device buffering">≈ {Math.ceil(1000/s.minimum)} ms</span>}</div>
    <label>Correction<select value={mode} aria-label="Pitch correction" onChange={e=>{
      const mode=e.target.value
      if(mode==='off')update({print:false,mask:0})
      else {if(!s.mask)setCustom(false);update({print:mode==='print',mask:s.mask||keys(root,scale)})}
    }}>
      <option value="off">Off</option>
      <option value={s.level?'listen':'guide'}>{s.level?'Tune headphones · keep original':'Pitch meter · keep original'}</option>
      <option value="print">Record tuned audio</option>
    </select></label>
    {!!s.mask?<><div className="dw-input-key">
      <select value={root} aria-label="Tuning root" onChange={e=>select(+e.target.value,scale)}>
        {names.map((n,i)=><option key={n} value={i}>{n}</option>)}
      </select>
      <select value={custom?'custom':scale} aria-label="Tuning scale" onChange={e=>select(root,e.target.value as Scale)}>
        {custom&&<option value="custom" disabled>Custom</option>}
        {scaleNames().map(n=><option key={n}>{n}</option>)}
      </select>
    </div>
    <div className="dw-input-keys" title="Select the notes to tune to">
      {names.map((name,i)=><button key={name} type="button" aria-label={'Tune to '+name} aria-pressed={!!(s.mask&(1<<i))}
        disabled={s.mask===1<<i} onClick={()=>{setCustom(true);update({mask:s.mask^(1<<i)})}}
        className={name.length===1?'white':'black'}>{name}</button>)}
    </div>
    <label>Strength<input type="range" aria-label="Tuning strength" min={0} max={100}
      value={s.strength} onChange={e=>update({strength:+e.target.value})}/><output>{s.strength}%</output></label>
    <label>Response<input type="range" aria-label="Tuning response" min={0} max={300}
      value={s.speed} onChange={e=>update({speed:+e.target.value})}/><output>{s.speed?s.speed+' ms':'Hard'}</output></label>
    <label>Reference<input type="range" aria-label="Tuning reference" min={400} max={480} value={s.reference}
      onDoubleClick={()=>update({reference:440})} onChange={e=>update({reference:+e.target.value})}/><output>{s.reference} Hz</output></label>
    <label>Min. pitch<select aria-label="Minimum pitch" value={s.minimum} onChange={e=>update({minimum:+e.target.value})}>
      {[55,85,110,160,220].map(v=><option key={v} value={v}>{v} Hz · {noteName(Math.round(69+12*Math.log2(v/440)))}</option>)}
    </select></label>
    {stereo&&<label>Detect from<select aria-label="Pitch detection channel" value={s.side} onChange={e=>update({side:+e.target.value})}>
      <option value="0">Left + right</option><option value="1">Left</option><option value="2">Right</option>
    </select></label>}
    <p className={s.print?'warning':''}>{s.print?'Pitch correction is written into the WAV. The untuned input will be discarded.':
      s.level?'Headphones hear the correction. The WAV keeps the original pitch.':'The meter shows your closest target note while recording.'}</p></>:
    <p>Use a single voice or instrument. Select a scale to follow, then adjust the response for a gentle correction or a hard pitch lock.</p>}
  </section>
}
