import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Play, Repeat, Square } from 'lucide-react'
import { switches } from './routingLayers'
import { tempoMap } from './tempo'
import { DawAudio } from './audio'
import { propertyLevel, type Parameter } from './editorsParameters'
import { endOf } from './editorsTimeline'
import type { Channel, Note, Pattern, Project } from './model'
import type { TimeRange } from './audioPlan'

type Props={
  notes:Note[];original:Note[];project:Project;channel:Channel;pattern:Pattern
  guide?:Pattern;control?:Parameter;span:TimeRange;stopTransport?:()=>void;cue?:TimeRange
}

function bounds(notes:Note[],guide?:Pattern) {
  let low=127,high=0
  for(const source of [notes,guide?.notes??[]])for(const n of source) {
    low=Math.min(low,n.pitch)
    high=Math.max(high,n.pitch)
  }
  const pad=Math.max(0,Math.ceil((12-(high-low))*.5))
  return {low:low-pad,high:high+pad}
}

export function Audition({notes,original,project,channel,pattern,guide,span,stopTransport,control='velocity',cue}:Props) {
  const [playing,setPlaying]=useState(false)
  const [dry,dryRun]=useState(false)
  const [loop,repeat]=useState(true)
  const [include,hear]=useState(false)
  const [error,warn]=useState('')
  const pointer=useRef<HTMLDivElement>(null)
  const audio=useRef<DawAudio|null>(null)
  const token=useRef(0)
  const frame=useRef(0)
  const data=dry&&original.length?original:notes
  const {low,high}=useMemo(()=>bounds(data,guide),[data,guide])
  const {start}=span
  const end=useMemo(()=>data.reduce((v,n)=>Math.max(v,endOf(n)),span.end),[data,span.end])
  const length=end-start
  const duration=useMemo(()=>{
    try {
      const clock=tempoMap(project,'pattern',pattern.id)
      return clock.time(end)-clock.time(start)
    } catch {return length*15/project.bpm}
  },[project,pattern.id,start,end,length])
  const height=Math.min(10,100/(high-low+1))
  const preview=useMemo(()=>{
    const ids=new Set(project.channels.map(c=>c.id))
    const guideNotes=include&&guide?guide.notes.map(n=>ids.has(n.channel)?n:{...n,channel:channel.id}):[]
    let all=data.concat(guideNotes)
    const used=new Set(all.map(n=>n.channel))
    for(const r of project.layers??[])if(used.has(r.source)&&r.enabled) {
      for(const b of r.branches)if(b.enabled)used.add(b.target)
      const triggers=switches(r)
      if(triggers.size) {
        const ids=new Set(all.map(n=>n.id))
        const context=pattern.notes.filter(n=>n.channel===r.source&&!n.slide&&triggers.has(n.pitch)&&!ids.has(n.id))
        if(context.length)all=context.concat(all)
      }
    }
    const channels=project.channels.filter(c=>used.has(c.id)).map(c=>({...c,muted:false,solo:false}))
    const score={...pattern,notes:all,length:Math.max(pattern.length,end)}
    return {...project,patterns:[score],channels,clips:[],automation:[],alternates:[]}
  },[data,guide,include,project,channel.id,pattern,end])
  function stop() {
    token.current++
    cancelAnimationFrame(frame.current)
    audio.current?.stop()
    setPlaying(false)
  }
  function startAudio(range?:TimeRange) {
    const engine=audio.current??=new DawAudio({externalMidi:false})
    const id=++token.current
    warn('')
    stopTransport?.()
    setPlaying(true)
    cancelAnimationFrame(frame.current)
    function update() {
      if(id!==token.current)return
      if(!engine.playing()) {
        if(engine.lastError)warn(engine.lastError)
        stop()
        return
      }
      if(pointer.current)pointer.current.style.left=(engine.position()-start)/length*100+'%'
      frame.current=requestAnimationFrame(update)
    }
    void engine.play(preview,'pattern',pattern.id,range?.start??start,!range&&loop,false,range??{start,end}).then(update).catch(e=>{
      if(id!==token.current)return
      stop()
      warn(e instanceof Error?e.message:String(e))
    })
  }
  useLayoutEffect(()=>()=>{
    token.current++
    cancelAnimationFrame(frame.current)
    audio.current?.dispose()
    audio.current=null
  },[])
  useLayoutEffect(()=>{
    if(!playing)return
    const id=token.current
    const timer=setTimeout(()=>{if(token.current===id)startAudio()},80)
    return ()=>clearTimeout(timer)
  },[preview,loop,start,end])
  const lastCue=useRef(cue)
  useLayoutEffect(()=>{
    if(cue&&cue!==lastCue.current)startAudio(cue)
    lastCue.current=cue
  },[cue])
  return <div className="daw-note-preview">
    <div className="daw-note-score">
      <svg aria-hidden="true" viewBox="0 0 100 100" preserveAspectRatio="none">
        {guide?.notes.slice(0,1000).map((n,i)=><rect key={'g'+i} x={(n.start-start)/length*100} y={(high-n.pitch)*height}
          width={Math.max(.5,n.length/length*100-.25)} height={height*.9} fill="#8fb7d2" fillOpacity=".52"/>)}
        {data.slice(0,1500).map((n,i)=><rect key={i} x={(n.start-start)/length*100} y={(high-n.pitch)*height}
          width={Math.max(.6,n.length/length*100-.25)} height={height*.9} fill={n.slide?'#ffe199':undefined}
          fillOpacity={n.muted?.18:.4+.6*n.velocity}/>)}
      </svg>
      <i ref={pointer} hidden={!playing}/>
    </div>
    <div className="daw-note-levels">
      <svg aria-hidden="true" viewBox="0 0 100 100" preserveAspectRatio="none">
        {data.slice(0,1500).map((n,i)=>{
          const level=propertyLevel(n,control)*100
          return <rect key={i} x={(n.start-start)/length*100} y={100-level}
            width={.75} height={level} fillOpacity={n.muted?.18:.85}/>
        })}
      </svg>
    </div>
    <div className="daw-note-caption">
      <button onClick={playing?stop:()=>startAudio()} aria-pressed={playing} title="Audition with channel instruments and mixer effects (Space)" data-audition>
        {playing?<Square size={11} fill="currentColor"/>:<Play size={12} fill="currentColor"/>}
        {playing?'Stop':'Preview'}
      </button>
      <button aria-label="Loop preview" aria-pressed={loop} onClick={()=>repeat(!loop)}><Repeat size={13}/></button>
      <button disabled={!original.length} aria-pressed={dry&&!!original.length} onClick={()=>dryRun(!dry)}>Original</button>
      {guide&&<button aria-pressed={include} title="Play the reference with the result" onClick={()=>hear(!include)}>Guide</button>}
    </div>
    <small>{data.length.toLocaleString()} notes · {duration.toFixed(2)} s{data.length>1500?' · first 1,500 shown':''}</small>
    {error&&<small role="alert">{error}</small>}
  </div>
}
