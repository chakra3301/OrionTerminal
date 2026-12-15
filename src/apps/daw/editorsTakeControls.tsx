import { useEffect, useMemo, useRef, useState, type MouseEvent } from 'react'
import { ArrowUp, Blend, Layers, Play, ScanSearch, Square, Unlink, X } from 'lucide-react'
import { Tool, usePopup, type MenuItem } from './controls'
import { DawAudio } from './audio'
import type { TimeRange } from './audioPlan'
import { stepsPerBeat, type Pattern, type Clip } from './model'
import { overlapAudition, sourceAudition, songAudition, type Audition } from './editorsClipAudition'
import type { EditorProps } from './Editors'
import { applyFades, fadePartners, overlapPlan, removeFades } from './editorsFades'
import { arrangeTakes, compPlan, defaultCompFade, detachTakes, selectedTakes, takeGroups } from './editorsTakes'
import './editorsTakes.css'

const end=(c:Clip)=>c.start+c.length
type Props=EditorProps&{
  selected:Set<string>;select:(ids:Set<string>)=>void;audio:Map<string,unknown>
  showArea:(left:number,top:number,right:number,bottom:number)=>void
  visible:boolean;comping:boolean;open:(flag:boolean)=>void
}
export function useTakes(props:Props) {
  const {project:p,edit,audio,selected,select,range,visible,comping,open}=props
  const {menu,message}=usePopup()
  const [fade,setFade]=useState(defaultCompFade)
  const [show,toggle]=useState(true)
  const [showFade,flipFade]=useState(true)
  const partners=useMemo(()=>visible&&show?fadePartners(p.clips):undefined,[visible,show,p.clips])
  const [showGain,flipGain]=useState(true)
  const [snapFade,flipSnap]=useState(false)
  const [cursor,setCursor]=useState<number>()
  const releasePointer=useRef<(()=>void)|undefined>(undefined)
  const [focused,focus]=useState<string>()
  const [playing,mark]=useState<string>()
  const player=useRef<DawAudio|null>(null)
  const token=useRef(0)
  const delay=useRef(0)
  const groups=useMemo(()=>takeGroups(visible?p.clips:[]),[visible,p.clips])
  const prints=useMemo(()=>{
    const index=new Map<string,Map<string,Clip[]>>()
    for(const [id,group] of groups) {
      const bySource=new Map<string,Clip[]>()
      for(const c of group) {
        if(c.takeLane)break
        if(c.muted)continue
        let entries=bySource.get(c.pattern)
        if(!entries)bySource.set(c.pattern,entries=[])
        entries.push(c)
      }
      index.set(id,bySource)
    }
    return index
  },[groups])
  const names=useMemo(()=>new Map(p.patterns.map(a=>[a.id,a.name])),[p.patterns])
  const batch=useMemo(()=>visible?selectedTakes(p.clips,selected,audio):[],[visible,p.clips,selected,audio])
  const current=useMemo(()=>{
    if(!visible||!groups.size)return
    const clip=p.clips.find(c=>c.take&&selected.has(c.id))
    return clip?.take??(focused&&groups.has(focused)?focused:groups.keys().next().value)
  },[p.clips,selected,focused,groups,visible])
  const {group,takes,comp,take}=useMemo(()=>{
    const group=groups.get(current??'')??[]
    const takes=group.filter(c=>c.takeLane)
    const comp=group.filter(c=>!c.takeLane)
    const take=takes.find(c=>selected.has(c.id))??takes.find(c=>c.pattern===comp[0]?.pattern)??takes[0]
    return {group,takes,comp,take}
  },[groups,current,selected])
  const stop=()=>{
    token.current++
    releasePointer.current?.()
    releasePointer.current=undefined
    setCursor(undefined)
    clearTimeout(delay.current)
    player.current?.stop()
    mark(undefined)
  }
  useEffect(()=>{
    if(props.playing||!props.active||props.recording||!visible)stop()
  },[props.playing,props.active,props.recording,visible])
  useEffect(()=>stop(),[p,comping])
  useEffect(()=>()=>{
    token.current++
    releasePointer.current?.()
    clearTimeout(delay.current)
    player.current?.dispose()
    player.current=null
  },[])
  function choose(c:Clip) {
    focus(c.take)
    select(new Set([c.id]))
  }
  function play(plan?:Audition,pointer?:number) {
    const was=playing
    stop()
    if(!plan||props.recording||pointer===undefined&&was===plan.id)return
    const engine=player.current??=new DawAudio({externalMidi:false})
    const id=++token.current
    props.stopTransport?.()
    mark(plan.id)
    if(pointer!==undefined) {
      // Virtualized picker rows can unmount while the button is down.
      // Capture release on window so playback cannot get stuck.
      const release=(e:PointerEvent)=>{if(e.pointerId===pointer)stop()}
      window.addEventListener('blur',stop)
      window.addEventListener('pointerup',release,true)
      window.addEventListener('pointercancel',release,true)
      releasePointer.current=()=>{
        window.removeEventListener('blur',stop)
        window.removeEventListener('pointerup',release,true)
        window.removeEventListener('pointercancel',release,true)
      }
    }
    function monitor() {
      if(id!==token.current)return
      if(engine.playing()) {
        if(plan?.mode==='song')setCursor(engine.position())
        delay.current=window.setTimeout(monitor,40)
      } else {
        if(engine.lastError)message('Clip preview',engine.lastError)
        stop()
      }
    }
    const {project,pattern,area,mode}=plan
    void engine.play(project,mode,pattern,area.start,false,false,area).then(monitor).catch(e=>{
      if(id!==token.current)return
      stop()
      message('Clip preview',e instanceof Error?e.message:String(e))
    })
  }
  function preview(c:Clip) {
    if(props.recording)return
    const clips=c.takeLane?[c]:groups.get(c.take!)?.filter(t=>!t.takeLane)??[]
    choose(c)
    play(songAudition(p,c,clips,range))
  }
  function hear(source:Pattern|Clip,pointer?:number,at?:number) {
    if('notes' in source)return play(sourceAudition(p,source),pointer)
    const clips=selected.has(source.id)&&selected.size>1?p.clips.filter(c=>selected.has(c.id)):[source]
    play(songAudition(p,source,clips,range,at),pointer)
  }
  function stack() {
    if(!batch.length)return message('Create take lanes','Select two or more audio clips. They will align at the earliest selected start.')
    if(p.automation.reduce((n,a)=>n+(a.clips?.length??0),p.clips.length)>=100000)
      return message('Create take lanes','The new comp needs one more clip. The Playlist can hold 100,000.')
    const ids=batch.map(c=>c.id)
    edit(d=>{
      const rows=new Map(d.clips.map(c=>[c.id,c]))
      arrangeTakes(d,ids.map(id=>rows.get(id)!))
    })
    select(new Set([batch[0]!.id]))
    open(true)
  }
  function promote(c:Clip,area?:TimeRange) {
    const plan=compPlan(p,c,area,fade)
    if(typeof plan==='string')return message('Promote take',plan)
    stop()
    edit(plan.apply)
    choose(c)
  }
  function fit() {
    let left=Infinity,top=Infinity,right=0,bottom=0
    for(const c of group) {
      left=Math.min(left,c.start)
      right=Math.max(right,end(c))
      top=Math.min(top,c.track)
      bottom=Math.max(bottom,c.track+1)
    }
    if(left<right)props.showArea(left,top,right,bottom)
  }
  function shortcut(e:KeyboardEvent,key:string) {
    if(!comping||!take||e.ctrlKey||e.metaKey)return false
    if(key==='arrowup'||key==='arrowdown') {
      const i=(takes.indexOf(take)+(key==='arrowup'?-1:1)+takes.length)%takes.length
      const next=takes[i]!
      if((e.altKey||playing)&&!props.recording)preview(next)
      else choose(next)
    } else if(key==='enter'&&!e.repeat)promote(take,range)
    else if(key==='a'&&!e.repeat&&!e.altKey) {
      const c=e.shiftKey?comp[0]:take
      if(c)preview(c)
    } else return false
    return true
  }
  function release(id:string) {
    stop()
    edit(d=>detachTakes(d,id))
    open(false)
  }
  function menuItems(c:Clip):MenuItem[] {
    const overlap=overlapAudition(p,c,audio,stepsPerBeat(p))
    const previewItems:MenuItem[]=[
      {text:playing===c.id?'Stop preview':selected.has(c.id)&&selected.size>1?'Preview selected clips':'Preview clip',
        hint:'Y',disabled:props.recording,run:()=>hear(c)},
      ...(overlap?[{text:'Preview overlap',disabled:props.recording,run:()=>play(overlap)}]:[]),
    ]
    if(!c.take)return batch.length&&selected.has(c.id)?[...previewItems,{text:'Align selection as take lanes',run:stack}]:previewItems
    return [
      ...previewItems,
      {text:'Edit take lanes',hint:'W',run:()=>{choose(c);open(true)}},
      ...c.takeLane?[
        {text:'Promote whole take',run:()=>promote(c)},
        {text:'Promote time selection',disabled:!range,run:()=>promote(c,range)},
      ]:[],
      {text:'Release take group',run:()=>release(c.take!)},null,
    ]
  }
  function overlap() {
    const plan=overlapPlan(p.clips,audio,selected)
    if(!plan.count)return message('Crossfade audio','Overlap the edges of two audio clips on the same track. Select one or both clips, or deselect to process all tracks.')
    edit(plan.apply)
    toggle(true)
  }
  function fadeMenu(e:MouseEvent) {
    const removable=removeFades(p.clips,selected)
    menu(e,[
      {text:'Show fade and gain handles',hint:'⇧F',checked:show,run:()=>toggle(!show)},
      {text:'Snap fade handles to grid',checked:snapFade,run:()=>flipSnap(!snapFade)},
      {text:'Show fade previews',checked:showFade,run:()=>flipFade(!showFade)},
      {text:'Scale waveform with gain',checked:showGain,run:()=>flipGain(!showGain)},null,
      {text:'Automatic crossfades',checked:!!p.autoCrossfade,run:()=>edit(d=>{d.autoCrossfade=!d.autoCrossfade})},
      {text:selected.size?'Crossfade selected overlaps':'Crossfade all overlaps',run:overlap},
      {text:'Clear automatic fades',disabled:!removable.size,run:()=>edit(d=>applyFades(d,removable))},null,
      {text:'Take comping',hint:'W',checked:comping,run:()=>open(!comping)},
      {text:'Align selection as take lanes',disabled:!batch.length,run:stack},
    ])
  }
  const fades=<button type="button" title="Audio fades and take lanes" aria-label="Audio fades and take lanes"
    aria-pressed={!!p.autoCrossfade} onClick={fadeMenu} onContextMenu={fadeMenu}><Blend size={15}/></button>
  const previewButton=(clip:Clip|undefined,name:string)=><Tool title={'Preview '+name} disabled={!clip||props.recording}
    active={!!clip&&playing===clip.id} onClick={()=>preview(clip!)}>
    {clip&&playing===clip.id?<Square size={11} fill="currentColor"/>:<Play size={11} fill="currentColor"/>}{name}
  </Tool>
  const strip=comping&&<div className="daw-comp" role="group" aria-label="Take comping">
    <Layers size={13}/>
    {batch.length>0?<Tool title="Align selection as take lanes" onClick={stack}>Stack {batch.length} takes</Tool>:
      !group.length?<span>Select audio clips with Ctrl-drag to stack takes, or record multiple passes in a loop.</span>:<>
        <select aria-label="Take group" value={current} onChange={e=>choose(groups.get(e.target.value)![0]!)}>
          {[...groups.entries()].map(([id,clips])=><option key={id} value={id}>
            Track {clips[0]!.track+1} · {names.get(clips[0]!.pattern)}
          </option>)}
        </select>
        <Tool title="Zoom to take group" onClick={fit}><ScanSearch size={12}/></Tool>
        <select aria-label="Current take" title="Up / Down changes take · A previews a take · Shift+A previews the comp · Enter promotes" disabled={!take} value={take?.id??''} onChange={e=>choose(takes.find(t=>t.id===e.target.value)!)}>
          {takes.map(t=><option key={t.id} value={t.id}>Take {t.takeLane} · {names.get(t.pattern)}</option>)}
        </select>
        {previewButton(take,'take')}{previewButton(comp[0],'comp')}
        <Tool title={range?'Promote time selection':'Promote whole take'} disabled={!take} onClick={()=>promote(take!,range)}>
          <ArrowUp size={12}/>{range?'Range':'Promote'}
        </Tool>
        <label>Fade
          <select aria-label="Comp crossfade" value={fade} onChange={e=>setFade(+e.target.value)}>
            {[0,3,6,12,20,40,80,125,250].map(ms=><option key={ms} value={ms}>{ms?ms+' ms':'Off'}</option>)}
          </select>
        </label>
        <Tool title="Release take group" onClick={()=>release(current!)}><Unlink size={12}/></Tool>
        <span>Drag across a take to promote a phrase · Right-click to hear it</span>
      </>}
    <Tool title="Close take comping" onClick={()=>open(false)}><X size={13}/></Tool>
  </div>
  return {show,partners,showGain,showFade,snapFade,toggle,hear,playing,cursor,play,stop,shortcut,menuItems,prints,choose,promote,preview,stack,overlap,strip,fades,batch}
}

export function TakeUsage({clip,group,period}:{clip:Clip;group?:Clip[];period:number}) {
  if(!group||!clip.takeLane)return null
  const parts=[]
  for(const c of group) {
    if(c.start>=end(clip))break
    const phase=(c.offset??0)-(clip.offset??0)+clip.start-c.start
    if(Math.abs(phase-period*Math.round(phase/period))>1e-6)continue
    const left=Math.max(c.start,clip.start),right=Math.min(end(c),end(clip))
    if(left>=right)continue
    parts.push(<span key={c.id} className="daw-take-use" style={{left:(left-clip.start)*100/clip.length+'%',width:(right-left)*100/clip.length+'%'}}/>)
    if(parts.length>=512)break
  }
  return <>{parts}</>
}
