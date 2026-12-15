import { useEffect, useMemo, useRef, useState, type MouseEvent, type PointerEvent } from 'react'
import {
  AudioWaveform, ChevronDown, Piano, CircleOff, Cable, Disc3, Layers, Music, Play, Plus, Save,
  SlidersHorizontal, Shuffle, Split, Trash2, Workflow, X,
} from 'lucide-react'
import { drag, Knob, Light, percent, Tool, usePopup } from './controls'
import { noteName } from './editorsTimeline'
import { setEffect } from './Mixer'
import { uid, type Channel, type EffectType, type Project } from './model'
import { addChannel, effects, kits, synths } from './project'
import { emptySlot } from './routingGraph'
import { VfxPanel } from './routingVfxPanel'
import { useVfxPreset } from './routingVfxPreset'
import { hasVfx, vfxOff } from './routingVfx'
import { LayerKeys, Macros, tint, Zone } from './routingLayerControls'
import {
  branch, branchLimit, cloneLayers, previewSwitch, routedPitch, switches, validateLayers, type LayerBranch, type LayerRack,
} from './routingLayers'
import {
  canJoin, divide, installStack, join, presetKey, readPresets, recall, sourceFor, stackRoom, stacks, unplug, type LayerPreset,
} from './routingStacks'
import { trackLabel, type PatchBayProps } from './routingWidgets'
import './routingLayer.css'

type Props=PatchBayProps&{parameters?:()=>void;current:string;back:()=>void;choose:(id:string)=>void}
const semitones=(n:number)=>(n>0?'+':'')+n+' st'
const rowHeight=54
const y=(i:number)=>rowHeight*(i+.5)
type Drag={x:number;y:number;target?:string}

export function LayerPanel(props:Props) {
  const {project:p,current}=props
  const source=sourceFor(p,current)
  const input=p.channels.find(c=>c.id===source)
  if(!input)return <Tool title="Mixer routing map" onClick={props.back}>Map</Tool>
  return <Panel key={input.id} {...props} input={input}/>
}
function Panel(props:Props&{input:Channel}) {
  const {input,project:p,edit,projectId,openMixer,openChannel,preview}=props
  const source=input.id
  const rack=p.layers?.find(r=>r.source===source)
  const branches=rack?.branches??[]
  const full=branches.length>=branchLimit
  const {menu,rename,message}=usePopup()
  const channels=useMemo(()=>new Map(p.channels.map(c=>[c.id,c])),[p.channels])
  const targets=useMemo(()=>new Set(p.layers?.flatMap(r=>r.branches.map(b=>b.target))),[p.layers])
  const available=useMemo(()=>p.channels.filter(c=>canJoin(p,source,c.id)),[p.channels,p.layers,source])
  const [presets,save]=useState(()=>readPresets(p,projectId))
  const [selected,select]=useState<string>()
  const [vfx,showVfx]=useState(false)
  const [splitter,showSplitter]=useState(false)
  const [color,paint]=useState(0)
  const [pitch,setPitch]=useState(60)
  const [velocity,setVelocity]=useState(102)
  const [held,hold]=useState<number>()
  const [plug,wire]=useState<Drag>()
  const [warning,report]=useState('')
  const active=branches.find(b=>b.target===selected)??branches[0]
  const timer=useRef(0)
  const shelf=useRef<HTMLDivElement>(null)
  const root=useRef<HTMLDivElement>(null)
  const midi=useRef<HTMLButtonElement>(null)
  const scroll=useRef<HTMLDivElement>(null)
  useEffect(()=>()=>window.clearTimeout(timer.current),[])
  useEffect(()=>{
    if(!warning)return
    const id=window.setTimeout(()=>report(''),4300)
    return ()=>window.clearTimeout(id)
  },[warning])
  function choose(id:string) {
    props.choose(id)
    props.selectChannel?.(id)
  }
  function change(fn:(r:LayerRack,d:Project)=>void,group?:string) {
    edit(d=>{
      const r=d.layers?.find(r=>r.source===source)
      if(r)fn(r,d)
    },group)
  }
  const preset=useVfxPreset(branches,channels,(target,patch,split)=>{
    change(r=>{
      const row=r.branches.find(b=>b.target===target)
      if(row)Object.assign(row,patch)
    })
    select(target)
    showSplitter(split)
    showVfx(true)
  })
  function play(n:number,select=true) {
    if(select)setPitch(n)
    hold(n)
    clearTimeout(timer.current)
    timer.current=window.setTimeout(()=>hold(undefined),300)
    preview(input,n,velocity/127,undefined,undefined,color)
  }
  function last(id:string) {
    select(id)
    requestAnimationFrame(()=>scroll.current?.scrollTo(0,scroll.current.scrollHeight))
  }
  function connect(id:string) {
    if(!canJoin(p,source,id))return
    edit(d=>join(d,source,id))
    last(id)
  }
  function add(e:MouseEvent,asInput=false) {
    menu(e,[...synths,...kits].map(([voice,name])=>({
      text:name,disabled:(!asInput&&full)||p.channels.length>=512,run:()=>{
        const id=uid()
        edit(d=>{
          const c=addChannel(d,voice,name)
          c.id=id
          if(!asInput)join(d,source,id)
        })
        if(asInput)choose(id)
        else last(id)
      },
    })))
  }
  function draw(e:PointerEvent<HTMLButtonElement>) {
    if(e.button!==0||full)return
    const rect=root.current!.getBoundingClientRect()
    let next:Drag|undefined
    drag(e,(dx,dy,ev)=>{
      if(!next&&Math.abs(dx)+Math.abs(dy)<3)return
      const hit=document.elementFromPoint(ev.clientX,ev.clientY)?.closest<HTMLElement>('[data-layer-input]')
      next={x:ev.clientX-rect.left,y:ev.clientY-rect.top,target:hit&&shelf.current?.contains(hit)?hit.dataset.layerInput:undefined}
      wire(next)
    },()=>{
      if(next?.target)connect(next.target)
      wire(undefined)
    })
  }
  function cable() {
    if(!plug||!midi.current||!root.current)return
    const node=midi.current.getBoundingClientRect(),frame=root.current.getBoundingClientRect()
    const x=node.left+node.width/2-frame.left,y=node.top+node.height/2-frame.top
    return <svg className={'rl-drawing'+(plug.target?' valid':'')}>
      <path d={'M'+x+' '+y+' C'+(x+80)+' '+y+' '+plug.x+' '+(plug.y-60)+' '+plug.x+' '+plug.y}/>
    </svg>
  }
  function fx(e:MouseEvent,c:Channel) {
    const bus=p.inserts[c.insert]!
    const idx=emptySlot(bus)
    menu(e,[
      {text:'Open '+trackLabel(p,c.insert),run:()=>openMixer(c.insert)},null,
      ...bus.effects.flatMap((f,i)=>f?[{text:(i+1)+' · '+effects[f.type],checked:f.enabled,run:()=>openMixer(c.insert,i)}]:[]),
      null,
      ...Object.entries(effects).filter(([type])=>type!=='native').map(([type,name])=>({
        text:'Add '+name,disabled:idx<0,run:()=>edit(d=>setEffect(d,c.insert,idx,type as EffectType)),
      })),
    ])
  }
  function persist(list:LayerPreset[]) {
    try {
      localStorage.setItem(presetKey(projectId),JSON.stringify(list))
      save(list)
    } catch {message('Layer presets','Could not save the routing preset to local storage.')}
  }
  const store=()=>rack&&rename({title:'Save local layer routing',value:input.name+' stack',save:name=>{
    const list=presets.filter(a=>a.name!==name)
    if(list.length>=64)return message('Layer presets','Remove a saved preset before adding another.')
    persist([...list,{name,rack:cloneLayers([rack])![0]!}])
  }})
  function presetsMenu(e:MouseEvent) {
    menu(e,[
      ...stacks.map(stack=>({text:stack.name,hint:'+'+stack.parts.length+' generators',disabled:!stackRoom(p,stack),run:()=>{
        const ids=stack.parts.map(()=>uid())
        edit(d=>installStack(d,source,stack,ids))
        select(ids[0])
        scroll.current?.scrollTo(0,0)
      }})),null,
      ...presets.map(a=>({text:a.name,hint:'Local',disabled:!validateLayers({...p,layers:[
        ...p.layers?.filter(r=>r.source!==source)??[],{...a.rack,source},
      ]}),run:()=>edit(d=>{recall(d,a.rack,source)})})),null,
      {text:'Save routing as…',disabled:!rack,run:store},
      {text:'Clear MIDI connections',disabled:!rack,run:()=>edit(d=>{d.layers=d.layers?.filter(r=>r.source!==source)})},
    ])
  }
  const triggers=rack&&switches(rack)
  const latched=rack&&previewSwitch(rack,input)
  const effectsOpen=vfx&&!!active
  function row(b:LayerBranch,i:number) {
    const c=channels.get(b.target)!
    const bus=p.inserts[c.insert]!
    const lit=held!==undefined&&rack?.enabled&&!triggers?.has(held)&&(b.trigger===undefined||b.trigger===latched)&&
      routedPitch(b,held,velocity/127,false,color)!==undefined
    const audible=rack?.enabled&&b.enabled&&!c.muted&&!input.muted
    const update=(patch:Partial<LayerBranch>,group?:string)=>change(r=>{
      const row=r.branches.find(m=>m.target===c.id)
      if(row)Object.assign(row,patch)
    },group)
    function disconnect(){edit(d=>unplug(d,source,c.id))}
    const first=bus.effects.findIndex(f=>!!f)
    const payload=first>=0?effects[bus.effects[first]!.type]:'Add effect'
    return <div className={'rl-branch'+(active===b?' selected':'')+(audible?'':' quiet')+(lit?' lit':'')}
      key={c.id} style={tint(c)} data-layer-row={i} onPointerDown={()=>select(c.id)}>
      <div className="rl-instrument" data-daw-channel={c.id} onContextMenu={e=>menu(e,[
        {text:'Channel settings',run:()=>openChannel(c.id)},
        {text:'Audition generator',run:()=>preview(c,pitch,velocity/127)},
        {text:'Edit MIDI effects',run:()=>{select(b.target);showVfx(true)}},
        {text:'Load VFX preset…',hint:'FST',run:()=>preset.open(b.target)},
        {text:'Clear MIDI effects',disabled:!hasVfx(b),run:()=>update(vfxOff)},
        {text:'Reset MIDI range and gain',run:()=>update(branch(c.id))},
        {text:'Disconnect',run:disconnect},
      ])}>
        <Light title={'Enable '+c.name+' layer'} active={b.enabled} onClick={()=>update({enabled:!b.enabled})}
          onSolo={()=>change(r=>{
            const reset=b.enabled&&r.branches.filter(item=>item.enabled).length===1
            for(const item of r.branches)item.enabled=reset||item.target===c.id
          })}/>
        <button title={'Edit '+c.name} onClick={()=>openChannel(c.id)}>{c.name}{hasVfx(b)&&<small>{b.trigger===undefined?'VFX':noteName(b.trigger)}</small>}</button>
      </div>
      <Zone label={c.name+' key range'} keys a={b.low} b={b.high} set={(low,high,g)=>update({low,high},g)}/>
      <Zone label={c.name+' velocity range'} a={b.min} b={b.max} set={(min,max,g)=>update({min,max},g)}/>
      <label><Knob size={21} title={c.name+' transpose'} value={b.transpose} min={-48} max={48} step={1}
        display={semitones} set={(transpose,g)=>update({transpose},g)}/>{semitones(b.transpose)}</label>
      <label><Knob size={21} title={c.name+' MIDI gain'} value={b.gain} max={2} reset={1}
        set={(gain,g)=>update({gain},g)}/>{percent(b.gain)}</label>
      <div className="rl-audio">
        <select aria-label={c.name+' mixer insert'} value={c.insert} onChange={e=>{
          const bus=+e.target.value
          edit(d=>{d.channels.find(t=>t.id===c.id)!.insert=bus})
        }}>{p.inserts.map((_,j)=><option key={j} value={j}>{trackLabel(p,j)}</option>)}</select>
        <button title={'Effects for '+c.name+' · Right-click for menu'} onClick={e=>fx(e,c)}
          onContextMenu={e=>fx(e,c)}><AudioWaveform size={12}/><span>{payload}</span><ChevronDown size={11}/></button>
      </div>
      <Tool title={'Disconnect '+c.name} onClick={disconnect}><X size={13}/></Tool>
    </div>
  }
  const count=branches.length
  return <div className="daw-patch daw-layers" ref={root} onContextMenu={e=>e.preventDefault()}>
    {preset.view}
    <div className="route-toolbar">
      <Tool title="Mixer routing map" onClick={props.back}><Workflow size={14}/> Map</Tool>
      <span><Layers size={13}/> Layers</span>
      {props.parameters&&<Tool title="Parameter connections" onClick={props.parameters}><Cable size={13}/> Parameters</Tool>}
      <select aria-label="Layer MIDI source" value={source} onChange={e=>choose(e.target.value)}>
        {p.channels.map(c=><option key={c.id} disabled={targets.has(c.id)} value={c.id}>
          {p.layers?.some(r=>r.source===c.id)?'◆ ':''}{c.name}
        </option>)}
      </select>
      <Tool title="New MIDI source" onClick={e=>add(e,true)} disabled={p.channels.length>=512}><Plus size={12}/> Input</Tool>
      <Tool title="Layer presets" onClick={presetsMenu}><Disc3 size={13}/> Presets <ChevronDown size={11}/></Tool>
      <Tool title="Save layer routing" disabled={!rack} onClick={store}><Save size={13}/></Tool>
      {!!presets.length&&<Tool title="Remove local layer preset" onClick={e=>menu(e,presets.map(a=>({
        text:'Delete '+a.name,run:()=>persist(presets.filter(preset=>preset!==a)),
      })))}><Trash2 size={12}/></Tool>}
      <Tool title="Distribute layers" disabled={!rack} onClick={e=>menu(e,[
        {text:'Split by key',run:()=>change(r=>divide(r,'keys'))},
        {text:'Split by velocity',run:()=>change(r=>divide(r,'levels'))},
        {text:'Split by note color',run:()=>change(r=>divide(r,'colors'))},
        {text:'Assign key switches',hint:'C2 and up',run:()=>change(r=>divide(r,'switches'))},
        {text:'Full stack',run:()=>change(r=>divide(r,'stack'))},
        null,
        {text:'Apply input level, pan and tuning',checked:!!rack?.native,run:()=>change(r=>{r.native=!r.native})},
        {text:'Choose a random child',checked:!!rack?.random,run:()=>change(r=>{r.random=!r.random})},
        rack?.crossfade?{text:'Disable imported crossfade',hint:'First child active',run:()=>change(r=>{delete r.crossfade})}:null,
      ])}><Split size={12}/> Split</Tool>
      <Tool title="MIDI effects" disabled={!active} active={effectsOpen} onClick={()=>showVfx(!effectsOpen)}><Piano size={13}/> VFX</Tool>
      <Tool title="Choose one random layer per note" disabled={!rack} active={!!rack?.random}
        onClick={()=>change(r=>{r.random=!r.random})}><Shuffle size={13}/></Tool>
      <Tool title="Bypass layers" disabled={!rack} active={rack&&!rack.enabled}
        onClick={()=>change(r=>{r.enabled=!r.enabled})}><CircleOff size={13}/></Tool>
    </div>
    {effectsOpen?<VfxPanel branch={active} branches={branches} channels={channels}
      splitter={splitter} showSplitter={showSplitter} preset={()=>preset.open(active.target)}
      choose={select} close={()=>showVfx(false)} pitch={pitch} play={play} velocity={velocity} pressure={setVelocity}
      color={color} paint={paint} activeSwitch={latched}
      activate={n=>play(n,false)}
      listen={n=>preview(channels.get(active.target)!,n,velocity/127)}
      change={(patch,group)=>change(r=>{
        const row=r.branches.find(b=>b.target===active.target)
        if(row)Object.assign(row,patch)
      },group)}/>:
    <>
    <div className="rl-body">
      <div className="rl-stage">
        <div className="rl-origin" style={tint(input)}>
          <div className="rl-head"><Music size={12}/> MIDI input</div>
          <button className="rl-voice" title="Open source channel" onClick={()=>openChannel(source)}>
            <b>{input.name}</b><small>{input.muted?'Muted':rack?.random?'Random · '+count:count+' / '+branchLimit+' layers'}</small>
          </button>
          <button ref={midi} title="Drag MIDI output to a generator below" aria-label="MIDI output"
            className="rl-output" onPointerDown={draw} disabled={full}
            onClick={()=>shelf.current?.querySelector('button')?.focus()}/>
          <div className="rl-thru">
            <Light title="Play the source instrument too" active={rack?.thru??true}
              onClick={()=>{if(rack)change(r=>{r.thru=!r.thru});else report('Connect a generator to control MIDI thru.')}}/>
            Thru
          </div>
          <label><Knob title="Preview velocity" value={velocity} size={22} min={1} max={127} reset={102} step={1}
            set={setVelocity} display={String}/> Vel {velocity}</label>
          <Tool title="Preview MIDI layers" onClick={()=>play(pitch)}><Play size={11} fill="currentColor"/> {noteName(pitch)}</Tool>
        </div>
        <div className="rl-channel-list">
          <div className="rl-head rl-branch"><span>Generator</span><span>Key range</span><span>Velocity</span><span>Pitch</span><span>Gain</span><span>Insert / FX</span></div>
          <div className="rl-scroll" ref={scroll}>
            <svg className="rl-cables" width="41" height={rowHeight*count}>
              {branches.map((b,i)=><path key={b.target} d={'M0 27 C23 27 13 '+y(i)+' 41 '+y(i)}
                className={rack?.enabled&&b.enabled?active===b?'active':'':'muted'} onClick={()=>select(b.target)}/>)}
            </svg>
            {branches.map(row)}
            {!count&&<div className="rl-empty">
              <Cable size={18}/>
              <b>Connect a generator below or start with a preset.</b>
              <span>The input plays each layer through its own mixer insert.</span>
              <Tool title="Choose an instrument stack" onClick={presetsMenu}><Disc3 size={13}/> Presets</Tool>
            </div>}
          </div>
        </div>
      </div>
    </div>
    <div className="rl-shelf" ref={shelf}>
      <Tool title="Add layer generator" onClick={e=>add(e)} disabled={full||p.channels.length>=512}>
        <Plus size={14}/> Generator
      </Tool>
      {available.map(c=><button title={'Connect '+c.name} style={tint(c)} data-layer-input={c.id}
        className={plug?.target===c.id?'pending':''} key={c.id} onClick={()=>connect(c.id)}>{c.name}</button>)}
      {!available.length&&<span>{full?'All 16 layers connected':'No unassigned generators'}</span>}
    </div>
    {rack&&<Macros p={p} rack={rack} edit={edit}/>}
    </>}
    <LayerKeys triggers={triggers} latched={latched} play={play} active={held??pitch} held={held!==undefined} zone={active?[active.low,active.high]:undefined}/>
    <div className="route-status"><SlidersHorizontal size={12}/>
      <span role="status">{warning||(effectsOpen&&splitter?'Drag to draw gain · Shift-drag a line · Right-click for full level':
        effectsOpen?'Select an input, then add output keys · Right-click an output to assign it alone':!count?'Click a generator or drag the green MIDI output to it':
        'Drag range edges or center · Double-click to reset · Right-click a light to isolate')}</span>
      <i className="midi"/>MIDI <i/>Audio
    </div>
    {cable()}
  </div>
}
