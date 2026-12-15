import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import {
  ArrowDown, ArrowUp, AudioLines, Magnet, Maximize2, Minus, Play, Redo2, Repeat, RotateCcw,
  Scissors, Spline, Square, Undo2, X, ZoomIn,
} from 'lucide-react'
import { scaleNames, type Scale } from './editorsTools'
import { clamp, stepsPerBeat, type Note, type Channel, type Project } from './model'
import { melodyScore, neutral, type Modulation } from './waveContour'
import { waveFile } from './waveAudio'
import { maxFrames, regionOf, sliceWave, type Region, type Span, type Wave } from './waveData'
import { analyzePitch, runAudioJob, snapBlock, targetPitch, type Analysis, type PitchBlock } from './wavePitch'
import { useTuneAudio } from './waveTuneAudio'
import { useGuide } from './waveGuide'
import { GrooveControls } from './waveGrooveControls'
import { TuneDisplay, pitchBounds, pitchText, zoomTime, type Focus } from './waveTuneDisplay'
import { alignMarkers, insertTuned, moveMarker, outputLength, straight, stretchTo, warpAt, type Tune } from './waveWarp'
import './waveTune.css'

type Props={
  region:Region;name:string;bpm:number;signature?:Project['signature'];close:(next?:Region)=>void
  onSave:(file:File,destination:'add'|'playlist')=>void
  channel:string;channels?:Channel[];onScore?:(notes:Note[],length:number)=>void
}
type FieldProps={name:string;value:number;set:(n:number)=>void;min:number;max:number;step?:number}
function Field({name,value,set,min,max,step=1}:FieldProps) {
  const rounded=+value.toFixed(3)
  return <input type="number" key={rounded} aria-label={name} min={min} max={max} step={step} defaultValue={rounded}
    onKeyDown={e=>{
      if(e.key==='Escape'){e.stopPropagation();e.currentTarget.value=String(rounded);e.currentTarget.blur()}
      if(e.key==='Enter')e.currentTarget.blur()
    }}
    onBlur={e=>{
      const n=clamp(e.currentTarget.valueAsNumber,min,max)
      e.currentTarget.value=String(rounded)
      if(Number.isFinite(n)&&n!==rounded)set(n)
    }}/>
}

export function WaveTune(props:Props) {
  const [analysis,finish]=useState<Analysis>()
  const [progress,report]=useState(0)
  const [error,fail]=useState('')
  const wave=useMemo(()=>sliceWave(props.region),[props.region])
  useEffect(()=>{
    const task=new AbortController()
    void runAudioJob(analyzePitch(wave),task.signal,report).then(data=>{
      if(!task.signal.aborted)finish(data)
    }).catch(e=>{if(!task.signal.aborted)fail(String(e))})
    return ()=>task.abort()
  },[wave])
  if(!analysis)return <section className="daw-wave dw-tune" role="dialog" aria-label="Pitch and time">
    <header><Spline size={14}/> Pitch &amp; time <b>{props.name}</b>
      <button autoFocus onClick={()=>props.close()} onKeyDown={e=>{if(e.key==='Escape')props.close()}}><X size={14}/></button>
    </header>
    <p role={error?'alert':'status'}>{error||'Detecting pitch and transients… '+Math.round(progress*100)+'%'}</p>
  </section>
  return <Workspace {...props} wave={wave} analysis={analysis}/>
}

const roots=['C','C♯','D','D♯','E','F','F♯','G','G♯','A','A♯','B']
const history=(current:Tune,others:Tune[])=>[current,...others.slice(0,39)]

function Workspace({region,name,bpm:projectBpm,signature,onSave,close,wave,analysis,channel,channels,onScore}:Props & {wave:Wave;analysis:Analysis}) {
  const dialog=useRef<HTMLElement>(null)
  const cursor=useRef<HTMLDivElement>(null)
  const {rate}=wave
  const length=wave.left.length
  const maxLength=maxFrames-region.wave.left.length+length
  const bounds=useMemo(()=>pitchBounds(analysis),[analysis])
  const original=useMemo<Tune>(()=>{
    const [a]=regionOf(region)
    const slices=region.cuts?.map(frame=>frame-a)??[]
    const interior=slices.length?slices:analysis.attacks
    return {markers:straight(length,interior),transpose:0,blocks:analysis.blocks,contour:analysis}
  },[region,length,analysis])
  const [tune,set]=useState(original)
  const [past,undo]=useState<Tune[]>([])
  const [future,redo]=useState<Tune[]>([])
  const [focus,select]=useState<Focus>({notes:[]})
  const [root,setRoot]=useState(0)
  const [scale,setScale]=useState<Scale>('Chromatic')
  const [strength,amount]=useState(100)
  const [cut,knife]=useState(false)
  const [keySnap,lock]=useState(false)
  const [shape,reveal]=useState(false)
  const [groove,shuffle]=useState(false)
  const moving=useRef<Modulation|undefined>(undefined)
  const [bpm,tempo]=useState(projectBpm)
  const [bars,setBars]=useState(signature?.numerator??4)
  const beat=rate*60/bpm*stepsPerBeat({signature})/4
  const [beats,count]=useState(Math.max(.25,Math.round(length/beat)))
  const [division,divide]=useState(4)
  const [magnet,snap]=useState(false)
  const [view,move]=useState<Span>([0,1])
  const [base,setBase]=useState(bounds.base)
  const [error,fail]=useState('')
  const [confirm,ask]=useState(false)
  const [saving,save]=useState(false)
  const {play,playing,process,stop,busy,loop,toggleLoop}=useTuneAudio(wave,tune,analysis.attacks,cursor,view,fail)
  const alignment=useGuide({wave,channels,channel,tune,maxLength,stop,fail,hearing:playing==='guide',
    play:wave=>play('guide',undefined,{wave,mix:false}),
    apply:(next,more)=>{
      change({...tune,markers:next},more)
      select({notes:[]})
      count(Math.max(.01,outputLength(next)/beat))
    }})
  const grid=beat/division
  const {markers,blocks,transpose}=tune
  const out=outputLength(markers)
  const chosen=new Set(focus.notes)
  const index=focus.notes[0]??-1
  const note=blocks[index]
  const marker=markers[focus.marker??-1]
  const group=focus.notes.length>1
  const gap=Math.max(1,Math.round(rate*.008))
  const scroll=(next:number)=>setBase(clamp(next,0,128-bounds.rows))
  useLayoutEffect(()=>{dialog.current?.focus({preventScroll:true})},[])

  function change(next:Tune,more=false) {
    stop()
    fail('')
    if(!more){undo(history(tune,past));redo([])}
    set(next)
  }
  function travel(forward:boolean) {
    const [next,...rest]=forward?future:past
    if(!next)return
    stop()
    fail('')
    if(forward){redo(rest);undo(history(tune,past))}
    else {undo(rest);redo(history(tune,future))}
    set(next)
    select({notes:[]})
  }
  function updateNotes(fn:(b:PitchBlock)=>PitchBlock,more=false) {
    change({...tune,blocks:blocks.map((b,i)=>!chosen.size||chosen.has(i)?fn(b):b)},more)
  }
  function motion(label:string,field:Modulation,min:number,max:number,unit:string,step=1) {
    const current=note??blocks[0]
    const value=current?.[field]??neutral[field]
    const mixed=blocks.some((b,i)=>(!chosen.size||chosen.has(i))&&(b[field]??neutral[field])!==value)
    return <label>{label}
      <input type="range" aria-label={label} min={min} max={max} step={step} value={value}
        onPointerDown={()=>{moving.current=undefined}}
        onPointerUp={()=>{moving.current=undefined}}
        onBlur={()=>{moving.current=undefined}}
        onChange={e=>{
          const amount=+e.currentTarget.value
          updateNotes(b=>({...b,[field]:amount}),moving.current===field)
          if(e.currentTarget.matches(':active'))moving.current=field
        }} onDoubleClick={()=>updateNotes(b=>({...b,[field]:neutral[field]}))}/>
      <output>{mixed?'Mixed':value+unit}</output>
    </label>
  }
  function nudge(delta:number) {
    if(marker&&focus.marker!==undefined) {
      change({...tune,markers:moveMarker(markers,focus.marker,marker.out+delta*(magnet?grid:rate*.01),gap)})
    } else if(note)updateNotes(b=>targetPitch(b,b.target+delta))
    else change({...tune,transpose:clamp(transpose+delta,-12,12)})
  }
  function resetSelected() {
    if(marker)change({...tune,markers:markers.filter((_,i)=>i!==focus.marker)})
    else if(note)updateNotes(b=>({...b,target:b.pitch}))
    else return
    select({notes:[]})
  }
  function split(i:number,frame?:number) {
    const current=blocks[i]
    if(!current||current.end-current.start<gap*2)return
    const middle=clamp(Math.round(frame??(current.start+current.end)/2),current.start+gap,current.end-gap)
    const next=blocks.slice()
    next.splice(i,1,{...current,end:middle},{...current,start:middle})
    change({...tune,blocks:next})
    select({notes:[i+1]})
  }
  function combine() {
    if(!group)return
    const ids=focus.notes.slice().sort((a,b)=>a-b)
    const first=ids[0]!,last=ids.at(-1)!
    if(last-first+1!==ids.length)return fail('Select adjacent notes to join them.')
    const next=blocks.slice()
    const block={...blocks[first]!,end:blocks[last]!.end}
    next.splice(first,ids.length,block)
    change({...tune,blocks:next})
    select({notes:[first]})
  }
  function noteSolo() {
    if(!note)return
    let a=length,b=0
    for(const i of chosen) {
      a=Math.min(a,blocks[i]!.start)
      b=Math.max(b,blocks[i]!.end)
    }
    play('preview',[warpAt(markers,a),warpAt(markers,b)],alignment.guide)
  }
  function fit() {
    try {
      change({...tune,markers:stretchTo(markers,beats*beat,maxLength)})
    } catch(e){fail(e instanceof Error?e.message:String(e))}
  }
  function reset() {
    change(original)
    select({notes:[]})
    scroll(bounds.base)
    move([0,1])
  }
  function done() {
    if(saving)return
    stop()
    if(tune===original)close()
    else ask(true)
  }
  function deliver(destination:'apply'|'add'|'playlist') {
    void process(async audio=>{
      if(destination==='apply')return close(insertTuned(region,audio,markers))
      const file=new File([waveFile(audio)],name+' - tuned.wav',{type:'audio/wav'})
      save(true)
      try{await onSave(file,destination)}
      finally{save(false)}
    })
  }
  function handle(e:KeyboardEvent<HTMLElement>) {
    e.stopPropagation()
    const key=e.key.toLowerCase()
    const mod=e.ctrlKey||e.metaKey
    if(key==='tab') {
      const nodes=Array.from(e.currentTarget.querySelectorAll<HTMLElement>('button:enabled,input:enabled,select:enabled'))
        .filter(n=>!n.closest('[inert]')&&n.offsetWidth)
      const first=nodes[0],last=nodes.at(-1)
      if(e.shiftKey&&(e.target===first||e.target===dialog.current)){last?.focus();e.preventDefault()}
      if(!e.shiftKey&&e.target===last){first?.focus();e.preventDefault()}
      return
    }
    if(confirm){if(key==='escape')ask(false);return}
    if(saving)return
    if(key==='escape'){if(busy||playing)stop();else done()}
    else if(e.target instanceof HTMLInputElement||e.target instanceof HTMLSelectElement)return
    else if(key===' '){if(!e.repeat)play(e.shiftKey?'original':'preview',undefined,alignment.guide)}
    else if(mod&&key==='z')travel(e.shiftKey)
    else if(mod&&key==='y')travel(true)
    else if(mod&&key==='a')select({notes:blocks.map((_,i)=>i)})
    else if(!mod&&key==='c')knife(!cut)
    else if(!mod&&key==='a')reveal(!shape)
    else if(key==='arrowup'||key==='arrowdown')nudge((key==='arrowup'?1:-1)*(e.altKey?.01:1))
    else if(key==='arrowleft'||key==='arrowright') {
      const step=key==='arrowleft'?-1:1
      if(marker)nudge(step)
      else if(blocks.length) {
        const i=clamp(index+step,0,blocks.length-1)
        select({notes:[i]})
        scroll(Math.round(blocks[i]!.target+transpose-bounds.rows/2))
      }
    }
    else if(key==='delete'||key==='backspace')resetSelected()
    else if(key==='='||key==='+')move(zoomTime(view,2))
    else if(key==='-')move(zoomTime(view,.5))
    else if(key==='0')move([0,1])
    else return
    e.preventDefault()
  }

  return <section className="daw-wave dw-tune" role="dialog" aria-modal="true" aria-label="Pitch and time"
    tabIndex={-1} ref={dialog} onKeyDown={handle} onKeyUp={e=>e.stopPropagation()}>
    <header inert={confirm||saving}><Spline size={15}/> Pitch &amp; time <b>{name}</b>
      <span>{region.selection[0]!==region.selection[1]?'Selection':'Sample'} · {(length/rate).toFixed(3)} s → {(out/rate).toFixed(3)} s</span>
      <button title="Close pitch and time" onClick={done}><X size={14}/></button>
    </header>
    <div className="dw-wav-scroll" inert={confirm||saving}>
      <div className="dw-wav-tools dw-tune-top">
        <div className="dw-wav-block">
          <button title="Loop" aria-pressed={loop} onClick={toggleLoop}><Repeat size={13}/></button>
          <button title="Listen to original (Shift+Space)" aria-pressed={playing==='original'} onClick={()=>play('original')}><AudioLines size={14}/> Original</button>
          <button title="Listen to changes (Space)" aria-pressed={playing==='preview'} onClick={()=>play('preview',undefined,alignment.guide)}><Play size={12} fill="currentColor"/> Preview</button>
          <button title="Stop preview" onClick={stop}><Square size={10} fill="currentColor"/></button>
        </div>
        <div className="dw-wav-block">
          <button title="Undo pitch or time edit" disabled={!past.length} onClick={()=>travel(false)}><Undo2 size={14}/></button>
          <button title="Redo pitch or time edit" disabled={!future.length} onClick={()=>travel(true)}><Redo2 size={14}/></button>
          <button title="Reset all pitch and time changes" disabled={tune===original} onClick={reset}><RotateCcw size={12}/> Reset</button>
        </div>
        <span>{blocks.length} note{blocks.length===1?'':'s'} · {markers.length-2} marker{markers.length===3?'':'s'}</span>
        <div className="dw-wav-block">
          <button title="Scroll pitch up" onClick={()=>scroll(base+5)}><ArrowUp size={14}/></button>
          <button title="Scroll pitch down" onClick={()=>scroll(base-5)}><ArrowDown size={14}/></button>
          <button title="Zoom time out" onClick={()=>move(zoomTime(view,.5))}><Minus size={14}/></button>
          <button title="Zoom time in" onClick={()=>move(zoomTime(view,2))}><ZoomIn size={14}/></button>
          <button title="Fit notes and waveform" onClick={()=>{scroll(bounds.base);move([0,1])}}><Maximize2 size={13}/></button>
        </div>
      </div>
      <div className="dw-wav-tools dw-tune-correction">
        <b>Pitch</b>
        <label>Transpose <Field name="Transpose semitones" value={transpose} min={-12} max={12} step={.1} set={n=>{
          change({...tune,transpose:n})
          scroll(Math.round(bounds.base+n))
        }}/> st</label>
        <select aria-label="Scale root" value={root} onChange={e=>setRoot(+e.target.value)}>
          {roots.map((key,i)=><option key={key} value={i}>{key}</option>)}
        </select>
        <select aria-label="Pitch scale" value={scale} onChange={e=>setScale(e.target.value as Scale)}>
          {scaleNames().map(s=><option key={s}>{s}</option>)}
        </select>
        <label>Strength <input type="range" aria-label="Pitch correction strength" min={0} max={100} value={strength}
          onChange={e=>amount(+e.target.value)}/><span>{strength}%</span></label>
        <button title="Correct detected pitch to scale at the selected strength" disabled={!blocks.length}
          onClick={()=>updateNotes(b=>snapBlock(b,root,scale,strength/100,transpose))}>Snap {chosen.size?'selection':'all'}</button>
        <button title="Snap dragged notes to scale · Alt bypasses" aria-pressed={keySnap} onClick={()=>lock(!keySnap)}>Scale lock</button>
        <button title="Advanced pitch controls (A)" aria-pressed={shape} disabled={!blocks.length}
          onClick={()=>reveal(!shape)}>Advanced</button>
        <div className="dw-wav-block">
          <button title="Cut notes at cursor (C)" aria-pressed={cut} disabled={!blocks.length} onClick={()=>knife(!cut)}><Scissors size={12}/> Cut</button>
          <button title="Split the selected note in half" disabled={!note||group||note.end-note.start<gap*2} onClick={()=>split(index)}>Split</button>
          <button title="Join adjacent selected notes" disabled={!group} onClick={combine}>Join</button>
        </div>
      </div>
      {shape&&!!blocks.length&&<div className="dw-wav-tools dw-tune-shape">
        <b>{chosen.size?chosen.size+' selected':'All notes'}</b>
        {motion('Variation','variation',0,150,'%')}
        {motion('Transition','transition',0,250,' ms')}
        {motion('Vibrato','vibrato',0,150,' ct')}
        {motion('Rate','rateHz',1,12,' Hz',.1)}
        {motion('Gain','gain',-24,12,' dB',.5)}
        <button title="Reset advanced controls" onClick={()=>updateNotes(b=>({...b,...neutral}))}><RotateCcw size={12}/></button>
      </div>}
      <TuneDisplay {...{wave,analysis,tune,change,focus,select,root,scale,beat,bars,division,view,move,base,scroll,cursor}}
        keySnap={keySnap} cut={cut?split:undefined} guide={alignment.guide?.wave}
        snap={magnet?grid:0} rows={bounds.rows}/>
      <div className="dw-wav-tools dw-tune-time">
        <b>Time</b>
        <label>BPM <Field name="Warp BPM" value={bpm} min={10} max={999} step={.1} set={tempo}/></label>
        <label title={'Beats in '+bars+'/'+(signature?.denominator??4)+' time'}>Beats <Field name="Target beats" value={beats} min={.01} max={9999} step={.25} set={count}/></label>
        <button title="Stretch length to the specified beat count without changing pitch" onClick={fit}>Fit to beats</button>
        <button title="Match the timing of another take" aria-pressed={alignment.open} onClick={alignment.toggle}>Align vocals</button>
        <button title="Groove templates and shift markers" aria-pressed={groove} onClick={()=>shuffle(!groove)}>Groove</button>
        <div className="dw-wav-block">
          <button title="Restore detected transient markers" disabled={!analysis.attacks.length} onClick={()=>{
            change({...tune,markers:stretchTo(straight(length,analysis.attacks),out)})
            select({notes:[]})
          }}>Transients</button>
          <button title="Remove all inner markers" disabled={markers.length===2} onClick={()=>{
            change({...tune,markers:stretchTo(straight(length),out)})
            select({notes:[]})
          }}>Clear</button>
        </div>
        <select aria-label="Warp grid" value={division} onChange={e=>divide(+e.target.value)}>
          {[1,2,3,4,6,8].map(n=><option key={n} value={n}>{n===1?'Beat':'1/'+n+' beat'}</option>)}
        </select>
        <div className="dw-wav-block">
          <button title="Snap warp markers to grid" aria-pressed={magnet} onClick={()=>snap(!magnet)}><Magnet size={13}/></button>
          <button title="Quantize warp markers to the beat grid" disabled={markers.length===2}
            onClick={()=>change({...tune,markers:alignMarkers(markers,grid,gap)})}>Quantize</button>
        </div>
      </div>
      {alignment.controls}
      {groove&&<GrooveControls denominator={signature?.denominator??4} {...{name,markers,rate,beat,bars,setBars,gap,division,fail}} change={(next,more)=>{
        change({...tune,markers:next},more)
        if(next.length!==markers.length)select({notes:[]})
      }}/>}
      <div className="dw-wav-tools dw-tune-inspect">
        {marker&&focus.marker!==undefined?<><b>Marker {focus.marker}</b>
          <span>Source {(marker.source/rate).toFixed(3)} s</span>
          <select aria-label="Marker type" value={marker.role??'warp'} onChange={e=>{
            const role=e.target.value==='warp'?undefined:e.target.value as typeof marker.role
            change({...tune,markers:markers.map((m,i)=>i===focus.marker?{...m,role}:m)})
          }}>
            <option value="warp">Warp</option>
            <option value="shift">Shift</option>
            <option value="downbeat">Downbeat</option>
            {marker.role==='groove'&&<option value="groove">Groove</option>}
          </select>
          <label>Position <Field name="Marker position in beats" value={marker.out/beat} min={0} max={out/beat}
            step={1/division} set={value=>change({...tune,markers:moveMarker(markers,focus.marker!,value*beat,gap)})}/> beats</label>
          <button onClick={resetSelected}>Remove marker</button></>:note?<><b>{group?chosen.size+' notes':'Note '+(index+1)}</b>
          {!group&&<span>{pitchText(note.pitch)} → {pitchText(note.target+transpose)}</span>}
          <div className="dw-wav-block">
            <button title="Lower one semitone" onClick={()=>nudge(-1)}>−1 st</button>
            <button title="Raise one semitone" onClick={()=>nudge(1)}>+1 st</button>
          </div>
          {!group&&<label>Shift <Field name="Note pitch shift" value={note.target-note.pitch} min={-12} max={12} step={.01}
            set={amount=>updateNotes(b=>targetPitch(b,b.pitch+amount))}/> st</label>}
          <button onClick={noteSolo}><Play size={11} fill="currentColor"/> Hear selection</button>
          <button onClick={resetSelected}>Reset pitch</button></>:<span>Drag a note to transpose · Alt for cents · Shift-click to select several · Double-click the waveform to add a marker</span>}
        {view[1]-view[0]<1&&<label>Scroll<input aria-label="Scroll time" type="range" min={0} max={1-view[1]+view[0]}
          step="any" value={view[0]} onChange={e=>move([+e.target.value,+e.target.value+view[1]-view[0]])}/></label>}
      </div>
      {error&&<p role="alert">{error}</p>}
      <footer>
        <small role="status">{busy||(saving?'Saving…':playing?'Playing '+playing:((out/rate).toFixed(3)+' s · '+(out/beat).toFixed(2)+' beats · '+Math.round(100*out/length)+'% length'))}</small>
        {busy?<button onClick={stop}>Cancel render</button>:<>
          <button onClick={done}>Cancel</button>
          {onScore&&<button title="Create a new pattern with the edited melody and timing" disabled={!blocks.length} onClick={()=>{
            stop()
            const score=melodyScore(tune,wave,bpm,channel)
            onScore(score.notes,score.length)
          }}>Send to Piano roll</button>}
          <button onClick={()=>deliver('add')}>Add to rack</button>
          <button onClick={()=>deliver('playlist')}>Send to Playlist</button>
          <button className="primary" title="Apply to the audio editor as one undoable change" onClick={()=>deliver('apply')}>Apply changes</button>
        </>}
      </footer>
    </div>
    {confirm&&<div className="dw-wav-confirm" role="alertdialog" aria-label="Discard pitch and time changes">
      <div><b>Discard pitch and time changes?</b>
        <button autoFocus onClick={()=>ask(false)}>Keep editing</button>
        <button onClick={()=>close()}>Discard</button>
      </div>
    </div>}
  </section>
}
