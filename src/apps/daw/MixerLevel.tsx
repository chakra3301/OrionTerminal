import { useMemo, useSyncExternalStore, type MouseEvent, type ReactNode } from 'react'
import type { LinkRequest } from './ControllerLink'
import type { DawAudio } from './audio'
import { transfer } from './controllerBus'
import { valueAt } from './audioPlan'
import { chTarget, projectedPoints, fxTarget, level, matches, normalized, type Target } from './automation'
import { balanceText, dbText, Knob, type MenuItem } from './controls'
import { settings } from './fx'
import { type Playhead, useStep } from './session'
import type { Project, InternalLink, Automation, Channel, ChannelParameter, Effect } from './model'

export type MixerControls={
  change:(target:Target,value:number,group?:string)=>void
  changeMany?:(values:{target:Target;value:number}[],group?:string)=>void
  menu:(e:MouseEvent,target:Target,extra?:MenuItem[],apply?:(value:number)=>void)=>void
  cursor?:Playhead
  timeline?:{cursor:Playhead;mode:import('./model').Mode;pattern:string;playing:boolean;source:Project;range?:import('./audioPlan').TimeRange}
  recording?:boolean
  project?:Project
  internal?:(request:LinkRequest)=>void
  modulate?:{cursor:Playhead;audio:DawAudio}
}

const idleSubscription=()=>()=>{}
const idlePosition=()=>0
function Follow({lane,cursor,project,base,draw}:{lane?:Automation;cursor?:Playhead;project?:Project;base:number;draw:(v:number)=>ReactNode}) {
  const step=useSyncExternalStore(cursor?.subscribe??idleSubscription,cursor?.get??idlePosition)
  const points=useMemo(()=>{
    if(!lane||!cursor)return
    if(!project||!lane.clips)return lane.points
    try{return projectedPoints(project,lane)}catch{return []} // transport reports overload
  },[project,lane,cursor])
  return draw(lane&&points?.length?level(lane.target,valueAt(points,step)):base)
}

function Linked({base,link,modulate,draw}:{base:number;link:InternalLink;modulate:NonNullable<MixerControls['modulate']>;draw:(v:number)=>ReactNode}) {
  useStep(modulate.cursor)
  const convert=useMemo(()=>transfer(link),[link])
  const signal=modulate.audio.controller(link.source,link.slot,link.output,link.channel)
  return draw(signal===undefined?base:level(link.target,convert(signal)))
}

export function mixerLevel(value:number,lane:Automation|undefined,controls:MixerControls,draw:(v:number)=>ReactNode,t?:Target) {
  const link=t&&controls.modulate&&controls.project?.controllers?.find(x=>matches(x,t))
  if(link&&controls.modulate)return <Linked base={value} link={link} modulate={controls.modulate} draw={draw}/>
  // Mount before the first punch so adding a lane preserves pointer capture.
  return controls.recording||controls.cursor&&lane?
    <Follow base={value} lane={lane} project={controls.project} cursor={lane?controls.cursor:undefined} draw={draw}/>:draw(value)
}

type Slider=(value:number,group?:string)=>void
export function AutomateEffect({controls,lanes,insert,slot,fx,parameter,children}:{
  controls:MixerControls;lanes?:Automation[];insert:number;slot:number;fx:Effect;parameter:string
  children:(value:number,set:Slider,menu:(e:MouseEvent)=>void)=>ReactNode
}) {
  const target={insert,target:fxTarget(slot,fx.type,parameter)}
  const lane=lanes?.find(a=>matches(a,target))
  const value=parameter==='enabled'?Number(fx.enabled):parameter==='mix'?fx.mix:settings(fx)(parameter)
  return mixerLevel(value,lane,controls,v=>children(v,
    (n,g)=>controls.change(target,n,g),e=>controls.menu(e,target)),target)
}

export function ChannelKnob({channel:c,parameter:key,title,controls,lanes,size=14}:{
  channel:Channel;parameter:ChannelParameter;title:string;controls:MixerControls;lanes:Automation[];size?:number
}) {
  const target={insert:c.insert,target:chTarget(c.id,key)}
  const lane=lanes.find(a=>matches(a,target))
  const menu=(e:MouseEvent)=>controls.menu(e,target)
  const set:Slider=(v,g)=>controls.change(target,v,g)
  return mixerLevel(c[key]??(key==='multiplier'?1:key==='modX'||key==='modY'?.5:0),lane,controls,value=>key==='cutoff'?
    <Knob title={title} value={normalized(target.target,value)} size={size} reset={1}
      display={v=>Math.round(20*1000**v)+' Hz'} set={(v,g)=>set(level(target.target,v),g)} menu={menu}/>:
    key==='modX'||key==='modY'?<Knob title={title} value={value} size={size} step={.001} reset={.5} set={set} menu={menu}/>:
    key==='bend'?<Knob title={title} value={value} size={size} min={-Math.max(c.bendRange??2,Math.abs(value))}
      max={Math.max(c.bendRange??2,Math.abs(value))} step={.01} display={v=>Math.round(100*v)+' ct'} set={set} menu={menu}/>:
    key==='multiplier'?<Knob title={title} value={value} size={size} max={2} reset={1}
      display={dbText} set={set} menu={menu}/>:
    <Knob title={title} value={value} size={size} reset={key==='volume'?.78:0} min={key==='pan'?-1:0}
      max={key==='volume'?1.25:1} menu={menu} set={set} display={key==='pan'?balanceText:dbText}/>,target)
}
