import { loadStepOptions, saveStepOptions, stepCell, type PianoStep } from './editorsStep'
import { inputTrigger } from './captureTrigger'
import { ensurePunch, loadRecording, patternPunch, recordedStart } from './recordControls'
import { tempoMap } from './tempo'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { validRange, type TimeRange } from './audioPlan'
import { DawAudio, type PlaybackTap } from './audio'
import { clamp, songLength, uid, type Channel, type Mode, type Project } from './model'
import { change, resizePattern, startHistory, stepNote, travel, type Edit } from './project'
import { persist, saveVersion, type Session } from './persistence'
import { quantize } from './editorsTimeline'
import { drumTrigger } from './drumKit'
import { type StepGroup, type PlayedNote, ScoreLog, extendStep, writeStep } from './scoreLog'
import { loadTyping } from './typing'
import { fitPitch, type Scale } from './editorsTools'

export const errorText=(e:unknown)=>e instanceof Error?e.message:String(e)
export function openSession(project:Project):Session {
  const pattern=project.patterns.find(a=>a.notes.length)??project.patterns[0]!
  const channel=pattern.notes[0]?.channel??project.channels[0]!.id
  const mode=project.clips.some(c=>!c.muted&&!project.mutedTracks.includes(c.track))?'song':'pattern'
  return {id:uid(),project,pattern:pattern.id,channel,mode}
}

export function useSession(initial:Session,report:(message:string)=>void) {
  const [history,update]=useState(()=>startHistory(initial.project))
  useEffect(()=>{if(history.error)report(history.error)},[history,report])
  const [patternId,selectPattern]=useState(initial.pattern)
  const [channelId,selectChannel]=useState(initial.channel)
  const [mode,setMode]=useState(initial.mode)
  const [snap,setSnap]=useState(1)
  const [status,setStatus]=useState('Local project')
  const edit=useCallback<Edit>((mutate,group)=>update(h=>change(h,mutate,group)),[])
  const undo=useCallback(()=>update(h=>travel(h,false)),[])
  const redo=useCallback(()=>update(h=>travel(h,true)),[])
  const project=history.current
  const pattern=project.patterns.find(a=>a.id===patternId)??project.patterns[0]!
  const channel=project.channels.find(c=>c.id===channelId)??project.channels[0]!
  const latest=useRef<Session>(initial)
  const lastVersion=useRef({at:Date.now(),project:initial.project})
  const temporary=useRef(false)
  const pending=useRef(false)
  const flushed=useRef<Promise<void>>(Promise.resolve())
  const flush=useCallback(()=>{
    if (!pending.current) return flushed.current
    const session=latest.current
    pending.current=false
    flushed.current=persist(session).then(saved=>{
      if(latest.current!==session)return
      setStatus(saved?'Saved locally':'Temporary · export to keep')
      if(!saved&&!temporary.current)report('Local storage is unavailable. This session is temporary. Use File → Save project before closing Studio.')
      temporary.current=!saved
      if(saved&&lastVersion.current.project!==session.project&&Date.now()-lastVersion.current.at>=300000) {
        lastVersion.current={at:Date.now(),project:session.project}
        void saveVersion(session,true).catch(()=>report('Project saved. Local storage could not keep an additional backup.'))
      }
    }).catch(e=>{
      pending.current=true
      setStatus('Local save failed')
      report('Could not save locally. Use File → Save project. '+errorText(e))
      throw e
    })
    return flushed.current
  },[report])
  useLayoutEffect(()=>{
    latest.current={project,mode,pattern:pattern.id,channel:channel.id,id:initial.id}
    pending.current=true
    setStatus('Saving…')
    const timer=window.setTimeout(()=>{void flush().catch(()=>{})},300)
    return ()=>window.clearTimeout(timer)
  },[project,pattern.id,channel.id,mode,flush,initial.id])
  useEffect(()=>{
    const save=()=>void flush().catch(()=>{})
    const hidden=()=>{if(document.visibilityState==='hidden')save()}
    window.addEventListener('pagehide',save)
    document.addEventListener('visibilitychange',hidden)
    return ()=>{
      window.removeEventListener('pagehide',save)
      document.removeEventListener('visibilitychange',hidden)
      save()
    }
  },[flush])
  return {history,project,edit,version:()=>saveVersion(latest.current),undo,redo,channel,pattern,selectPattern,selectChannel,mode,setMode,snap,setSnap,status,flush}
}
export type EditorSession=ReturnType<typeof useSession>

type Held = {
  stop:AbortController; hits:PlayedNote[];step?:string
  note?:{pattern:string;channel:string;start:number;pitches:number[];velocity:number;offset:number;time:number;color?:number}
}

// Transport ticks should repaint the position readers, never the entire sample
// library, mixer or every sequencer control in a large project.
export function playhead() {
  const listeners = new Set<()=>void>()
  let step=0
  return {
    get:()=>step,
    subscribe:(listener:()=>void)=>{
      listeners.add(listener)
      return ()=>{listeners.delete(listener)}
    },
    set:(value:number)=>{
      if(value===step)return
      step=value
      for(const fn of listeners)fn()
    },
  }
}
export type Playhead=ReturnType<typeof playhead>
export function useStep(cursor:Playhead) {
  return useSyncExternalStore(cursor.subscribe,cursor.get)
}

export function useTransport(session:EditorSession,report:(message:string)=>void,visible:boolean) {
  const [audio]=useState(()=>new DawAudio())
  const [playing,setPlaying]=useState(false)
  const [trigger]=useState(inputTrigger)
  const [waitForInput,setWaitForInput]=useState(false)
  const pendingInput=useSyncExternalStore(trigger.subscribe,trigger.get)
  const toggleWait=useCallback(()=>{
    trigger.cancel()
    setWaitForInput(on=>!on)
  },[trigger])
  useEffect(()=>{
    if(!visible)trigger.cancel()
    return trigger.cancel
  },[visible,trigger])
  const [loop,setLoop]=useState(true)
  const [metronome,setMetronome]=useState(false)
  const [armed,arm]=useState(false)
  const [recordOptions,setRecordOptions]=useState(loadRecording)
  useEffect(()=>{
    try{localStorage.setItem('orion.daw.record.options',JSON.stringify(recordOptions))}catch{/* session only */}
  },[recordOptions])
  const [countIn,setCountIn]=useState(0)
  const [typing,setTyping]=useState(false)
  const [keyboard,setKeyboard]=useState(loadTyping)
  const [stepEdit,setStepEdit]=useState(false)
  const [stepOptions,setStepOptions]=useState(loadStepOptions)
  useEffect(()=>saveStepOptions(stepOptions),[stepOptions])
  const pianoStep=useRef<PianoStep|undefined>(undefined)
  const setStepGrid=useCallback((grid:PianoStep)=>{
    pianoStep.current=grid
    return ()=>{if(pianoStep.current===grid)pianoStep.current=undefined}
  },[])
  const [log]=useState(()=>new ScoreLog())
  const group=useRef<StepGroup|undefined>(undefined)
  const scale=useRef<{root:number;scale:Scale}|undefined>(undefined)
  const setMidiScale=useCallback((root:number,s?:Scale)=>{scale.current=s?{root,scale:s}:undefined},[])
  useEffect(()=>{
    try{localStorage.setItem('orion.daw.typing',JSON.stringify(keyboard))}catch{/* session only */}
  },[keyboard])
  useEffect(()=>{
    const expire=window.setInterval(()=>log.expire(),60000)
    return ()=>{window.clearInterval(expire);log.clear()}
  },[log])
  const [cursor]=useState(playhead)
  const setStep=cursor.set
  const held=useRef(new Map<string,Held>())
  const {project,pattern,channel,mode,setMode,snap,edit}=session
  const [ranges,storeRanges]=useState(new Map<string,TimeRange>())
  const length=useMemo(()=>songLength(project),[project.clips,project.automation,project.signature,project.markers])
  const songKey='song:'+(project.arrangement?.id??'main')
  const total=mode==='pattern'?pattern.length:length
  const songRange=useMemo(()=>validRange(ranges.get(songKey),length),[ranges,length,songKey])
  const patternRange=useMemo(()=>validRange(ranges.get('pattern:'+pattern.id),pattern.length),[ranges,pattern.id,pattern.length])
  const range=mode==='song'?songRange:patternRange
  const setRange=useCallback((selection:TimeRange|undefined,as:Mode)=>{
    const key=as==='song'?songKey:'pattern:'+pattern.id
    const next=validRange(selection,as==='song'?length:pattern.length)
    storeRanges(map=>{
      const copy=new Map(map)
      if(next)copy.set(key,next)
      else copy.delete(key)
      return copy
    })
    if(next) {
      setMode(as)
      if(!audio.playing())cursor.set(next.start)
    }
  },[length,pattern.id,pattern.length,cursor,setMode,audio,songKey])
  const position=()=>clamp(cursor.get(),0,total)
  useLayoutEffect(()=>{if(cursor.get()>total)cursor.set(total)},[cursor,total])
  useEffect(()=>{
    audio.onPreviewError=e=>report(errorText(e))
    return ()=>{audio.onPreviewError=undefined}
  },[audio,report])
  const preview=useCallback((voice:Channel, pitch=60, velocity=.84,lengthSeconds?:number,signal?:AbortSignal,color?:number)=>{
    void audio.preview(voice,pitch,velocity,lengthSeconds,signal,color).catch(e=>report(errorText(e)))
  },[audio,report])
  const play=useCallback((from:number,as:Mode,beats=0,record?:{range:TimeRange;loop:boolean},tap?:PlaybackTap)=>{
    trigger.cancel()
    setMode(as)
    if(record){setRange(record.range,as);setLoop(record.loop)}
    setStep(from)
    setPlaying(true)
    return audio.play(project,as,pattern.id,from,record?.loop??loop,metronome,record?.range??(as==='song'?songRange:patternRange),beats,tap).then(()=>audio.playing()).catch(e=>{
      setPlaying(false)
      report(errorText(e))
      return false
    })
  },[audio,loop,metronome,pattern.id,project,report,setMode,songRange,patternRange,setRange,trigger])
  const seek=useCallback((from:number,as:Mode)=>{
    trigger.cancel()
    if(audio.playing()) play(from,as)
    else {setMode(as);setStep(from)}
  },[audio,play,setMode,trigger])
  const keyUp=useCallback((id:string)=>{
    const key=held.current.get(id)
    if(!key)return
    key.stop.abort()
    const now=performance.now()
    for(const n of key.hits)n.end=now
    held.current.delete(id)
    if(key.step&&![...held.current.values()].some(k=>k.step===key.step))group.current=undefined
    if(!key.note)return
    const captured=key.note
    const clock=tempoMap(project,mode,captured.pattern)
    const elapsed=clock.step(clock.time(captured.start)+(performance.now()-captured.time)/1000)-captured.start
    const length=Math.max(snap||.125,quantize(elapsed,snap))
    edit(d=>{
      const a=d.patterns.find(a=>a.id===captured.pattern)
      if(!a||!d.channels.some(c=>c.id===captured.channel))return
      const at=((captured.start+captured.offset)%a.length+a.length)%a.length
      for(const pitch of captured.pitches)a.notes.push({...stepNote(captured.channel,at,pitch,Math.min(length,a.length-at),captured.velocity),color:captured.color})
    })
  },[edit,project,mode,snap])
  const allUp=useCallback(()=>{for(const key of held.current.keys())keyUp(key)},[keyUp])
  const stop=useCallback((pause=false)=>{
    trigger.cancel()
    allUp()
    setStep(pause?audio.position():range?.start??0)
    audio.stop()
    setPlaying(false)
  },[allUp,audio,range,setStep,trigger])
  const playCurrent=useRef(()=>play(position(),mode,armed?countIn:0))
  playCurrent.current=()=>{
    const step=position()
    const start=range&&(step<range.start||step>=range.end)?range.start:step>=total?0:step
    return play(start,mode,armed?countIn:0)
  }
  const toggle=()=>{
    if(trigger.get()){trigger.cancel();return}
    if(audio.playing())return stop(true)
    if(!waitForInput)return playCurrent.current()
    void audio.primeOutput().catch(e=>report(errorText(e)))
    return trigger.arm('transport',()=>playCurrent.current())
  }
  const toggleStep=()=>{
    trigger.cancel()
    allUp()
    group.current=undefined
    if(!stepEdit) {
      if(audio.playing())stop()
      if(mode!=='pattern'){setMode('pattern');cursor.set(0)}
    }
    setStepEdit(!stepEdit)
  }
  const stepAdvance=useCallback((direction:1|-1)=>{
    if(!stepEdit||audio.playing())return false
    if(mode!=='pattern')setMode('pattern')
    const from=mode==='pattern'?cursor.get():0
    const cell=stepCell(project,pattern.id,channel.id,from,snap,stepOptions,pianoStep.current)
    const next=direction>0?cell.end:cell.back
    const previous=group.current
    if(direction===1&&previous?.pattern===pattern.id&&previous.channel===channel.id&&Math.abs(previous.end-from)<1e-6)
      group.current=extendStep(edit,previous,next)
    else {
      group.current=undefined
      if(next>pattern.length)edit(d=>resizePattern(d,pattern.id,next))
    }
    cursor.set(next)
    return true
  },[stepEdit,stepOptions,project,audio,mode,setMode,pattern.id,channel.id,pattern.length,snap,cursor,edit])
  const keyDown=useCallback((id:string,notes:number|number[],velocity=.83,midiChannel?:number)=>{
    if(held.current.has(id))return
    const map=id.startsWith('midi:')&&!channel.drum&&!channel.slices?scale.current:undefined
    const pitches=[...new Set((Array.isArray(notes)?notes:[notes]).map(n=>map?fitPitch(n,map.root,map.scale):n))]
    if(!pitches.length)return
    trigger.fire()
    const color=channel.midiThrough?midiChannel:undefined
    const key:Held={stop:new AbortController(),hits:log.play(channel.id,pitches,velocity,performance.now(),color)}
    held.current.set(id,key)
    for(const pitch of pitches) {
      if(channel.drum)drumTrigger(channel,pitch,velocity)
      if(channel.slices)window.dispatchEvent(new CustomEvent('orion:slice-hit',{detail:{channel:channel.id,pitch}}))
      void audio.preview(channel,pitch,velocity,90,key.stop.signal,color).catch(e=>report(errorText(e)))
    }
    if(stepEdit&&!audio.playing()){
      if(mode!=='pattern')setMode('pattern')
      const pos=mode==='pattern'?cursor.get():0
      if(pos>=1000000){report('Reached the end of the pattern.');return}
      const cell=stepCell(project,pattern.id,channel.id,pos,snap,stepOptions,pianoStep.current)
      const row=writeStep(edit,pattern.id,channel.id,pitches,velocity,pos,snap,group.current,color,cell)
      group.current=row
      key.step=row.id
      cursor.set(row.end)
      return
    }
    if(!armed||recordOptions.filter==='automation')return
    const position=audio.inputStep()
    if(position===undefined)return
    let offset=0,placement
    if(mode==='song') {
      const punch=patternPunch(project,pattern,position)
      if(!punch){report('Free a Playlist track before recording into this song.');return}
      const clip=punch.create
      if(clip)edit(d=>ensurePunch(d,clip))
      placement=punch.clip
      offset=punch.offset
    }
    const start=recordedStart(position,snap,range,pattern.length,offset,placement)
    key.note={channel:channel.id,pattern:pattern.id,start,offset,time:performance.now(),pitches,velocity,color}
  },[armed,recordOptions.filter,audio,channel,edit,mode,pattern,project,report,snap,log,stepEdit,stepOptions,cursor,setMode,trigger,range])
  useEffect(()=>{
    audio.update(project,mode,pattern.id,loop,metronome,range)
  },[audio,project,mode,pattern.id,loop,metronome,range])
  useEffect(()=>{
    if(!playing)return
    let frame=0, timer=0,last=0
    function paint() {
      if(!audio.playing()) {
        setPlaying(false)
        setStep(range?.start??0)
        if(audio.lastError)report(audio.lastError)
        return
      }
      if(!visible) {timer=window.setTimeout(paint,500);return}
      const now=performance.now()
      if(now-last>=1000/32) {setStep(audio.position());last=now}
      frame=requestAnimationFrame(paint)
    }
    paint()
    return ()=>{cancelAnimationFrame(frame);clearTimeout(timer)}
  },[audio,playing,visible,report,range,setStep])
  useEffect(()=>{
    window.addEventListener('blur',allUp)
    return ()=>window.removeEventListener('blur',allUp)
  },[allUp])
  useEffect(()=>()=>audio.dispose(),[audio])
  return {audio,playing,trigger,waitForInput,pendingInput,toggleWait,songRange,patternRange,range,setRange,loop,setLoop,metronome,setMetronome,armed,arm,recordOptions,setRecordOptions,countIn,setCountIn,typing,setTyping,keyboard,setKeyboard,setMidiScale,setStepGrid,stepOptions,setStepOptions,stepEdit,toggleStep,stepAdvance,log,cursor,get step(){return position()},preview,play,stop,seek,total,toggle,keyDown,keyUp,allUp}
}
export type Transport=ReturnType<typeof useTransport>
