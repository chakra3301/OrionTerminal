import { memo, useMemo, useState, type CSSProperties } from 'react'
import { Eye, EyeOff, Palette, X } from 'lucide-react'
import type { Channel, Note } from './model'

type Filter={hidden:Set<string>;solo?:string}
const reset=():Filter=>({hidden:new Set<string>()})
export function filterGhost(filter:Filter,id:string,isolate:boolean):Filter {
  if(isolate)return {...filter,solo:filter.solo===id?undefined:id}
  const hidden=new Set(filter.hidden)
  if(hidden.has(id))hidden.delete(id)
  else hidden.add(id)
  return {hidden}
}
export function ghostVisible(filter:Filter,id:string) {
  return filter.solo?filter.solo===id:!filter.hidden.has(id)
}

export function useGhostChannels(active:boolean,channel:string,notes:Note[]) {
  const [expanded,expand]=useState(false)
  const [tinted,tint]=useState(false)
  const [filter,change]=useState(reset)
  const showing=useMemo(()=>{
    if(!active)return []
    if(!filter.hidden.size&&!filter.solo)return notes
    return notes.filter(n=>n.channel===channel||ghostVisible(filter,n.channel))
  },[active,channel,filter,notes])
  return {showing,expanded,expand,tinted,tint,filter,change}
}

type Props=ReturnType<typeof useGhostChannels>&{
  channels:Channel[];used:Set<string>;current:string;choose:(id:string)=>void
  pin?:(id:string)=>void;enabled:boolean;enable:(enabled:boolean)=>void
}

export const GhostChannels=memo(function GhostChannels({channels,used,current,choose,pin,
  filter,change,tinted,tint,expand,enabled,enable}:Props) {
  const rows=useMemo(()=>channels.filter(c=>used.has(c.id)&&current!==c.id),[channels,used,current])
  const icon=enabled? <Eye size={13}/>:<EyeOff size={13}/>
  function toggle(id:string,solo:boolean) {
    enable(true)
    change(s=>filterGhost(s,id,solo))
  }
  return <div className="daw-ghost-strip">
    <button aria-label="Show all ghost channels" title="Restore all ghost channels" aria-pressed={enabled&&!filter.hidden.size&&!filter.solo}
      onClick={()=>{enable(true);change(reset())}}>{icon} All</button>
    <button aria-label="Color ghost notes by channel" title="Use channel colors for ghost notes" aria-pressed={tinted}
      onClick={()=>tint(!tinted)}><Palette size={13}/></button>
    <div onWheel={e=>{
      if(Math.abs(e.deltaX)<Math.abs(e.deltaY))e.currentTarget.scrollLeft+=e.deltaY
    }}>
      {rows.length?rows.map(c=><span key={c.id} style={{'--voice':c.color} as CSSProperties}>
        <button aria-label={'Show ghosts for '+c.name} title={'Show '+c.name+' · Right-click or Alt-click to isolate'}
          aria-pressed={enabled&&ghostVisible(filter,c.id)} className={filter.solo===c.id?'solo':''}
          onContextMenu={e=>{e.preventDefault();toggle(c.id,true)}} onClick={e=>toggle(c.id,e.altKey)}><i/></button>
        <button title={'Switch to '+c.name+(pin?' · Shift-click to open a new Piano roll':'')}
          onClick={e=>e.shiftKey&&pin?pin(c.id):choose(c.id)}>{c.name}</button>
      </span>):<small>No other channels in this pattern</small>}
    </div>
    <button aria-label="Hide ghost channel list" onClick={()=>expand(false)}><X size={13}/></button>
  </div>
})
