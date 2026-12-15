import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { FileInput, RotateCcw } from 'lucide-react'
import { Dialog } from './controls'
import { scaleNames, type Scale } from './editorsTools'
import { noteName } from './editorsTimeline'
import { defaultTyping, keyboardNames, keyboardRows, keyChord, keyCode, readLayout, type KeyboardName, type Typing } from './typing'
import { makePattern, stepsPerBar } from './model'
import { durations, recall, writeScore } from './scoreLog'
import { errorText, type EditorSession, type Transport } from './session'
import './keyboard.css'

type Props={session:EditorSession;t:Transport;close:()=>void}
export function KeyboardPanel({session,t,close}:Props) {
  const [map,change]=useState(t.keyboard)
  const [error,warn]=useState('')
  const picker=useRef<HTMLInputElement>(null)
  const set=(patch:Partial<Typing>)=>change(m=>({...m,...patch}))
  const audition=useRef<AbortController|null>(null)
  useLayoutEffect(()=>()=>audition.current?.abort(),[])
  return <Dialog title="Typing keyboard to piano" close={close}>
    <div className="dw-keymap">
      <div className="dw-key-top">
        <label>Layout<select aria-label="Keyboard layout" value={map.name} onChange={e=>set({name:e.target.value as KeyboardName})}>
          {keyboardNames.map(name=>name==='Custom'&&!map.custom?null:
            <option key={name} value={name}>{name==='Custom'?map.custom!.title:name}</option>)}
        </select></label>
        <label>Root<select aria-label="Keyboard root" value={map.root} onChange={e=>set({root:+e.target.value})}>
          {Array.from({length:12},(_,n)=><option key={n} value={n}>{noteName(n).slice(0,-1)}</option>)}
        </select></label>
        <label>Octave<select aria-label="Keyboard octave" value={map.octave} onChange={e=>set({octave:+e.target.value})}>
          {Array.from({length:9},(_,n)=><option key={n}>{n}</option>)}
        </select></label>
        <label>Velocity<select aria-label="Keyboard velocity" value={map.velocity} onChange={e=>set({velocity:+e.target.value})}>
          {Array.from({length:127},(_,n)=><option key={n}>{n+1}</option>)}
        </select></label>
      </div>
      <div className="dw-key-top">
        <label>Scale<select aria-label="Keyboard scale" value={map.scale} onChange={e=>set({scale:e.target.value as Scale})}>
          {scaleNames().map(n=><option key={n}>{n}</option>)}
        </select></label>
        <label className="dw-key-check"><input type="checkbox" checked={map.snap} onChange={e=>set({snap:e.target.checked})}/> Snap to scale</label>
        <input hidden type="file" ref={picker} accept=".scr,.txt" onChange={async e=>{
          const file=e.target.files?.[0]
          e.target.value=''
          if(!file)return
          try {
            if(file.size>16384)throw new Error('Choose a keyboard layout under 16 KiB.')
            const layout=readLayout(await file.text())
            set({name:'Custom',custom:{title:file.name.slice(0,160),layout}})
            warn('')
          }catch(e){warn(errorText(e))}
        }}/>
        <button onClick={()=>picker.current?.click()} title="Import FL typing layout"><FileInput size={14}/>Load layout…</button>
      </div>
      <div className="dw-key-preview">
        {keyboardRows.map(row=><div key={row}>{[...row].map(key=>{
          const notes=keyChord(keyCode(key),map,session.channel)
          const name=notes?.map(noteName).join(' ')||'Reserved'
          return <button type="button" disabled={!notes?.length} title={key+' · '+name} key={key}
            className={notes?.[0]!==undefined&&noteName(notes[0]).includes('#')?'black':''}
            onPointerDown={e=>{
              if(!notes?.length)return
              e.currentTarget.setPointerCapture(e.pointerId)
              audition.current?.abort()
              const controller=new AbortController()
              audition.current=controller
              for(const n of notes)t.preview(session.channel,n,map.velocity/127,20,controller.signal)
            }}
            onLostPointerCapture={()=>audition.current?.abort()}>
            <b>{key}</b><small>{notes?.length?noteName(notes[0]!)+(notes.length>1?' +'+(notes.length-1):''):'—'}</small>
          </button>
        })}</div>)}
      </div>
      <p>{session.channel.drum&&map.name==='Piano'?'Drum pads follow the current bank. ':''}Play the keys above to audition {session.channel.name}.</p>
      {error&&<p role="alert">{error}</p>}
      <div className="dw-actions">
        <button onClick={()=>{change(defaultTyping);warn('')}}><RotateCcw size={13}/>Reset</button>
        <button onClick={close}>Cancel</button>
        <button onClick={()=>{t.allUp();t.setKeyboard(map);t.setTyping(true);close()}}>Enable keyboard</button>
      </div>
    </div>
  </Dialog>
}

export function ScorePanel({session,t,close,open}:Props&{open:()=>void}) {
  const {project:p,pattern,edit,selectPattern,selectChannel}=session
  const [now]=useState(()=>performance.now())
  const [events,keep]=useState(()=>t.log.snapshot(now))
  const [minutes,time]=useState(2)
  const [snap,round]=useState(false)
  const [mode,select]=useState('current')
  const [confirm,ask]=useState(false)
  const result=useMemo(()=>recall(events,p,minutes,now,snap?session.snap:undefined),[events,p,minutes,now,snap,session.snap])
  const {notes,count,end}=result
  const bar=stepsPerBar(p)
  const offset=mode==='append'?Math.ceil(pattern.notes.reduce((n,v)=>Math.max(n,v.start+v.length),0)/bar)*bar:0
  const room=250000-p.patterns.reduce((n,row)=>n+row.notes.length,0)
  const canvas=useRef<HTMLCanvasElement>(null)
  useLayoutEffect(()=>{
    const ctx=canvas.current?.getContext('2d')
    if(!ctx)return
    const w=ctx.canvas.width,h=ctx.canvas.height
    ctx.clearRect(0,0,w,h)
    if(!end)return
    const colors=new Map(p.channels.map(c=>[c.id,c.color]))
    const length=Math.ceil(end/bar)*bar
    const unit=w/length
    const skip=Math.ceil(length/(100*bar))
    ctx.fillStyle='#ffffff1c'
    for(let i=0;i<length;i+=bar*skip)ctx.fillRect(Math.floor(i*unit),0,1,h)
    let lo=127,hi=0
    for(const n of notes){lo=Math.min(lo,n.pitch);hi=Math.max(hi,n.pitch)}
    const height=Math.min(12,(h-12)/(hi-lo+1))
    for(const n of notes){
      ctx.fillStyle=colors.get(n.channel)!
      ctx.fillRect(n.start*unit,(h-height)/2+((lo+hi)/2-n.pitch)*height,Math.max(1,n.length*unit-.5),height*.86)
    }
  },[notes,end,p,bar])
  const tooMany=room<notes.length||offset+end>1000000||mode==='new'&&p.patterns.length>=1024
  return <Dialog title="Dump score log to pattern" close={close}>
    <div className="dw-score-panel">
      <div className="dw-key-top">
        <label>Recall<select aria-label="Score log range" value={minutes} onChange={e=>time(+e.target.value)}>
          {durations.map(m=><option key={m} value={m}>Last {m} minutes</option>)}
        </select></label>
        <label>Destination<select aria-label="Score destination" value={mode} onChange={e=>select(e.target.value)}>
          <option value="current">Merge into {pattern.name}</option>
          <option value="append">Append to {pattern.name}</option>
          <option value="new">New pattern</option>
        </select></label>
      </div>
      <canvas width="1040" height="220" ref={canvas}/>
      <div className="dw-score-row">
        <b>{notes.length} notes · {count.size} channels</b>
        <span>{Math.ceil(end/bar)} bars at {p.bpm} BPM</span>
        <label><input type="checkbox" checked={snap} onChange={e=>round(e.target.checked)} disabled={!session.snap}/> Snap to grid</label>
      </div>
      <div className="dw-score-channels">{p.channels.map(ch=>count.has(ch.id)&&<span key={ch.id}><i style={{background:ch.color}}/>{ch.name} · {count.get(ch.id)}</span>)}</div>
      <p>{notes.length?'Original channel assignments and velocities are preserved.':'Play notes with MIDI or the typing keyboard. You can recall them even when recording is off.'}</p>
      <p>The log stays in memory for up to 30 minutes or 250,000 notes. Closing this project clears it.</p>
      {tooMany&&<p role="alert">This selection exceeds the project limits. Choose a shorter time range.</p>}
      <div className="dw-actions">
        <button disabled={!events.length} onClick={()=>{
          if(!confirm){ask(true);return}
          t.log.clear()
          keep([])
          ask(false)
        }}>{confirm?'Confirm clear':'Clear log'}</button>
        <button onClick={close}>Cancel</button>
        <button disabled={tooMany||!notes.length} onClick={()=>{
          const dest=mode==='new'?makePattern(p.patterns.length+1,bar):pattern
          edit(d=>{
            if(mode==='new')d.patterns.push({...dest,notes:[],name:'Score log '+(p.patterns.length+1)})
            writeScore(d,dest.id,notes,offset)
          })
          t.stop()
          selectPattern(dest.id)
          selectChannel(notes[0]!.channel)
          session.setMode('pattern')
          open()
        }}>Dump score</button>
      </div>
    </div>
  </Dialog>
}
