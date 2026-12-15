import { createContext, useContext, useMemo, type MouseEvent } from 'react'
import { Magnet } from 'lucide-react'
import type { Popup } from './controls'
import { rhythmsFor } from './editorsCompose'
import type { Project } from './model'
import type { LocalSnap, snapGrid } from './editorsSnap'

export const SnapContext=createContext<ReturnType<typeof snapGrid>|undefined>(undefined)
export const useSnapGrid=()=>useContext(SnapContext)
type Props={
  menu:Popup['menu'];project:Project;main:number;setMain:(size:number)=>void
  local:LocalSnap;choose:(s:LocalSnap)=>void
  length?:React.RefObject<number>
}
const modes=['Main','Line','Cell','Events','Markers'] as const
const help={
  Main:'Use the main toolbar snap',
  Line:'Snap to the nearest visible grid line',
  Cell:'Snap to the start of a grid cell',
  Events:'Snap to clip and ghost note edges',
  Markers:'Snap near time markers',
}
export function SnapControl({menu,project,main,setMain,local,choose,length}:Props) {
  const snaps=useMemo(()=>[[0,'None'],...rhythmsFor(project,typeof local==='number'?local:main)] as const,
    [project.signature,local,main])
  const name=(s:number)=>snaps.find(([n])=>n===s)?.[1]??String(Number(s.toFixed(3)))+' steps'
  function options(e:MouseEvent) {
    menu(e,[
      ...modes.map(mode=>({text:help[mode],hint:mode==='Main'?name(main):mode,checked:local===mode,run:()=>choose(mode)})),
      {text:'Set main snap',hint:name(main),children:snaps.map(([value,text])=>({
        text,checked:main===value,run:()=>{setMain(value);choose('Main')},
      }))},
      ...(length?[{text:'Note length',hint:name(length.current),children:rhythmsFor(project,length.current).map(([value,name])=>({
        text:name,checked:value===length.current,run:()=>{length.current=value},
      }))}]:[]),
    ])
  }
  const label=typeof local==='number'?name(local):local==='Main'?'Main · '+name(main):help[local]
  return <label title={'Snap to grid · '+label+' · Right-click for options'+(length?' and note length':'')+' · Alt bypasses'} className="daw-ed-snap"
    data-local={local!=='Main'} onContextMenu={options}>
    <Magnet size={14}/>
    <select aria-label="Snap to grid" value={local} onChange={e=>{
      const value=e.target.value
      choose(Number.isFinite(+value)?+value:value as LocalSnap)
      e.currentTarget.blur()
    }}>
      {modes.map(mode=><option value={mode} key={mode} title={help[mode]}>{mode==='Main'?'Main · '+name(main):mode}</option>)}
      <optgroup label="Local snap">
        {snaps.map(([value,text])=><option key={value} value={value}>{text}</option>)}
      </optgroup>
    </select>
  </label>
}
