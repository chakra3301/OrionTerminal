import type { MouseEvent, ReactNode } from 'react'
import { chTarget, matches } from './automation'
import type { Channel } from './model'
import { mixerLevel, type MixerControls } from './MixerLevel'
import { oscKey, oscPosition, oscUnit, oscValue, readOscDial } from './oscControls'

export interface OscProps {channel:Channel;controls:MixerControls}
type Props=OscProps&{
  n:number
  children:(value:number,update:(v:number,group?:string)=>void,menu:(e:MouseEvent)=>void)=>ReactNode
}

// A single binding for direct edits, linked controllers, step recording
// and the Playlist display. Values presented to controls use native units.
export function OscParameter({channel:c,controls,n,children}:Props){
  const key=oscKey(n)
  const t={insert:c.insert,target:chTarget(c.id,key)}
  const lane=controls.project?.automation.find(a=>matches(a,t))
  const set=(v:number,g?:string)=>controls.change(t,oscUnit(n,v),g)
  const menu=(e:MouseEvent)=>controls.menu(e,t)
  const base=oscPosition(c,key)
  return mixerLevel(base,lane,controls,x=>children(x===base?readOscDial(c,n):oscValue(n,x),set,menu),t)
}
