import { MAX_EFFECT_SLOTS, isEffectSlot } from './slotCount'
import { firstGap } from './mixerSlots'
import { pendingSlots, slotCountMenu, useSlotCount, visibleSlots } from './mixerSlotCount'
import { nextArmed } from './captureRoutes'
import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type MouseEvent, type RefObject } from 'react'
import { ArrowDown, ArrowUp, ArrowLeftRight, AudioWaveform, Cable, ChevronDown, ChevronRight, ChevronsUpDown, Clock3, Headphones, LockKeyhole, Mic, PanelRight, Plus, SlidersVertical, Volume2 } from 'lucide-react'
import { dbText, drag, Knob, Light, Tool, usePopup, balanceText, type MenuItem } from './controls'
import { sendTarget } from './audioRouting'
import { clamp, makeInsert, uid, type Effect, type EffectType, type Insert, type Project } from './model'
import { effects, type Edit } from './project'
import { canExportMixerPreset } from './formats'
import { addSidechain, canRoute, sidechainSources } from './audioRouting'
import type { Library } from './library'
import { FxPanel } from './FxPanel'
import { effectChoices, type WrapperTools } from './wrapperTools'
import { Frame, type Windows } from './Windows'
import type { DawAudio } from './audio'
import { AutomateEffect, mixerLevel, type MixerControls } from './MixerLevel'
import { slotName, slotTint, useMixerSlots } from './mixerSlotTools'
import { Meter, MixerWires, useMeters, useStripWindow } from './MixerMeter'
import { MixerEq } from './MixerEq'
import { TrackIcon } from './editorsTrackIcon'
import { useMixerTracks } from './mixerTracks'
import type { MixerRequest } from './mixerState'
import type { RackCommands } from './rackCommands'
import { assignChannels, faderPosition, layouts, saturations } from './mixerTools'
import { ink } from './editorsPalette'
import { nativeFxEnabled } from './unitNative'

export function setEffect(p:Project, index:number, slot:number, type:EffectType) {
  if(type==='native'||!isEffectSlot(slot))return
  while(p.inserts[index]!.effects.length<=slot)p.inserts[index]!.effects.push(null)
  const subtle=['delay','reverb','chorus','convolver'].includes(type)
  p.inserts[index]!.effects[slot]={type,enabled:true,amount:type==='eq'?.5:.45,mix:subtle?.32:1}
}

type Props = {
  wrapper?:WrapperTools
  remote?:RefObject<import('./midiSurfaceHost').SurfaceMixer|undefined>
  library?:Library;enabled?:boolean;rackCommands?:RefObject<RackCommands|null>
  onEditor?:(insert:number,slot?:number)=>void
  trackState?:(request:MixerRequest)=>void;editAudio?:(channel:Project['channels'][number])=>void
  typing?:boolean;recording?:boolean;render?:(ids:number[])=>void
  openPreset:(slot:number)=>void;savePreset:(fx:Effect)=>void;openNativeFx?:(slot:number,insert?:number)=>void
  win:Windows; project:Project; edit:Edit; index:number; select:(track:number)=>void
  audio:DawAudio; visible:boolean; controls:MixerControls; current:string; editing:number|null
  armed?:number[];armMany?:(buses:number[])=>void
  setEditing:(slot:number|null)=>void;recordBus?:number;arm:(i?:number)=>void;record:()=>void
}
const label=(i:number)=>i ? 'Insert '+i : 'Master'

export const Mixer = memo(function Mixer({wrapper,remote,library,enabled=true,rackCommands,recordBus,armed,armMany,arm,record,openNativeFx,openPreset,savePreset,win,project:p,edit,index,select,audio,visible,controls,current,editing,setEditing,
  typing=false,recording=false,render,trackState,editAudio,onEditor}:Props) {
  const {menu,rename,message}=usePopup()
  const [ratio,split]=useState(1)
  const body=useRef<HTMLDivElement>(null)
  const active=p.inserts[index]!
  const soloed=p.inserts.some((t,i)=>i&&t.solo)
  const activeChannel=p.channels.find(c=>c.id===current)
  const shown=win.order.includes('mixer')
  useEffect(()=>{if(!shown)setEditing(null)},[shown,setEditing])
  const colors=new Map<number,string>()
  for(const c of p.channels)if(!colors.has(c.insert))colors.set(c.insert,c.color)
  const color=(i:number)=>p.inserts[i]!.color??colors.get(i)
  const lanes=new Map((controls.project??p).automation.map(a=>[a.insert+':'+a.target,a]))
  function linkChannel(i:number,sequential=false){
    const ids=rackCommands?.current?.selected?.()
    const source=ids?.length?ids:[current]
    if(sequential&&i+source.length>501){
      message('Route channels','There are not enough inserts after this track. Start on an earlier insert.')
      return
    }
    edit(d=>{assignChannels(d,source,i,sequential)})
  }
  function selectChannels(i:number){
    const ids=p.channels.filter(c=>c.insert===i).map(c=>c.id)
    if(!ids.length)return
    rackCommands?.current?.select?.(ids)
    win.open('rack')
  }
  const tracks=useMixerTracks({project:p,edit,index,select,enabled:enabled&&visible&&shown&&win.front==='mixer'&&editing===null,
    saveState:trackState?()=>trackState({index,indices:[index],save:true}):undefined,
    record:()=>onEditor?addEditor(index):capture(index),wave:editAudio?()=>wave(index):undefined,
    controls,nameTrack:i=>nameTrack(i),color,linkChannel,selectChannels,typing,recording,recordBus,armed,armMany,arm,render})
  useLayoutEffect(()=>{
    if(!remote)return
    remote.current={mute:tracks.mute,solo:tracks.solo}
    return ()=>{remote.current=undefined}
  })
  const fxSlots=useMixerSlots({p,index,edit,focus:tracks.focus,editing,setEditing,recording})
  const minSlots=useSlotCount()
  const pending=useMemo(()=>pendingSlots(p,controls.timeline?.pattern,index),[p.automation,p.patterns,controls.timeline?.pattern,index,active.effects])
  const count=Math.max(visibleSlots(active.effects,minSlots),...Array.from(pending.keys(),slot=>slot+1))
  const [extra,setExtra]=useState(0)
  const shownSlots=Math.max(count,extra)
  const append=shownSlots<MAX_EFFECT_SLOTS?shownSlots:firstGap(active.effects)
  useLayoutEffect(()=>{setExtra(0)},[index,minSlots])
  useLayoutEffect(()=>{
    if(!shown||editing===null)return
    fxSlots.reveal(index,editing)
  },[index,editing,shown])
  const {order,left,right,v}=tracks
  const grouped=p.inserts.some(t=>t.group)
  const {width,panel,meter}=v
  const large=width==='Extra large'
  const signature=[p.inserts.length,index,meter,width,shown,v.history,v.scale].join(':')
  const near=useStripWindow(body,p.inserts.length,shown)
  useMeters(body,audio,visible&&shown,signature,near)
  const pin=new Map<number,CSSProperties>([[0,{left:0}]])
  let pad=6
  for(const [j,i] of left.entries()){
    if(p.inserts[i]!.separator)pad+=4
    pin.set(i,{left:'calc(var(--dw-strip-width) * '+(j+1)+' + '+pad+'px)'})
  }
  pad=0
  for(const [j,i] of [...right].reverse().entries()){
    pin.set(i,{right:'calc(var(--dw-strip-width) * '+j+' + '+pad+'px)'})
    if(p.inserts[i]!.separator)pad+=4
  }
  useLayoutEffect(()=>{
    const el=body.current?.querySelector<HTMLElement>('.dw-strips')
    const strip=el?.querySelector<HTMLElement>('.dw-strip.master')
    if(!el||!strip)return
    const fit=()=>el.classList.toggle('crowded',strip.offsetWidth*(left.length+right.length+2)+6>el.clientWidth)
    fit()
    const watch=new ResizeObserver(fit)
    watch.observe(el)
    watch.observe(strip)
    return ()=>watch.disconnect()
  },[shown,left.length,right.length,width])
  useEffect(()=>{
    const el=body.current?.querySelector<HTMLElement>('.dw-strips')
    if(!el||!index||p.inserts[index]?.dock&&!el.classList.contains('crowded'))return
    const strip=el.querySelector<HTMLElement>('[data-strip="'+index+'"]')
    if(!strip)return
    const width=strip.offsetWidth
    const crowded=el.classList.contains('crowded')
    const l=(crowded?1:left.length+1)*width+6,r=crowded?0:right.length*width
    if(strip.offsetLeft+width>el.scrollLeft+el.clientWidth-r)
      el.scrollLeft=strip.offsetLeft+width+r-el.clientWidth
    else if(strip.offsetLeft<el.scrollLeft+l)el.scrollLeft=strip.offsetLeft-l
  },[index,shown,width,left.length,right.length,panel,v.leftPanel])
  const wheel=useRef({at:0,group:'',insert:-1,moved:-Infinity})
  useEffect(()=>{
    const el=body.current?.querySelector<HTMLElement>('.dw-strips')
    if(!el)return
    const adjust=(e:WheelEvent)=>{
      const target=e.target as HTMLElement
      const strip=target.closest<HTMLElement>('[data-strip]')
      if(!strip||e.ctrlKey||e.metaKey)return
      if(e.shiftKey&&(e.deltaY||e.deltaX)&&target.closest('.dw-strip-top,.dw-meter-outer,.dw-mix-group,.dw-strip-name')){
        e.preventDefault()
        const now=performance.now()
        if(now-wheel.current.moved<110)return
        wheel.current.moved=now
        tracks.move((e.deltaY||e.deltaX)>0?1:-1,Number(strip.dataset.strip))
      }else if(target.closest('.dw-strip-top,.dw-meter-outer,.dw-mix-group,.dw-strip-name')&&el.scrollWidth>el.clientWidth&&Math.abs(e.deltaY)>Math.abs(e.deltaX)){
        e.preventDefault()
        const step=e.deltaMode===0?e.deltaY:e.deltaY*strip.offsetWidth
        el.scrollLeft+=step
      }else if(target.closest('.dw-fader')&&e.deltaY){
        e.preventDefault()
        const i=Number(strip.dataset.strip),now=performance.now()
        const w=wheel.current
        if(now-w.at>350||i!==w.insert)w.group=uid()
        w.at=now
        w.insert=i
        tracks.focus(i)
        tracks.gesture(i,'volume',clamp(p.inserts[i]!.volume-Math.sign(e.deltaY)*(e.shiftKey?.001:.01),0,1.25),w.group)
      }
    }
    el.addEventListener('wheel',adjust,{passive:false})
    return ()=>el.removeEventListener('wheel',adjust)
  })
  const patch=(i:number,values:Partial<Insert>,group?:string)=>edit(d=>Object.assign(d.inserts[i]!,values),group)
  const patchFx=(slot:number,values:Partial<Effect>,group?:string,i=index)=>edit(d=>Object.assign(d.inserts[i]!.effects[slot]!,values),group)
  const nameTrack=(i:number)=>rename({title:'Mixer track name and color',value:p.inserts[i]!.name,color:color(i)??'#809099',save:(name,color)=>patch(i,{name,color})})
  const latency=(i:number)=>rename({title:'Latency in ms · positive delays other tracks, negative delays this track',value:String(p.inserts[i]!.latency??0),save:value=>{
    if(Number.isFinite(+value))patch(i,{latency:clamp(+value,-2000,2000)})
  }})
  const isArmed=(i:number)=>armed?armed.includes(i):recordBus===i
  const armTrack=(i:number,add=false)=>{
    if(recording)return
    if(armed&&armMany)armMany(nextArmed(armed,i,add))
    else arm(recordBus===i&&(!armed||armed.length<=1)?undefined:i)
  }
  const capture=(i:number)=>{if(!isArmed(i))arm(i);record()}
  const route=(from:number,to:number)=>{
    if(!from||from===to)return
    patch(from,{noOutput:undefined,route:to,sends:p.inserts[from]!.sends?.filter(s=>s.insert!==to)})
  }
  function channelFor(i:number){
    return activeChannel?.insert===i?activeChannel:p.channels.find(c=>c.insert===i)
  }
  function addEditor(i:number) {
    const rows=p.inserts[i]!.effects
    const slot=firstGap(rows)
    if(slot<0) {
      const existing=rows.findIndex(fx=>fx?.type==='edison')
      if(existing<0)message('Edison','Make room for an effect or use Resample mixer output.')
      else onEditor?.(i,existing)
      return
    }
    edit(d=>setEffect(d,i,slot,'edison'))
    onEditor?.(i,slot)
  }
  function wave(i:number) {
    const channel=channelFor(i)
    if(channel)editAudio?.(channel)
    else message('Edit audio','Route a channel here to open it in the audio editor.')
  }
  function fileItems(i:number){
    const indices=tracks.at(i)
    return [
      ...(trackState?[
        {text:'Load mixer track state…',run:()=>trackState({index:i,indices})},
        {text:'Save mixer track state as…',hint:'Ctrl+Shift+S',run:()=>trackState({index:i,indices:[i],save:true})},
        null,
      ]:[]),
      ...(editAudio?[{text:'Edit routed channel audio…',hint:'Ctrl+E',disabled:!channelFor(i),run:()=>wave(i)}]:[]),
      ...(onEditor?[
        {text:'Open Edison in a new slot…',hint:'Shift+E',disabled:recording,run:()=>addEditor(i)},
        {text:'Resample mixer output…',disabled:recording,run:()=>onEditor(i)},
      ]:[]),
      {text:'Record audio to this track…',hint:onEditor?undefined:'Shift+E',disabled:recording,run:()=>capture(i)},
    ]
  }
  function context(e:MouseEvent,i:number) {
    const t=p.inserts[i]!
    tracks.focus(i)
    const members=tracks.at(i)
    const count=members.length>1?String(members.length):undefined
    menu(e,[
      {text:'File',children:fileItems(i)},
      {text:'Rename…',hint:'F2',run:()=>nameTrack(i)},
      {text:'Track icon',children:tracks.iconMenu(i)},
      {text:'Select',children:tracks.selectMenu(i)},
      {text:'Group',hint:t.group,children:tracks.grouping(i)},
      {text:'Track routing',children:tracks.routes(i)},
      {text:'Route '+(activeChannel?.name??'channel')+' here',hint:'Ctrl+L',disabled:!activeChannel,run:()=>edit(d=>{assignChannels(d,[current],i)})},null,
      {text:'Solo',hint:'S',checked:t.solo,disabled:!i||tracks.locks.has(i),run:()=>tracks.solo(i)},
      {text:'Solo with connected tracks',hint:'Alt+S',disabled:!i||tracks.locks.has(i),run:()=>tracks.solo(i,false,true)},
      {text:'Mute',checked:t.muted,disabled:tracks.locks.has(i),run:()=>tracks.mute(i)},
      {text:'Lock mute state',checked:tracks.locks.has(i),run:()=>tracks.mute(i,true)},
      {text:'Bypass effects',checked:!!t.bypass,hint:count,run:()=>tracks.update(i,{bypass:!t.bypass})},null,
      {text:'Arm for audio recording',checked:isArmed(i),disabled:recording,run:()=>armTrack(i,true)},
      ...(armMany&&members.filter(n=>n>0).length>1?[
        {text:'Arm selected inserts for recording',disabled:recording,run:()=>armMany(members.filter(n=>n>0))},
      ]:[]),
      ...(onEditor?[
        {text:'Open Edison in a new slot…',hint:'Shift+E',disabled:recording,run:()=>addEditor(i)},
        {text:'Resample mixer output…',disabled:recording,run:()=>onEditor(i)},
      ]:[]),
      {text:'Record audio to this track…',hint:onEditor?undefined:'Shift+E',disabled:recording,run:()=>capture(i)},
      ...(render?[{text:'Render to disk',children:tracks.renderItems(i)}]:[]),
      {text:'Set latency compensation…',run:()=>latency(i)},null,
      {text:'Dock on left',disabled:!i,checked:!i||t.dock==='left',run:()=>tracks.update(i,{dock:t.dock==='left'?undefined:'left'},j=>!j)},
      {text:'Dock on right',disabled:!i,checked:t.dock==='right',run:()=>tracks.update(i,{dock:t.dock==='right'?undefined:'right'},j=>!j)},
      {text:'Separator',disabled:!i,checked:!!t.separator,run:()=>tracks.update(i,{separator:!t.separator},j=>!j)},
      {text:'Reset level and pan',hint:count,run:()=>edit(d=>{
        for(const j of members)Object.assign(d.inserts[j]!,{volume:j?1:.8,pan:0,separation:0})
      })},
      {text:'Reset mixer track',hint:count,run:()=>edit(d=>{for(const j of members)d.inserts[j]=makeInsert(j)})},
    ])
  }
  function slotMenu(e:MouseEvent,slot:number,i=index) {
    tracks.focus(i)
    const fx=p.inserts[i]!.effects[slot]
    if(e.type==='contextmenu'&&e.shiftKey&&fx){e.preventDefault();return fxSlots.label(i,slot)}
    const choices=effectChoices(!!openNativeFx,wrapper?.favorites??[],fx?.type,type=>{
      if(type==='native'){openNativeFx?.(slot,i);return}
      edit(d=>setEffect(d,i,slot,type))
      setEditing(slot)
    })
    menu(e,[
      ...(fx?[{text:'Replace',children:choices}]:choices),
      ...(fx&&wrapper?wrapper.common({insert:i,slot}):[]),
      null,
      {text:'Open effect preset…',run:()=>openPreset(slot)},
      ...(fx&&canExportMixerPreset(fx.type)?[{text:'Export effect preset (beta)…',run:()=>savePreset(fx)}]:[]),
      ...fxSlots.items(i,slot),
      ...(fx? [null,
      {text:'Move up',hint:'U',shortcut:'u',disabled:recording||!fx||slot===0,run:()=>fxSlots.shift(i,slot,-1)},
      {text:'Move down',hint:'D',shortcut:'d',disabled:recording||!fx||slot===MAX_EFFECT_SLOTS-1,run:()=>fxSlots.shift(i,slot,1)},
      {text:'Bypass effect',disabled:!fx,checked:!!fx&&!fx.enabled,run:()=>patchFx(slot,{enabled:!fx!.enabled},undefined,i)},
      {text:'Remove effect',disabled:!fx,run:()=>{
        edit(d=>{d.inserts[i]!.effects[slot]=null})
        setEditing(null)
      }},
      ]:[]),
    ])
  }
  function send(i:number,amount?:number,group?:string) {
    const rows=(active.sends??[]).filter(s=>s.insert!==i)
    if(amount!==undefined)rows.push({insert:i,amount})
    patch(index,{sends:rows},group)
  }
  function connections(e:MouseEvent,to:number) {
    const dest=p.inserts[to]!
    const slot=firstGap(dest.effects)
    const present=active.sends?.find(s=>s.insert===to)
    const order=1+sidechainSources(p.inserts)[to]!.filter(n=>n<index).length
    const actions:MenuItem[]=[
      {text:'Route to this track',checked:!!present?.amount,run:()=>send(to,1)},
      {text:'Set as main output',run:()=>route(index,to)},null,
      {text:'Sidechain to this track',checked:present?.amount===0,run:()=>edit(d=>addSidechain(d.inserts,index,to))},
      {text:'Sidechain and add compressor',disabled:slot<0||order>125,run:()=>{
        if(slot<0)return
        edit(d=>addSidechain(d.inserts,index,to,slot))
        select(to)
        setEditing(slot)
      }},
      {text:'Disconnect send',disabled:!present,run:()=>send(to)},
    ]
    if(present)controls.menu(e,{insert:index,target:sendTarget(to)},actions)
    else menu(e,actions)
  }
  function add() {
    if(p.inserts.length>=501)return
    edit(d=>d.inserts.push(makeInsert(d.inserts.length)))
    select(p.inserts.length)
  }
  function addMany() {
    rename({title:'Add mixer tracks · up to '+(501-p.inserts.length),value:'8',save:value=>{
      const number=Math.min(501-p.inserts.length,Math.floor(+value))
      if(!(number>0))return
      edit(d=>{for(let j=0;j<number;j++)d.inserts.push(makeInsert(d.inserts.length))})
      tracks.choose(Array.from({length:number},(_,i)=>p.inserts.length+i),p.inserts.length)
    }})
  }
  function stack(i:number){
    const t=p.inserts[i]!
    const size=i===index?shownSlots:visibleSlots(t.effects,minSlots)
    const slots=Array.from({length:size},(_,j)=>j).filter(j=>!v.compact||t.effects[j])
    if(v.compact&&slots.length<MAX_EFFECT_SLOTS)slots.push(firstGap(t.effects))
    return <div className="dw-strip-fx" aria-label={t.name+' effects'}>
      {slots.map(j=>{
        const fx=t.effects[j]
        const title=slotName(fx,j)
        return <button key={j} {...fxSlots.button(i,j)} data-daw-slot={j} style={slotTint(fx)} className={fx?fx.enabled&&!t.bypass?'enabled':'used':''}
          title={t.name+' · '+title+' · Right-click for slot options'+(fx?' · Shift+wheel moves · Drag to copy to a track':'')} onContextMenu={e=>slotMenu(e,j,i)}
          onClick={e=>{
            tracks.focus(i)
            if(fx?.native)openNativeFx?.(j,i)
            else if(fx)setEditing(j)
            else slotMenu(e,j,i)
          }}
          onDragOver={e=>{if(e.dataTransfer.types.includes('application/x-daw-effect'))e.preventDefault()}}
          onDrop={e=>{
            const type=e.dataTransfer.getData('application/x-daw-effect') as EffectType
            if(!Object.hasOwn(effects,type))return
            e.stopPropagation()
            tracks.focus(i)
            if(type==='native')return openNativeFx?.(j,i)
            edit(d=>setEffect(d,i,j,type))
            setEditing(j)
          }}>
          <small>{j+1}</small>{fx?title:v.compact?'+ Add':'—'}
        </button>
      })}
    </div>
  }
  const currentFx=editing===null?null:active.effects[editing]
  useEffect(()=>{
    if(shown&&enabled&&currentFx?.type==='edison'&&editing!==null&&onEditor) {
      setEditing(null)
      onEditor(index,editing)
    }
  },[shown,enabled,currentFx,editing,index,setEditing,onEditor])
  const output=p.inserts[active.route??0]
  return <>
  <Frame id="mixer" win={win} subtitle={active.name+(tracks.selected.size>1?' · '+tracks.selected.size+' selected':'')} icon={<SlidersVertical size={14}/>}
    tools={<>
      <Tool title="Waveforms (Alt+W)" active={v.history} onClick={()=>tracks.toggle('history')}><AudioWaveform size={15}/></Tool>
      <Tool title="Extra track properties" active={v.properties} onClick={()=>tracks.toggle('properties')}><SlidersVertical size={14}/></Tool>
      <Tool title="Show effects rack" active={panel} onClick={()=>tracks.toggle('panel')}><PanelRight size={14}/></Tool>
      <Tool title="Add mixer track" onClick={add} onContextMenu={e=>menu(e,[
        {text:'Add one',run:add},{text:'Add multiple…',run:addMany},
      ])} disabled={p.inserts.length>=501}><Plus size={13}/></Tool>
      <button className="dw-mix-width" title="Mixer track width" onClick={e=>menu(e,tracks.layoutItems)}>
        {width} <ChevronDown size={10}/>
      </button>
    </>}
    menu={e=>menu(e,[
      {text:'File',children:fileItems(index)},
      {text:'View',children:[...tracks.viewItems,null,slotCountMenu(minSlots)]},
      {text:'Select',children:tracks.selectMenu(index)},
      {text:'Track routing',children:tracks.routes(index)},
      {text:'Group',children:tracks.grouping(index)},
      ...(render?[{text:'Render to disk',children:tracks.renderItems(index)}]:[]),null,
      {text:'Add mixer track',run:add,disabled:p.inserts.length>=501},
      {text:'Add multiple…',run:addMany,disabled:p.inserts.length>=501},
      {text:'Enable all tracks',run:tracks.enableAll},
      {text:'Show effects rack',checked:panel,run:()=>tracks.toggle('panel')},
      {text:'Selected track meter',checked:meter,run:()=>tracks.toggle('meter')},
      {text:'Reset fader height',run:()=>split(1)},
      {text:'Undock all tracks',disabled:!left.length&&!right.length,run:()=>edit(d=>{d.inserts.forEach(t=>{delete t.dock})})},
    ])}>
    <div {...fxSlots.area} className={'dw-mix'+(v.leftPanel?' left-panel':'')+(v.properties?' properties':'')+(v.lines?' lines':'')+
      (grouped?' grouped':'')+(v.highlight?' brackets':'')+(v.scale?' scales':'')+(v.names?' top-names':'')}>
      <div className="dw-mix-buses" ref={body} style={{'--dw-meter-height':ratio} as CSSProperties}>
      {meter&&<div className="dw-current">
        <button className="dw-strip-top" title="Selected mixer track" onClick={()=>select(0)}>C</button>
        <Meter index={index} large scale={v.scale}/>
        <button className="dw-bus-solo" title={'Solo '+active.name} aria-pressed={active.solo} disabled={!index}
          onClick={()=>tracks.solo(index)}><Headphones size={13}/></button>
      </div>}
      <div className={'dw-strips '+layouts[width]} style={{'--mx-tint':saturations[v.tint]+'%'} as CSSProperties}>
        {order.map((i,position)=>{
          const t=p.inserts[i]!
          const selected=i===index
          const mounted=!near||!i||selected||near.has(i)
          const main=index!==0&&!active.noOutput&&i===(active.route??0)
          const sendControl={insert:index,target:sendTarget(i)}
          const sendLane=lanes.get(index+':'+sendControl.target)
          const aux=mounted?active.sends?.find(s=>s.insert===i):undefined
          const valid=mounted&&index!==0&&!selected&&!main&&canRoute(p.inserts,index,i)
          const tint=color(i)
          const sep={insert:i,target:'separation'} as const
          const sepAuto=lanes.get(i+':separation')
          const membership=t.group
          const continues=(n:number)=>{
            const row=p.inserts[order[n]??-1]
            return row?.group===membership&&row?.dock===t.dock
          }
          const head=!!membership&&(t.separator||!continues(position-1))
          let count=1
          if(head)while(continues(position+count)&&!p.inserts[order[position+count]!]!.separator)count++
          const style={...pin.get(i),'--mx-color':tint??'#52606a','--mx-text':ink(tint??'#85959d')} as CSSProperties
          const panAuto=lanes.get(i+':pan')
          const volAuto=lanes.get(i+':volume')
          const panTarget={insert:i,target:'pan'} as const
          const volume={insert:i,target:'volume'} as const
          return <div key={i} data-strip={i} style={style} className={'dw-strip'+(tracks.selected.has(i)?' selected':'')+
            (selected?' primary':'')+(!i?' master':'')+(t.dock?' pinned':'')+(t.separator?' separator':'')+(isArmed(i)?' armed':'')}
            onPointerDown={e=>tracks.pointer(e,i)}
            onContextMenuCapture={e=>{
              // WebKit synthesizes a context menu for Control + primary click on macOS.
              if(e.button===0&&e.ctrlKey&&(e.currentTarget===e.target||(e.target as Element).closest('.dw-strip-top,.dw-meter-outer'))){
                e.preventDefault()
                e.stopPropagation()
              }
            }}
            onContextMenu={e=>{if(!(e.target as Element).closest('button,input,.dw-fader'))context(e,i)}}>
            {head&&<button className="dw-mix-group" title={'Select group · '+membership}
              style={{width:'calc(var(--dw-strip-width) * '+count+' - 1px)'}} onClick={()=>tracks.selectGroup(i)}>
              {membership}
            </button>}
            <button className="dw-strip-top" onClick={e=>{if(!e.detail)tracks.choose([i],i)}} onDoubleClick={()=>nameTrack(i)}
              onContextMenu={e=>context(e,i)} title={t.name} aria-pressed={tracks.selected.has(i)} style={{background:tint}}>
              {i||'M'}{!!t.icon&&<TrackIcon id={t.icon}/>}
            </button>
            {mounted?<><div className="dw-meter-outer">
              <button className="dw-strip-name" title={t.name} onDoubleClick={()=>nameTrack(i)} onContextMenu={e=>context(e,i)}
                onClick={e=>{if(!e.detail)tracks.choose([i],i)}}>{t.name}</button>
              <Meter index={i} wave={v.history} scale={v.scale&&(width==='Extra wide'||large)}/>
            </div>
            <div className={'dw-mute-light'+(tracks.locks.has(i)?' locked':'')}>
              <Light title={label(i)+' mute · right-click to solo · Shift-click to lock'} active={!t.muted&&(!i||!soloed||t.solo)} solo={t.solo}
                onClick={e=>e.altKey||e.ctrlKey||e.metaKey?tracks.solo(i,false,e.altKey):tracks.mute(i,e.shiftKey)}
                menu={e=>e.ctrlKey||e.metaKey?tracks.enableAll():tracks.solo(i,e.altKey)}/>
              {tracks.locks.has(i)&&<LockKeyhole size={11}/>}
            </div>
            {mixerLevel(t.pan,panAuto,controls,v=><Knob menu={e=>controls.menu(e,panTarget,[],value=>tracks.gesture(i,'pan',value))} title={label(i)+' pan'+(panAuto?' · Automated':'')} min={-1} value={v} display={balanceText}
              size={22} set={(pan,g)=>tracks.gesture(i,'pan',pan,g)}/>,panTarget)}
            <div className="dw-strip-divider" title="Drag to adjust meter and fader height · double-click to reset"
              onDoubleClick={()=>split(1)}
              onPointerDown={e=>{
                if(e.button!==0)return
                const meter=e.currentTarget.parentElement!.querySelector('.dw-meter-outer')!.clientHeight
                const fader=e.currentTarget.parentElement!.querySelector('.dw-fader-row')!.clientHeight
                drag(e,(_,dy)=>split(clamp((meter+dy)/Math.max(10,fader-dy),.2,4)))
              }}/>
            <div className="dw-fader-row">
              <div className="dw-mix-flags">
                <button title={'Reverse polarity on '+label(i)} aria-pressed={!!t.invert} onClick={()=>tracks.update(i,{invert:!t.invert})}>
                  <ChevronsUpDown size={13}/>
                </button>
                <button title={'Swap stereo channels on '+label(i)} aria-pressed={!!t.swap} onClick={()=>tracks.update(i,{swap:!t.swap})}>
                  <ArrowLeftRight size={12}/>
                </button>
                {mixerLevel(t.separation??0,sepAuto,controls,v=><Knob size={16} value={v} min={-1}
                  title={label(i)+' stereo separation'} menu={e=>controls.menu(e,sep,[],value=>tracks.gesture(i,'separation',value))}
                  display={n=>n?Math.round(Math.abs(n)*100)+(n>0?'% merged':'% separated'):'Original'}
                  set={(value,group)=>tracks.gesture(i,'separation',value,group)}/>,sep)}
                <button className={t.effects.some(f=>f?.enabled)&&!t.bypass?'has-fx':''} title={'Bypass or enable effects on '+label(i)}
                  disabled={!t.effects.some(Boolean)} onClick={()=>tracks.update(i,{bypass:!t.bypass})}>FX</button>
                <button className="dw-delay-icon" title={label(i)+' latency · '+(t.latency??0)+' ms'} aria-pressed={!!t.latency}
                  onClick={()=>latency(i)}><Clock3 size={11}/></button>
                <button className="dw-arm" aria-pressed={isArmed(i)} title={'Arm '+label(i)+' for recording · Shift-click for multiple inputs · right-click to record audio'}
                  onClick={e=>armTrack(i,e.shiftKey)} onContextMenu={()=>capture(i)}><i/></button>
              </div>
              <div className="dw-fader" onPointerDown={e=>{
                if(e.button===1||e.button===0&&e.altKey){
                  e.preventDefault()
                  tracks.gesture(i,'volume',i?1:.8)
                  return
                }
                if(e.button!==0)return
                const rect=e.currentTarget.getBoundingClientRect()
                const head=e.currentTarget.querySelector<HTMLElement>('.dw-fader-head')!
                const size=head.offsetHeight
                const group=uid()
                const center=(Number(head.getAttribute('aria-valuenow'))||0)
                const grabbed=(e.target as Element).closest('.dw-fader-head')
                const start=grabbed?center:(1-(e.clientY-rect.top-size*.5)/Math.max(1,rect.height-size))*1.25
                const to=(value:number)=>tracks.gesture(i,'volume',clamp(value,0,1.25),group)
                if(!grabbed)to(start)
                let previous=0,position=clamp(start,0,1.25)
                drag(e,(_,dy,ev)=>{
                  const fine=ev.ctrlKey||ev.metaKey||ev.shiftKey||ev.buttons===3
                  position=clamp(position-(dy-previous)/Math.max(1,rect.height-size)*(fine?.2:1)*1.25,0,1.25)
                  previous=dy
                  to(position)
                })
              }} onDoubleClick={()=>tracks.gesture(i,'volume',i?1:.8)} onContextMenu={e=>e.button===0&&e.ctrlKey||e.buttons===3?e.preventDefault():controls.menu(e,volume,[
                {text:'Type level in dB…',run:()=>rename({
                  title:label(i)+' level · dB',value:t.volume?dbText(t.volume).split(' ')[0]!:'-∞',save:value=>{
                    if(Number.isFinite(+value))tracks.gesture(i,'volume',faderPosition(+value))
                    else if(value==='-∞')tracks.gesture(i,'volume',0)
                  },
                })},null,
              ],value=>tracks.gesture(i,'volume',value))}>
                <i className="dw-unity"/>
                {mixerLevel(t.volume,volAuto,controls,v=><button className="dw-fader-head" role="slider" aria-valuemin={0} aria-valuemax={1.25} aria-valuenow={v}
                  aria-label={label(i)+' fader'} aria-valuetext={dbText(v)} title={label(i)+' · '+dbText(v)}
                  style={{top:'calc((100% - var(--mx-handle)) * '+(1-v/1.25)+')'}}
                  onKeyDown={e=>{
                    if(!['ArrowUp','ArrowDown','Home','End'].includes(e.key))return
                    e.preventDefault()
                    e.stopPropagation()
                    const step=e.shiftKey?.001:.01
                    tracks.gesture(i,'volume',e.key==='Home'?(i?1:.8):e.key==='End'?0:clamp(v+(e.key==='ArrowUp'?step:-step),0,1.25))
                  }}/>,volume)}
              </div>
            </div>
            {large&&stack(i)}
            <div className="dw-strip-status">
              {i?<button title={'Solo '+label(i)} aria-pressed={t.solo} onClick={e=>tracks.solo(i,e.altKey)}><Headphones size={10}/></button>:<Volume2 size={10}/>}
              {p.controllers?.some(x=>x.insert===i)?<span title="Internal controller">C</span>:volAuto||panAuto||sepAuto?<span title="Automation enabled">A</span>:null}
              <small>{dbText(t.volume)}</small>
            </div></>:<div style={{flex:1}}/>}
            <div className="dw-send">
              {!mounted?null:aux||main&&sendLane?mixerLevel(aux?.amount??1,sendLane,controls,value=>
                <Knob title={(aux?.amount===0?'Sidechain to ':'Send to ')+t.name+(sendLane?' · Automated':'')} value={value/1.25} size={15}
                  set={(v,g)=>controls.change(sendControl,v*1.25,g)} display={v=>dbText(v*1.25)} reset={.8}
                  menu={e=>main?controls.menu(e,sendControl):connections(e,i)}/>,sendControl) :
                <button className={main||selected?'linked':''}
                  title={selected?'Selected mixer track':main?'Main output · '+t.name+' · right-click for level automation':'Send to '+t.name+' · right-click for routing and sidechain'}
                  disabled={selected||(!valid&&!main)}
                  onClick={()=>{if(valid)send(i,.5);else if(main)select(i)}}
                  onContextMenu={e=>{if(valid)connections(e,i);else if(main)controls.menu(e,sendControl)}}>
                  {selected?<ArrowDown size={12}/>:<ArrowUp size={12}/>}
                </button>}
            </div>
          </div>
        })}
      </div>
      {v.cables&&<MixerWires body={body} active={active} track={index} signature={signature+':'+order.join(',')+':'+panel+':'+v.leftPanel}/>}
      </div>
      {panel && <div className="dw-effects">
        <div className="dw-fx-input">
          <button title="Record audio to this mixer track" onClick={()=>capture(index)}><Mic size={12}/></button>
          <button title={'Audio recording destination · '+active.name} aria-pressed={isArmed(index)}
            onClick={e=>menu(e,[
              {text:'Free mixer track',checked:recordBus===undefined,run:()=>arm()},
              {text:'Record to '+active.name,checked:isArmed(index),disabled:recording,run:()=>armTrack(index,true)},
              ...(onEditor?[
                {text:'Open Edison in a new slot…',hint:'Shift+E',disabled:recording,run:()=>addEditor(index)},
                {text:'Resample mixer output…',disabled:recording,run:()=>onEditor(index)},
              ]:[]),
              {text:'Select audio input and record…',run:()=>capture(index)},
            ])}>{isArmed(index)?armed&&armed.length>1?armed.length+' armed':'Input armed':'(none)'}<ChevronDown size={11}/></button>
          <button className="dw-fx-add" disabled={append<0}
            title={append<0?'All effect slots occupied':'Add effect in slot '+(append+1)+' · Right-click for slot count'}
            onContextMenu={e=>menu(e,[slotCountMenu(minSlots),{text:'Show all slots',checked:shownSlots===MAX_EFFECT_SLOTS,run:()=>setExtra(MAX_EFFECT_SLOTS)},
              {text:'Reset visible slots',disabled:extra<=count,run:()=>setExtra(0)}])}
            onClick={e=>{
              if(append<0)return
              setExtra(Math.max(append+1,shownSlots))
              fxSlots.reveal(index,append)
              slotMenu(e,append)
            }}>
            <span>{shownSlots}</span><Plus size={12}/>
          </button>
          <button className="dw-fx-toggle" title="Bypass all effects on selected insert" aria-pressed={!!active.bypass}
            onClick={()=>tracks.update(index,{bypass:!active.bypass})}>FX</button>
        </div>
        <div className="dw-fx-head"><Cable size={13}/>
          {index ? <button title="Route output" onClick={e=>menu(e,[
            {text:'No main output',checked:!!active.noOutput,run:()=>patch(index,{route:undefined,noOutput:true})},
            null,...p.inserts.map((t,i)=>({
            text:t.name, checked:!active.noOutput&&(active.route??0)===i, disabled:!canRoute(p.inserts,index,i),
            run:()=>route(index,i),
          }))])}>{active.noOutput?'No main output':'To '+output?.name}<ChevronDown size={11}/></button>: <span>Main output</span>}
        </div>
        <div className="dw-fx-list" key={index} data-size={shownSlots}>
          {Array.from({length:shownSlots},(_,slot)=>{
            const fx=active.effects[slot]
            const title=slotName(fx,slot)
            const waiting=pending.get(slot)
            const dormant=!!fx?.native&&!nativeFxEnabled(fx.native)
            return <div key={slot} data-daw-slot={slot} style={slotTint(fx)} className={'dw-slot'+(fx?' used':'')+(fx?.enabled&&!active.bypass&&!dormant?' enabled':'')}
              onDragOver={e=>{if(e.dataTransfer.types.includes('application/x-daw-effect'))e.preventDefault()}}
              onDrop={e=>{
                const type=e.dataTransfer.getData('application/x-daw-effect') as EffectType
                if(Object.hasOwn(effects,type)){
                  e.stopPropagation()
                  if(type==='native'){openNativeFx?.(slot);return}
                  edit(d=>setEffect(d,index,slot,type))
                  setEditing(slot)
                }
              }}>
              <button title={'Choose effect in slot '+(slot+1)} onClick={e=>slotMenu(e,slot)}><ChevronRight size={11} fill="currentColor"/></button>
              <button {...fxSlots.button(index,slot)} title={title+(dormant?' · Open to activate':'')}
                aria-description={fx?'Shift+right-click to rename. Shift+wheel or drag to reorder. Drag to another track to copy, hold Shift to move. Alt+drag within a track to duplicate.':undefined}
                onClick={e=>fx?.native?openNativeFx?.(slot):fx?setEditing(slot):slotMenu(e,slot)}
                onContextMenu={e=>slotMenu(e,slot)}>{dormant?'○ ':''}{title}</button>
              {fx && <>
                <AutomateEffect fx={fx} insert={index} slot={slot} controls={controls} lanes={(controls.project??p).automation} parameter="mix">
                  {(value,set,menu)=><Knob title={effects[fx.type]+' mix'} size={13} value={value} reset={1} set={set} menu={menu}/>}
                </AutomateEffect>
                <AutomateEffect fx={fx} insert={index} slot={slot} controls={controls} lanes={(controls.project??p).automation} parameter="enabled">
                  {(value,set,menu)=><Light title={(dormant?'Open to activate ':'Enable ')+title}
                    active={value>=.5&&!dormant} menu={dormant?undefined:menu}
                    onClick={()=>dormant?openNativeFx?.(slot):set(value>=.5?0:1)}/>}
                </AutomateEffect>
              </>}
              {!fx&&<button title={'Add effect to slot '+(slot+1)+(waiting?' · Right-click for pending automation':'')}
                className={'dw-slot-empty'+(waiting?' pending':'')} onClick={e=>slotMenu(e,slot)}
                onContextMenu={e=>waiting?controls.menu(e,{insert:index,target:`slot:${slot}:${waiting}`}):slotMenu(e,slot)}>
                <i/><b/>
              </button>}
            </div>
          })}
        </div>
        <MixerEq p={p} audio={audio} visible={visible&&shown} i={index} edit={edit} controls={controls} rate={audio.sampleRate()} latency={()=>latency(index)}/>
      </div>}
    </div>
  </Frame>
  {shown&&currentFx&&!currentFx.native&&(!onEditor||currentFx.type!=='edison')&&editing!==null&&<FxPanel slotMenu={e=>slotMenu(e,editing)} library={library} key={index+'-'+editing+'-'+currentFx.type} fx={currentFx}
    controls={controls} lanes={(controls.project??p).automation} audio={audio} insert={index} slot={editing} bpm={p.bpm} title={active.name+' · Slot '+(editing+1)+(currentFx.name?' · '+currentFx.name:'')}
    patch={(values,group)=>patchFx(editing,values,group)} close={()=>setEditing(null)}/>}
  </>
})
