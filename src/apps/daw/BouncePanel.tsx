import { useMemo, useState } from 'react'
import { AudioLines } from 'lucide-react'
import { Dialog } from './controls'
import { nativeLibrary } from './library'
import { renderBits, renderLength, renderSize, type Encoding, type RenderSettings } from './bounce'
import { mixerTracks } from './stems'
import type { EditorSession, Transport } from './session'
import { stepsPerBar, type Mode } from './model'
import type { TimeRange } from './audioPlan'
import { maxFile } from './persistence'
import './bounce.css'

type Props={
  session:EditorSession; transport:Transport
  options:RenderSettings; setOptions:(next:RenderSettings)=>void
  run:(mode:Mode,range:TimeRange|undefined)=>void; close:()=>void
}
export function BouncePanel({session,transport,options:s,setOptions,run,close}:Props) {
  const {project,pattern}=session
  const [mode,setMode]=useState(session.mode)
  const [selection,toggle]=useState(true)
  const possible=mode==='song'?transport.songRange:transport.patternRange
  const range=selection?possible:undefined
  const duration=renderLength(project,mode,pattern.id,range)+(s.tail==='leave'?5:0)
  const tracks=useMemo(()=>{
    if(!s.split)return 1
    try{return mixerTracks(project,mode,pattern.id,range).length}
    catch{return -1}
  },[project,pattern.id,mode,range,s.split])
  const bytes=renderSize(duration,s,Math.max(1,tracks))
  const oversize=(s.format==='wav'?bytes:renderSize(duration,s))>maxFile
  const lossless=['wav','flac'].includes(s.format)
  const set=(fields:Partial<RenderSettings>)=>setOptions({...s,...fields})
  const rates=(format:Encoding)=>format==='opus'?[48000]:['mp3','aac'].includes(format)?[32000,44100,48000]:[32000,44100,48000,88200,96000]
  const format=(next:Encoding)=>set({format:next,rate:rates(next).includes(s.rate)?s.rate:48000})
  return <Dialog title="Render audio" close={close}>
    <div className="dw-bounce">
      <header><AudioLines size={22}/><strong>{project.name}</strong>
        <span>{Math.floor(duration/60)}:{String(Math.floor(duration%60)).padStart(2,'0')} · {project.bpm} BPM</span></header>
      <fieldset><legend>Source</legend>
        <label>Mode<select aria-label="Mode" value={mode} onChange={e=>setMode(e.target.value as Mode)}>
          <option value="song">Full song</option><option value="pattern">Pattern · {pattern.name}</option>
        </select></label>
        <label>Tail<select aria-label="Tail" value={s.tail} onChange={e=>set({tail:e.target.value as RenderSettings['tail']})}>
          <option value="cut">Cut remainder</option><option value="leave">Leave 5 seconds</option><option value="wrap">Wrap remainder</option>
        </select></label>
        <label className="dw-bounce-switch"><input type="checkbox" disabled={!possible} checked={!!range}
          onChange={e=>toggle(e.target.checked)}/>Time selection{possible?' · '+Number(((possible.end-possible.start)/stepsPerBar(project)).toFixed(2))+' bars':''}</label>
        <label className="dw-bounce-switch"><input type="checkbox" checked={s.bypass} onChange={e=>set({bypass:e.target.checked})}/>Bypass effects</label>
        <label className="dw-bounce-switch"><input type="checkbox" checked={!!s.split} onChange={e=>set({split:e.target.checked})}/>Split mixer tracks</label>
        {s.split&&tracks>0&&<span>ZIP · {tracks} {tracks===1?'file':'files'}</span>}
      </fieldset>
      <fieldset><legend>Output</legend>
        <div className="dw-bounce-codecs">{(nativeLibrary?['wav','flac','mp3','ogg','opus','aac']:['wav']).map(v=>
          <button key={v} onClick={()=>format(v as Encoding)} aria-pressed={v===s.format}>{v.toUpperCase()}</button>)}</div>
        <label>Sample rate<select aria-label="Sample rate" value={s.rate} onChange={e=>set({rate:+e.target.value})}>
          {rates(s.format).map(hz=><option key={hz} value={hz}>{hz/1000} kHz</option>)}</select></label>
        <label>Channels<select aria-label="Channels" value={s.channels} onChange={e=>set({channels:+e.target.value as 1|2})}>
          <option value="2">Stereo</option><option value="1">Mono</option>
        </select></label>
        {lossless?<label>Bit depth<select aria-label="Bit depth" value={renderBits(s)} onChange={e=>set({bits:+e.target.value as 16|24|32})}>
          <option value="16">16-bit integer</option><option value="24">24-bit integer</option>
          {s.format==='wav'&&<option value="32">32-bit float</option>}
        </select></label>:<label>{s.format==='ogg'?'Vorbis quality':'Bitrate'}<select value={s.bitrate} onChange={e=>set({bitrate:+e.target.value})}>
          {[64,96,128,160,192,224,256,320].map((v,i)=><option key={v} value={v}>{s.format==='ogg'?'Q'+[0,2,4,5,6,7,8,9][i]:v+' kbps'}</option>)}
        </select></label>}
        <label className="dw-bounce-switch"><input type="checkbox" checked={s.normalize} onChange={e=>set({normalize:e.target.checked})}/>Normalize {s.split?'each file ':''}to −1 dB</label>
        {lossless&&<label className="dw-bounce-switch"><input type="checkbox" checked={s.dither&&renderBits(s)<32} disabled={renderBits(s)===32}
          onChange={e=>set({dither:e.target.checked})}/>Triangular dither</label>}
        <output className={oversize?'oversize':''}>{(bytes/1048576).toFixed(1)} MiB {s.format==='wav'?'WAV':'before compression'}</output>
      </fieldset>
      {tracks<1?<p>{tracks<0?'Choose a shorter selection.':'No active mixer tracks in this range.'}</p>:
        oversize?<p>Reduce the rate or render a selection to stay under 256 MiB.</p>:
        s.split?<p>Includes active inserts, returns and the master mix. Each file carries the output of its own mixer track.</p>:
        s.format!=='wav'&&<p>Compression uses FFmpeg locally on this computer.</p>}
      <div className="dw-actions"><button onClick={close}>Cancel</button>
        <button onClick={()=>run(mode,range)} disabled={oversize||tracks<1}>Render {s.split?'ZIP':s.format.toUpperCase()}</button></div>
    </div>
  </Dialog>
}
