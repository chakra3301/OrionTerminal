import { useEffect, useImperativeHandle, useRef, useState, type Ref } from 'react'
import { AudioWaveform, Circle, FileAudio2, FolderOpen, Play, Square, X } from 'lucide-react'
import { decodeWave, loadWave } from './waveAudio'
import { maxTapeFrames, prepareTape, tapTape, type MixerTape } from './waveCapture'
import { drawWave } from './waveDraw'
import { allFrames, modify, type Wave } from './waveData'
import { sliceCues } from './formatsSlices'
import { edisonContent, edisonRecording } from './formatsEdison'
import { makeChannel, type Channel } from './model'
import { tempoMap } from './tempo'
import type { EditorSession, Transport } from './session'
import './waveCapture.css'

export type EdisonTarget={insert:number;slot?:number}
export type CapturedAudio=EdisonTarget&{audio:Wave;markers?:number[];step?:number;changed:boolean}
type Props={dismiss?:Ref<()=>void>;session:EditorSession;transport:Transport;target:EdisonTarget
  edit:(channel:Channel,buffer:CapturedAudio)=>void;close:()=>void}
const errorText=(error:unknown)=>error instanceof Error?error.message:String(error)
const db=(v:number)=>v>0?(20*Math.log10(v)).toFixed(1)+' dB':'−∞ dB'

function scope(plot:HTMLCanvasElement,tape:MixerTape) {
  const g=plot.getContext('2d')
  if(!g)return
  const w=plot.width,h=plot.height,center=h/2
  g.fillStyle='#192730'
  g.fillRect(0,0,w,h)
  g.fillStyle='#2c3f49'
  for(let i=0;i<=10;i++)g.fillRect(i*w/10,0,1,h)
  for(let i=1;i<4;i++)g.fillRect(0,i*h/4,w,1)
  for(let i=0;i<tape.trail.length;i++){
    const x=Math.floor(w*i/tape.trail.length)
    const peak=tape.trail[(tape.next+i)%tape.trail.length]!
    const height=Math.max(.5,Math.min(center,center*peak))
    g.fillStyle=peak>1?'#f7876e':tape.active?'#a1d8b9':'#99b3bd'
    g.fillRect(x,center-height,Math.ceil(w/tape.trail.length),height*2)
  }
}

export function EdisonPanel({session:s,transport:t,target,edit,close,dismiss}:Props) {
  const {insert,slot}=target
  const track=s.project.inserts[insert]!
  const fx=slot!==undefined?track.effects[slot]:undefined
  const cached=fx?.edison
  const bypassed=slot!==undefined&&(!fx?.enabled||track.bypass)
  const [post,postFader]=useState(slot===undefined)
  const [settings]=useState(()=>edisonRecording(cached))
  const [mode,trigger]=useState(settings.mode)
  const [level,threshold]=useState(settings.db)
  const [seconds,limit]=useState(settings.seconds)
  const [rolling,roll]=useState(settings.rolling)
  const [state,status]=useState<'ready'|'loading'|'record'|'waiting'|'opening'>('ready')
  const [error,fail]=useState('')
  const [append,appending]=useState(false)
  const [buffer,loaded]=useState<Wave>()
  const markersInBuffer=useRef<number[]>([])
  const available=s.project.channels.filter(c=>c.voice!=='midiout'&&!c.controller&&c.voice!=='native')
  const [id,select]=useState((available.find(c=>c.id===s.channel.id&&c.insert===insert)??available.find(c=>c.insert===insert)??available[0])?.id)
  const channel=available.find(c=>c.id===id)
  const job=useRef<ReturnType<typeof tapTape>|undefined>(undefined)
  const sequence=useRef(0)
  const player=useRef(false)
  const canvas=useRef<HTMLCanvasElement>(null)
  const timer=useRef<HTMLOutputElement>(null)
  const meter=useRef<HTMLMeterElement>(null)
  const peak=useRef<HTMLElement>(null)
  const file=useRef<HTMLInputElement>(null)
  const busy=state!=='ready'
  const armed=state==='record'||state==='waiting'
  const tap=post?undefined:slot
  const duration=Math.min(seconds,Math.floor(maxTapeFrames/t.audio.sampleRate()))

  useEffect(()=>{
    let active=true
    if(cached)void (async()=>{
      try{
        const item=edisonContent(cached)
        if(item.frames){
          const data=await decodeWave(item.bytes.buffer,item.rate)
          if(active){
            markersInBuffer.current=sliceCues(item.bytes)?.regions.map(r=>r.start).filter(n=>n>0)??[]
            loaded(data)
          }
        }
      }catch(e){if(active)fail(errorText(e))}
    })()
    return ()=>{
      active=false
      ++sequence.current
      job.current?.cancel()
      if(player.current)t.stop(true)
    }
  },[cached,t.audio])

  useEffect(()=>{
    if(!armed) {
      if(canvas.current&&buffer)drawWave(canvas.current,buffer,allFrames(buffer),'wave')
      return
    }
    const capture=job.current
    if(!capture)return
    let frame=0
    const update=()=>{
      const {tape}=capture
      if(capture.source!==t.audio.tap(insert,tap)){capture.stop();return}
      if(state==='waiting'&&tape.active)status('record')
      if(canvas.current)scope(canvas.current,tape)
      if(timer.current)timer.current.value=(tape.frames/tape.rate).toFixed(3)+' s'
      if(meter.current)meter.current.value=Math.min(1,tape.peak)
      if(peak.current)peak.current.textContent=db(tape.highest)
      frame=requestAnimationFrame(update)
    }
    update()
    return ()=>cancelAnimationFrame(frame)
  },[armed,state,t.audio,insert,tap,buffer])

  function open(wave:Wave,name:string,changed=true,step?:number,markers?:number[]) {
    if(t.audio.playing())t.stop(true)
    player.current=false
    edit(makeChannel('sample',name,insert),{...target,audio:wave,markers,step,changed})
  }

  async function splice(wave:Wave,name:string,step?:number,markers:number[]=[]) {
    if(!append||!buffer){open(wave,name,true,step,markers);return}
    status('opening')
    const current=sequence.current
    try{
      const start=buffer.left.length
      let base=buffer
      if(base.rate!==wave.rate&&cached)base=await decodeWave(edisonContent(cached).bytes.buffer,wave.rate)
      if(sequence.current!==current)return
      const frame=base===buffer?start:base.left.length
      const result=modify({wave:base,selection:[frame,frame]},'paste',0,wave)
      open(result.wave,cached?.name??name,true,undefined,[...markersInBuffer.current.map(n=>n*base.rate/buffer.rate),frame,...markers.map(n=>n+frame)])
    }catch(e){fail(errorText(e));status('ready')}
  }

  async function importAudio(file?:File){
    if(busy)return
    const token=++sequence.current
    status('opening')
    fail('')
    try {
      if(file&&file.size>96*1024*1024)throw new Error('Use a file under 96 MiB.')
      if(!file&&!channel)throw new Error('Select a channel to edit.')
      const data=file?await decodeWave(await file.arrayBuffer(),buffer?.rate??44100):await loadWave(channel!)
      if(token===sequence.current)void splice(data,file?.name.replace(/\.[^.]+$/,'')??channel!.name)
    }catch(e){if(token===sequence.current){fail(errorText(e));status('ready')}}
  }
  function start(){
    if(busy||!post&&bypassed)return
    const token=++sequence.current
    status('loading')
    fail('')
    const current=mode!=='play'&&t.audio.playing()?t.audio.tap(insert,tap):undefined
    const from=mode==='play'?t.range?.start??t.step:t.step
    let worklet=false
    const prepare=async(ctx:AudioContext)=>{worklet=await prepareTape(ctx)}
    const done=(item:ReturnType<MixerTape['read']>|Error)=>{
      if(token!==sequence.current)return
      player.current=false
      job.current=undefined
      t.stop(true)
      if(item instanceof Error){fail(item.message);status('ready');return}
      if(!item.wave.left.length){status('ready');return}
      const clock=tempoMap(s.project,s.mode,s.pattern.id)
      const step=clock.step(clock.time(from)+item.delay)
      void splice(item.wave,track.name+' · Take',step,item.markers)
    }
    const attach=(source:GainNode|undefined,time:number,cycle?:{first:number;repeat:number})=>{
      if(token!==sequence.current)return
      if(!source)throw new Error('No active audio path. Route a channel to this track or enable the slot.')
      job.current=tapTape(source,time,seconds,worklet,mode==='level'?level:undefined,cycle,done,rolling)
      status(mode==='level'?'waiting':'record')
    }
    const run=async()=>{
      if(current){
        await prepare(current.context as AudioContext)
        if(current!==t.audio.tap(insert,tap))throw new Error('Playback ended before recording began. Start a new take.')
        attach(current,current.context.currentTime)
      }else{
        player.current=true
        const ok=await t.play(from,s.mode,0,undefined,{prepare,start:(mixer,time,cycle)=>attach(mixer.tap(insert,tap),time,cycle)})
        if(!ok&&!job.current)throw new Error(t.audio.lastError||'Could not record this path. Check routing and enabled effects.')
      }
    }
    void run().catch(e=>{if(sequence.current===token){
      player.current=false
      job.current?.cancel()
      job.current=undefined
      fail(errorText(e))
      status('ready')
    }})
  }
  const name=slot===undefined?'Mixer resample':'Edison'
  function stop(){job.current?.stop()}
  // Esc during capture finishes the take, just like clicking Stop.
  useImperativeHandle(dismiss,()=>()=>{if(job.current)stop();else close()})
  return <div className="dw-shade" onPointerDown={e=>e.stopPropagation()}>
    <section role="dialog" aria-label={name} className="dw-edison" onKeyDown={e=>{
      if(e.code==='Space'&&!(e.target as Element).closest('input,select,button')){
        e.preventDefault()
        if(armed)stop()
        else if(!busy)start()
      }
    }} onDragOver={e=>e.preventDefault()} onDrop={e=>{
      e.preventDefault()
      e.stopPropagation()
      const first=e.dataTransfer.files[0]
      if(first)void importAudio(first)
    }}>
      <header><AudioWaveform size={16}/><strong>{name}</strong><span>{track.name}{slot===undefined?'':' · Slot '+(slot+1)}</span>
        <button title="Close" onClick={armed?stop:close}><X size={14}/></button>
      </header>
      <div className="dw-edison-bar">
        <button aria-label="Record mixer output" title="Start recording" autoFocus disabled={busy&&!armed||!post&&bypassed} aria-pressed={armed}
          onClick={armed?stop:start}><Circle size={13} fill="currentColor"/> Record</button>
        <button aria-label="Stop recording" title="Stop and edit" disabled={!armed} onClick={stop}><Square size={12} fill="currentColor"/></button>
        <button title={t.playing?'Stop transport':'Play transport'} disabled={busy} aria-pressed={t.playing} onClick={()=>t.toggle()}><Play size={13}/></button>
        <select aria-label="Recording trigger" disabled={busy} value={mode} onChange={e=>trigger(e.target.value as typeof mode)}>
          <option value="play">On play</option><option value="now">Now</option><option value="level">On input</option>
        </select>
        <select aria-label="Recording duration" disabled={busy} value={seconds} onChange={e=>limit(+e.target.value)}>
          {[5,10,30,60,120,180].map(n=><option value={n} key={n}>{n} s</option>)}
        </select>
        <label title="Keep only the most recent audio until stopped · up to 12 million stereo frames">
          <input type="checkbox" disabled={busy} checked={rolling} onChange={e=>roll(e.target.checked)}/> Rolling
        </label>
        <label><input type="checkbox" disabled={!buffer||busy} checked={append} onChange={e=>appending(e.target.checked)}/> Append</label>
        <output ref={timer}>{buffer?(buffer.left.length/buffer.rate).toFixed(3)+' s':'0.000 s'}</output>
      </div>
      <div className="dw-edison-signal">
        <canvas width={1280} height={284} ref={canvas}/>
        {!armed&&!buffer&&<span>Record this mixer path or drop an audio file</span>}
        <label>{state==='waiting'?'Waiting for input':state==='record'?rolling?'Rolling · last '+duration+' s':'Recording':state==='loading'?'Starting transport':state==='opening'?'Preparing audio':buffer?cached?.name:'Stereo'}</label>
      </div>
      <div className="dw-edison-peaks"><meter ref={meter} aria-label="Capture level" max="1" value={0}/><b ref={peak}>−∞ dB</b></div>
      <div className="dw-edison-bar">
        <label>Source
          <select aria-label="Tap point" disabled={slot===undefined||busy} value={post?'post':'slot'} onChange={e=>postFader(e.target.value==='post')}>
            {slot!==undefined&&<option value="slot">Slot {slot+1} input</option>}
            <option value="post">Post fader</option>
          </select>
        </label>
        {mode==='level'&&<label>Trigger<input type="range" aria-label="Trigger level" min={-72} max={-1} value={level}
          disabled={busy} onChange={e=>threshold(+e.target.value)}/>{level} dB</label>}
        {fx&&<button disabled={!buffer||busy} onClick={()=>buffer&&open(buffer,cached?.name??'Editor',false,undefined,markersInBuffer.current)}>
          <FileAudio2 size={13}/> Edit buffer
        </button>}
      </div>
      <footer>
        <button onClick={()=>file.current?.click()} disabled={busy}><FolderOpen size={14}/> Open file</button>
        <input ref={file} type="file" hidden accept="audio/*,.wav,.flac,.ogg,.aif,.aiff" onChange={e=>{
          const item=e.target.files?.[0]
          e.target.value=''
          if(item)void importAudio(item)
        }}/>
        <select aria-label="Channel to edit" disabled={busy||!channel} value={id} onChange={e=>select(e.target.value)}>
          {available.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        <button disabled={busy||!channel} title="Render this generator or open its source sample" onClick={()=>void importAudio()}>Edit channel audio</button>
      </footer>
      <p role={error?'alert':'status'}>{error||(!post&&bypassed?'Enable the effect slot or select Post fader.':
        rolling?'Keeps the latest '+duration+' seconds until stopped. Earlier audio is discarded.':
        mode==='level'?'Captures the selected mixer path with 25 ms of pre-roll.':mode==='play'?'Record starts the transport. Each loop pass gets a slice marker.':
        'Record from current playback or start the transport if stopped.')}</p>
    </section>
  </div>
}
