import { type RefObject, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { GridMap, PerformanceControl } from './midiSurfaceGrid'
import { clamp, type Clip, type Project } from './model'
import type { Edit } from './project'
import { capturedClips, lookup, type Catalog, type Surface } from './liveGrid'
import { LiveEngine } from './liveEngine'
import type { PerformanceRequest } from './liveSelection'

export type LiveProps={
  project:Project;projectId:string;edit:Edit;active:boolean;visible:boolean
  surface?:RefObject<PerformanceControl|null>;padMap?:GridMap;stopTransport:()=>void;playing:boolean;showPlaylist:()=>void
  request?:PerformanceRequest;received?:()=>void
}
export const keyRows=['QWERTYUI','ASDFGHJK','ZXCVBNM,']
const errorText=(e:unknown)=>e instanceof Error?e.message:'Could not play this performance.'
export type Take={clips:Clip[];until:number}

export function usePerformance(props:LiveProps,grid:Surface,sources:Catalog,rowBank:number,colBank:number,takes:Map<string,Take>) {
  const {active,visible,playing,project:p,projectId,edit,stopTransport,showPlaylist}=props
  const ref=useRef<LiveEngine|null>(null)
  const [take,setTake]=useState<Take|undefined>(()=>takes.get(projectId))
  const [click,toggleClick]=useState(false)
  const [error,report]=useState('')
  const [position,setPosition]=useState(0)
  const [running,setRunning]=useState(false)
  const held=useRef(new Map<string,[number,number]>())
  const frame=useRef(0)

  function stop() {
    const engine=ref.current
    if(!engine)return take
    const until=engine.position()
    const next={clips:engine.sequence.take,until}
    engine.stop()
    ref.current=null
    held.current.clear()
    cancelAnimationFrame(frame.current)
    setRunning(false)
    setPosition(until)
    if(next.clips.length&&until>0){setTake(next);takes.set(projectId,next)}
    return next
  }

  function start() {
    if(ref.current)return ref.current
    if(!visible)return
    try {
      if(playing)stopTransport()
      report('')
      const engine=new LiveEngine(p,grid,e=>{
        if(engine!==ref.current)return
        stop()
        report(errorText(e))
      })
      engine.click=click
      ref.current=engine
      setRunning(true)
      setPosition(0)
      void engine.start()
      let prev=0
      function tick(time:number) {
        if(engine!==ref.current)return
        if(time-prev>33) {
          prev=time
          setPosition(engine.position())
        }
        frame.current=requestAnimationFrame(tick)
      }
      tick(0)
      return engine
    } catch(e){report(errorText(e))}
  }

  function capture() {
    const result=stop()??take
    if(!result)return
    try {
      const clips=capturedClips(p,result.clips,result.until)
      if(!clips.length)return report('Trigger a clip before capturing a take.')
      edit(d=>{d.clips.push(...clips)})
      report('')
      setTake(undefined)
      takes.delete(projectId)
      setPosition(0)
      showPlaylist()
    } catch(e) {report(errorText(e))}
  }

  function release(id:string) {
    const hit=held.current.get(id)
    if(!hit)return
    held.current.delete(id)
    ref.current?.sequence.release(hit[0],hit[1])
  }

  function launch(row:number,col:number,id?:string,velocity=1) {
    const lane=grid.rows[row]
    if(!lane||!grid.scenes[col])return
    if(!lane.cells[col])return ref.current?.sequence.cue(row,-1)
    const source=lookup(sources,lane.cells[col])
    if(!source)return report('The source was removed. Assign another pattern or clip.')
    if(source.clip?.muted)return report('This source clip is muted in the Playlist.')
    report('')
    const engine=start()
    if(!engine)return
    const hold=!!id&&(lane.press==='hold'||lane.press==='motion')
    engine.sequence.cue(row,col,velocity,undefined,!hold,hold)
    if(id&&hold)held.current.set(id,[row,col])
  }

  function scene(col:number,layer=false) {
    if(!grid.scenes[col])return
    start()?.sequence.scene(col,layer)
  }
  function toggle(){if(ref.current)stop();else start()}

  useLayoutEffect(()=>{
    if(!visible||playing)stop()
    else ref.current?.update(p,grid)
  },[visible,playing,p,grid])
  useLayoutEffect(()=>()=>{
    cancelAnimationFrame(frame.current)
    const engine=ref.current
    if(engine) {
      const until=engine.position()
      if(engine.sequence.take.length&&until>0)takes.set(projectId,{clips:engine.sequence.take,until})
      engine.stop()
    }
    ref.current=null
  },[])
  useEffect(()=>{
    if(!active)for(const id of held.current.keys())release(id)
  },[active])

  useEffect(()=>{
    if(!active||!visible)return
    function key(e:KeyboardEvent) {
      if(e.defaultPrevented||e.ctrlKey||e.metaKey||e.altKey||e.isComposing||
        (e.target instanceof HTMLElement&&e.target.closest('input,textarea,select,[contenteditable=true],[role=menu],[role=dialog]')))return
      const key=e.code==='Comma'?',':e.code.replace('Key','')
      const row=keyRows.findIndex(r=>key.length===1&&r.includes(key))
      const digit=/^Digit[1-8]$/.test(e.code)?Number(e.code.slice(-1))-1:-1
      if(row<0&&digit<0&&e.code!=='Space'&&e.code!=='Escape')return
      e.preventDefault()
      e.stopPropagation()
      if(e.repeat)return
      if(e.code==='Space')toggle()
      else if(e.code==='Escape')ref.current?.sequence.cancel()
      else if(digit>=0)scene(colBank+digit,e.shiftKey)
      else launch(rowBank+row+(e.shiftKey?3:0),colBank+keyRows[row]!.indexOf(key),e.code)
    }
    function up(e:KeyboardEvent){release(e.code)}
    function blur(){for(const id of held.current.keys())release(id)}
    function midi(event:Event) {
      const {id,pitch,down,velocity}=(event as CustomEvent).detail
      if(!down)return release(id)
      if(!Number.isInteger(pitch))return
      if(pitch>=100&&pitch<108)return scene(colBank+pitch-100)
      if(pitch<36||pitch>99)return
      launch(rowBank+Math.floor((pitch-36)/8),colBank+(pitch-36)%8,id,clamp(velocity??1,0,1))
    }
    window.addEventListener('keydown',key,true)
    window.addEventListener('keyup',up,true)
    window.addEventListener('blur',blur)
    window.addEventListener('orion:live-pad',midi)
    return ()=>{
      window.removeEventListener('keydown',key,true)
      window.removeEventListener('keyup',up,true)
      window.removeEventListener('blur',blur)
      window.removeEventListener('orion:live-pad',midi)
    }
  },[active,visible,playing,p,grid,rowBank,colBank,click,stopTransport])

  return {
    engine:ref.current,position,running,error,click,launch,scene,toggle,stop,capture,release,
    toggleClick:()=>{if(ref.current)ref.current.click=!click;toggleClick(!click)},
    captured:!!take,stopAll:()=>ref.current?.sequence.scene(-1),cancel:()=>ref.current?.sequence.cancel(),
    stopRow:(index:number)=>ref.current?.sequence.cue(index,-1),
  }
}
