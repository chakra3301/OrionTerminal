import { MAX_EFFECT_SLOTS, isEffectSlot } from './slotCount'
import type { LinkRequest } from './ControllerLink'
import { useMemo, type MouseEvent } from 'react'
import {
  ArrowDown, ArrowUp, Cable, CircleOff, Headphones, MoveRight, Play, Plus, Settings2, Trash2, Volume2,
} from 'lucide-react'
import { balanceText, dbText, Knob, percent, Tool, usePopup, type MenuItem } from './controls'
import { setEffect } from './Mixer'
import { createDrumKit } from './drumKit'
import { makeInsert, uid, type Channel, type EffectType, type Project, type Voice } from './model'
import { addChannel, effects, kits, synths, type Edit } from './project'
import {
  adjustSend, auditionNote, blockedBuses, busId, channelId, emptySlot, fxId, moveSlot,
  type Cable as Wire, type PatchNode, type RouteSource,
} from './routingGraph'

export type PatchBayProps={
  project:Project
  projectId:string
  channelId?:string
  layerFocus?:{id:string}
  parameterFocus?:{id:string}
  link?:(request:LinkRequest)=>void
  selectChannel?:(id:string)=>void
  edit:Edit
  openChannel:(id:string)=>void
  openMixer:(index:number,slot?:number)=>void
  preview:(channel:Channel,pitch?:number,velocity?:number,length?:number,signal?:AbortSignal,color?:number)=>void
  audio:{level:(index:number)=>number;monitoring?:()=>boolean;controller?:(index:number,slot:number,output:import('./model').ControllerOutput,channel?:string)=>number|undefined}
  playing:boolean
}
type Commands={
  select:(id:string)=>void; reveal:(id:string)=>void
  layer:(id:string)=>void
  route:(source:RouteSource,target:number)=>void; pin:(index:number)=>void
}
export const trackLabel=(p:Project,i:number)=>i ? i+' · '+p.inserts[i]!.name : 'Master'

export function usePatchTools(props:PatchBayProps,commands:Commands) {
  const {project:p,edit,openChannel,openMixer,preview}=props
  const {menu,rename}=usePopup()
  const {select,reveal,route,pin}=commands
  function addInsert() {
    const i=p.inserts.length
    if(i>=501)return
    edit(d=>{if(d.inserts.length<501)d.inserts.push(makeInsert(d.inserts.length))})
    pin(i)
    reveal(busId(i))
  }
  function addSource(e:MouseEvent) {
    const choices:[Voice,string][]=[...synths,['sample','Drum pads'],...kits]
    menu(e,choices.map(([voice,name])=>({text:name,disabled:p.channels.length>=512,run:()=>{
      // Generate the channel id before entering React's replayable state updater.
      const id=uid()
      edit(d=>{
        if(d.channels.length>=512)return
        const c=addChannel(d,voice,name)
        c.id=id
        if(voice==='sample')Object.assign(c,{drum:createDrumKit(),attack:0,release:.045})
      })
      reveal(channelId(id))
    }})))
  }
  function audition(c:Channel) {
    const note=auditionNote(c)
    preview(c,note.pitch,note.velocity)
  }
  function effectOptions(bus:number,slot:number):MenuItem[] {
    const current=p.inserts[bus]!.effects[slot]
    return Object.entries(effects).filter(([type])=>type!=='native').map(([type,name])=>({
      text:name,checked:current?.type===type,disabled:slot<0,run:()=>{
        edit(d=>setEffect(d,bus,slot,type as EffectType))
        reveal(fxId(bus,slot))
      },
    }))
  }
  function addFx(e:MouseEvent,bus:number) {
    menu(e,effectOptions(bus,emptySlot(p.inserts[bus]!)))
  }
  function removeFx(node:PatchNode) {
    if(node.kind!=='fx')return
    edit(d=>{d.inserts[node.bus]!.effects[node.slot!]=null})
    select(busId(node.bus))
  }
  function moveFx(node:PatchNode,to:number,slot:number) {
    if(node.kind!=='fx' || !isEffectSlot(slot))return
    edit(d=>moveSlot(d,node.bus,node.slot!,to,slot))
    pin(to)
    reveal(fxId(to,slot))
  }
  function open(node:PatchNode) {
    if(node.source)openChannel(node.source)
    else openMixer(node.bus,node.slot)
  }
  function toggle(n:PatchNode) {
    edit(d=>{
      if(n.kind==='fx') {
        const fx=d.inserts[n.bus]!.effects[n.slot!]
        if (fx)fx.enabled=!fx.enabled
      } else {
        const source=n.source?d.channels.find(c=>c.id===n.source):d.inserts[n.bus]
        if (source)source.muted=!source.muted
      }
    })
  }
  function solo(n:PatchNode) {
    if(!n.source&&!n.bus)return
    edit(d=>{
      if(n.source)d.channels.forEach(c=>{c.solo=c.id===n.source&&!c.solo;if(c.solo)c.muted=false})
      else d.inserts.forEach((t,i)=>{t.solo=i===n.bus&&!t.solo;if(t.solo)t.muted=false})
    })
  }
  function renameNode(n:PatchNode) {
    const c=n.source?p.channels.find(c=>c.id===n.source):null
    rename({
      title:c?'Channel name and color':'Mixer track name',value:n.label,color:c?.color,
      save:(name,color)=>edit(d=>{
        if(n.source) {
          const source=d.channels.find(s=>s.id===n.source)
          if(source)Object.assign(source,{name,color})
        } else d.inserts[n.bus]!.name=name
      }),
    })
  }
  function moduleMenu(e:MouseEvent,n:PatchNode) {
    e.stopPropagation()
    select(n.id)
    const t=p.inserts[n.bus]!
    const ch=n.source?p.channels.find(c=>c.id===n.source):null
    const fx=n.kind==='fx'
    const rows:MenuItem[]=[
      {text:fx?'Edit effect…':ch?'Channel settings…':'Open in Mixer',run:()=>open(n)},
      {text:fx?'Bypass':'Mute',checked:!n.active,run:()=>toggle(n)},
    ]
    if(fx) {
      rows.push({text:'Move up',disabled:n.slot===0,run:()=>moveFx(n,n.bus,n.slot!-1)},
        {text:'Move down',disabled:n.slot===MAX_EFFECT_SLOTS-1,run:()=>moveFx(n,n.bus,n.slot!+1)},
        {text:'Remove effect',run:()=>removeFx(n)},null,...effectOptions(n.bus,n.slot!))
    } else if(n.kind!=='output') {
      rows.push({text:'Solo',disabled:!ch&&!n.bus,checked:ch?.solo??t.solo,run:()=>solo(n)},
        {text:ch?'Rename and color…':'Rename…',run:()=>renameNode(n)})
      if(ch)rows.push({text:'Audition',run:()=>audition(ch)},{text:'MIDI layers…',run:()=>commands.layer(ch.id)})
      if(ch || n.bus)rows.push({text:'Route directly to Master',disabled:ch?ch.insert===0:!t.noOutput&&!t.route,
        run:()=>route(ch?{channel:ch.id}:{insert:n.bus,send:false},0)})
      if(!ch) {
        if(t.sends?.length)rows.push({text:'Remove all sends',run:()=>edit(d=>{d.inserts[n.bus]!.sends=[]})})
        const slot=emptySlot(t)
        if(slot>=0)rows.push(null,...effectOptions(n.bus,slot))
      }
    }
    menu(e,rows)
  }
  function resetWire(wire:Wire) {
    const from=wire.source
    if(!from)return
    if('insert' in from && from.send) {
      edit(d=>adjustSend(d,from.insert,wire.target))
      select(wire.from)
    } else if(wire.target!==0)route(from,0)
  }
  function wireMenu(e:MouseEvent,w:Wire) {
    e.stopPropagation()
    select(w.id)
    const from=w.source
    const rows:MenuItem[]=[{text:'Show source',run:()=>reveal(w.from)},{text:'Show destination',run:()=>reveal(w.to)}]
    if(from && 'insert' in from && from.send) {
      rows.push(null,{text:'Make main output',run:()=>route({...from,send:false},w.target)},
        {text:'Reset send to 50%',run:()=>edit(d=>adjustSend(d,from.insert,w.target,.5))},
        {text:'Remove send',run:()=>resetWire(w)})
    } else if(from)rows.push({text:'Route directly to Master',disabled:w.target===0,run:()=>resetWire(w)})
    menu(e,rows)
  }
  return {open,toggle,solo,audition,moduleMenu,addFx,addInsert,addSource,moveFx,removeFx,wireMenu,resetWire,route,reveal,select}
}

export type PatchTools=ReturnType<typeof usePatchTools>
type InspectorProps={node:PatchNode;wire?:Wire;tools:PatchTools;props:PatchBayProps}
export function Inspector({node:n,wire,tools,props}:InspectorProps) {
  const {project:p,edit}=props
  const t=p.inserts[n.bus]!
  const channel=n.source?p.channels.find(c=>c.id===n.source):undefined
  const target=channel??t
  const fx=n.kind==='fx' && t.effects[n.slot!]
  const routeSource:RouteSource=channel?{channel:channel.id}:{insert:n.bus,send:false}
  const candidates=useMemo(()=>{
    const blocked=channel?new Set<number>():blockedBuses(p.inserts,n.bus)
    const sends=new Set(t.sends?.map(s=>s.insert))
    return p.inserts.map((_,i)=>({
      text:trackLabel(p,i),main:blocked.has(i),send:blocked.has(i)||sends.has(i)||!t.noOutput&&(t.route??0)===i,
    }))
  },[p,channel,n.bus,t])
  const set=(key:'volume'|'pan',value:number,group?:string)=>edit(d=>{
    const obj=n.source?d.channels.find(c=>c.id===n.source):d.inserts[n.bus]
    if(obj)obj[key]=value
  },group)
  const title=<button className="route-center" title="Center selected module" onClick={()=>tools.reveal(n.id)}>
    {wire?.output==='send'?'Post-fader send':channel?'Channel':fx?'Slot '+(n.slot!+1):n.kind==='output'?'Output':n.bus?'Insert '+n.bus:'Master'}
    <b>{n.label}</b>
  </button>
  const opener=<Tool title={fx?'Edit effect':channel?'Channel settings':'Open in Mixer'} onClick={()=>tools.open(n)}><Settings2 size={16}/></Tool>

  if(wire?.output==='send') {
    const amount=(v:number,group?:string)=>edit(d=>adjustSend(d,n.bus,wire.target,v*1.25),group)
    return <div className="route-inspector">
      {title}<MoveRight size={15}/>
      <button className="route-label" onClick={()=>tools.reveal(wire.to)}>{trackLabel(p,wire.target)}</button>
      <Knob size={26} title="Send level" value={wire.level/1.25} set={amount} reset={.4} display={v=>percent(v*1.25)}/>
      <span>{percent(wire.level)}</span>
      <button onClick={()=>tools.route({insert:n.bus,send:false},wire.target)}>Make main</button>
      <button onClick={()=>tools.resetWire(wire)}><Trash2 size={13}/> Remove send</button>
    </div>
  }
  if(fx) {
    const setFx=(key:'mix'|'amount',value:number,group?:string)=>edit(d=>{
      const effect=d.inserts[n.bus]!.effects[n.slot!]
      if(effect)effect[key]=value
    },group)
    return <div className="route-inspector">
      {title}{opener}
      <Tool title="Bypass effect" active={!fx.enabled} onClick={()=>tools.toggle(n)}><CircleOff size={15}/></Tool>
      <label>Mix <Knob size={24} title="Effect mix" value={fx.mix} set={(v,g)=>setFx('mix',v,g)} reset={1}/></label>
      <Tool title="Move effect up" disabled={!n.slot} onClick={()=>tools.moveFx(n,n.bus,n.slot!-1)}><ArrowUp size={14}/></Tool>
      <Tool title="Move effect down" disabled={n.slot===MAX_EFFECT_SLOTS-1} onClick={()=>tools.moveFx(n,n.bus,n.slot!+1)}><ArrowDown size={14}/></Tool>
      <label>Insert<select aria-label="Move effect to insert" value={n.bus} onChange={e=>{
        const to=+e.target.value
        tools.moveFx(n,to,emptySlot(p.inserts[to]!))
      }}>
        {p.inserts.map((track,i)=><option key={i} value={i} disabled={i!==n.bus&&emptySlot(track)<0}>{trackLabel(p,i)}</option>)}
      </select></label>
      <Tool title="Remove effect" onClick={()=>tools.removeFx(n)}><Trash2 size={14}/></Tool>
    </div>
  }
  return <div className="route-inspector">
    {title}{opener}
    {channel && <Tool title="Audition channel" onClick={()=>tools.audition(channel)}><Play size={13} fill="currentColor"/></Tool>}
    <Tool title="Mute" active={target.muted} onClick={()=>tools.toggle(n)}><Volume2 size={15}/></Tool>
    {(channel || n.bus>0) && <Tool title="Solo" active={target.solo} onClick={()=>tools.solo(n)}><Headphones size={15}/></Tool>}
    <label>Level <Knob size={24} title="Level" value={target.volume} set={(v,g)=>set('volume',v,g)}
      max={channel?1:1.25} reset={channel ? .78 : n.bus ? 1 : .8} display={dbText}/></label>
    <label>Pan <Knob size={24} title="Pan" value={target.pan} set={(v,g)=>set('pan',v,g)}
      min={-1} max={1} display={balanceText}/></label>
    {channel || n.bus>0 ? <label>Main
      <select aria-label="Main output" value={channel?.insert??(t.noOutput?-1:t.route??0)} onChange={e=>{
        if(!channel&&e.target.value==='-1')edit(d=>{const row=d.inserts[n.bus]!;delete row.route;row.noOutput=true})
        else tools.route(routeSource,+e.target.value)
      }}>
        {!channel&&<option value={-1}>No main output</option>}
        {candidates.map(({text,main},i)=><option key={i} value={i} disabled={!!main}>{text}</option>)}
      </select>
    </label>:<span>Audio output</span>}
    {!channel && n.bus>0 && <label><Cable size={14}/>
      <select value="" aria-label="Add send" onChange={e=>tools.route({insert:n.bus,send:true},+e.target.value)}>
        <option value="" disabled>Add send</option>
        {candidates.map(({text,send},i)=><option key={i} value={i} disabled={!!send}>{text}</option>)}
      </select>
    </label>}
    {!channel && <button disabled={emptySlot(t)<0} onClick={e=>tools.addFx(e,n.bus)}><Plus size={12}/> FX</button>}
  </div>
}
