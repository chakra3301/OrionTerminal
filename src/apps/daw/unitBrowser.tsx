import { Fragment, useEffect, useMemo, useRef, useState, type MouseEvent } from 'react'
import { AudioLines, ChevronLeft, ChevronRight, Download, KeyboardMusic, Play, RotateCcw, Search, SlidersHorizontal, Square, Star, Waypoints } from 'lucide-react'
import { Tool, Wave } from './controls'
import { noteName } from './editorsTimeline'
import { clamp, uid } from './model'
import { dataUrl, maxFile, writeExport } from './persistence'
import type { Edit } from './project'
import { originalPluginRows, type FlSource } from './formatsFlEdits'
import { mixerLevel, type MixerControls } from './MixerLevel'
import { chTarget, fxTarget, matches, type Target } from './automation'
import { addUnitRender, fromSlider, inspectUnit, programs, readValue, renderUnit, scanUnits, toSlider,
  type Parameter, type Unit, type UnitDetails, type UnitInput, type UnitPatch, type UnitResult, type UnitTarget } from './unit'
import type { SoundFontPatch } from './font'
import { nativeEnabled, nativeFxEnabled, nativeRaw, nativeStateBytes, validNativeState,
  type NativeControl, type NativeFxPatch, type NativeMidi, type NativePatch } from './unitNative'
import { UnitPresets,UnitSetup } from './unitOptions'
import { WrapperPanel,type WrapperFile } from './unitWrapperPanel'
import { maxWrapperFile,wrapperRows,wrapperMatches,wrapperSound,type WrapperRow } from './unitWrapperFile'
import { exportStandard, presetExtension, standardPreset } from './unitStandard'
import { isStoredPatch, maxPresetBytes, presetValues, readPreset, serializePreset,
  type StoredPatch, type UnitPage } from './unitPresets'
import { UnitCapturePanel } from './unitCapturePanel'
import { UnitLivePanel } from './unitLivePanel'
import { UnitFrame } from './unitFrame'
import { readRoutes, UnitRoutes } from './unitRoutes'
import { sidechainSources } from './audioRouting'
import { burnUnitMidi } from './unitMidi'
import './unit.css'

type Props=UnitTarget & {
  edit:Edit; close:()=>void
  original?:FlSource
  focused?:boolean
  onBlocked?:(blocked:boolean)=>void
  selectChannel:(id:string)=>void
  selectPattern:(id:string)=>void
  capture?:(font:SoundFontPatch)=>void
  native?:(patch:NativePatch,replace?:boolean)=>void
  effect?:NativeFxPatch
  insertIndex?:number
  slot?:number
  controls?:MixerControls
  transport?:{playing:boolean;recording:boolean;play:()=>void;stop:()=>void;record:()=>void}
  insertEffect?:(patch:NativeFxPatch)=>void
}

const patchKey=(u:Unit)=>'orion.daw.au.patches.'+u.id+(u.classIndex?'.'+u.classIndex:'')
const localSounds=(unit:Unit)=>stored<StoredPatch>(patchKey(unit)).filter(p=>isStoredPatch(unit,p)).slice(0,64)
const favoritesKey='orion.daw.au.favorites'
function stored<T>(key:string) {
  try {
    const list:unknown=JSON.parse(localStorage.getItem(key)??'[]')
    return Array.isArray(list)?list as T[]:[]
  } catch{return []}
}
const shortName=(unit:Unit)=>unit.name.split(': ').at(-1)!
const types={instrument:'Instrument',effect:'Effect',musicEffect:'MIDI effect',unknown:'Plugin'}
const formats=['All','AU','VST3','CLAP'] as const
const formatName=(unit:Unit)=>unit.format??('AUv'+(unit.v3?'3':'2'))
const formatError=(e:unknown)=>e instanceof Error?e.message:String(e)

function control(p:Parameter):NativeControl {
  return {id:p.id,name:p.name.slice(0,180),min:p.min,max:p.max,initial:clamp(p.initial,p.min,p.max),
    integer:p.integer,log:p.log}
}
function ParameterRow({p,value,set,expose,exposed,menu}:{
  p:Parameter;value:number;set:(n:number)=>void;exposed:boolean;expose?:()=>void;menu?:(e:MouseEvent)=>void
}) {
  const [entry,change]=useState<string>()
  const display=readValue(p,value)
  const reset=()=>set(p.value)
  return <div className={'dw-unit-param'+(value!==p.value?' changed':'')+(expose?' has-mapping':'')} onContextMenu={menu}>
    <span title={p.name}>{p.name}</span>
    {p.choices?.length?
      <select value={value} aria-label={p.name} onChange={e=>set(Number(e.target.value))}>
        {p.choices.map((name,i)=><option key={i} value={p.min+i}>{name}</option>)}
      </select>:<>
        <input type="range" aria-label={p.name} aria-valuetext={display} min={0} max={1} step={.0001}
          value={toSlider(p,value)} onChange={e=>set(fromSlider(p,Number(e.target.value)))}
          onDoubleClick={reset} onKeyDown={e=>{
            if(!p.integer||!['ArrowLeft','ArrowRight','ArrowDown','ArrowUp'].includes(e.key))return
            e.preventDefault()
            set(clamp(value+(e.key==='ArrowLeft'||e.key==='ArrowDown'?-1:1),p.min,p.max))
          }}/>
        <input className="dw-unit-value" aria-label={p.name+' value'} value={entry??display} inputMode="decimal"
          title={'Range '+readValue(p,p.min)+' to '+readValue(p,p.max)}
          onFocus={e=>{change(String(value));e.currentTarget.select()}}
          onChange={e=>change(e.target.value)} onBlur={()=>{
            if(entry?.trim()&&Number.isFinite(+entry))set(clamp(p.integer?Math.round(+entry):+entry,p.min,p.max))
            change(undefined)
          }} onKeyDown={e=>{
            if(e.key==='Enter')e.currentTarget.blur()
            if(e.key==='Escape'){e.stopPropagation();change(undefined)}
          }}/>
      </>}
    <Tool title={'Reset '+p.name} onClick={reset} disabled={value===p.value}><RotateCcw size={11}/></Tool>
    {expose&&<Tool title={(exposed?'Hide automation for ':'Expose automation for ')+p.name} onClick={expose}
      active={exposed}><Waypoints size={12}/></Tool>}
  </div>
}

export function UnitBrowser(props:Props) {
  const {project,pattern,channel,close}=props
  const savedPatch=props.insertEffect?props.effect:channel.native
  const owner=props.insertEffect?'fx/'+props.insertIndex+'/'+props.slot+'/'+props.effect?.instance:'ch/'+channel.id
  const [openedOwner,link]=useState<string>()
  const [exposed,expose]=useState<number[]>([])
  const [catalog,setCatalog]=useState<Unit[]>([])
  const [selected,select]=useState<Unit>()
  const [details,load]=useState<UnitDetails>()
  const [routes,route]=useState(()=>readRoutes({parameters:[],presets:[]}))
  const [kind,filter]=useState<'all'|'instrument'|'effect'>(props.insertEffect?'effect':'all')
  const [format,selectFormat]=useState<typeof formats[number]>('All')
  const [favorites,star]=useState(()=>stored<string>(favoritesKey))
  const [favoritesOnly,toggle]=useState(false)
  const [query,search]=useState('')
  const [paramQuery,match]=useState('')
  const [busy,working]=useState('Checking installed plugins…')
  const [error,report]=useState('')
  const [preset,setPreset]=useState<number>()
  const [program,setProgram]=useState(channel.native?.program??channel.midiProgram??0)
  const [changes,change]=useState<Record<number,number>>({})
  const [state,setSnapshot]=useState<string>()
  const [pending,review]=useState<{unit:Unit;patch:StoredPatch;owner?:string;standard?:boolean;exporting?:boolean;
    replacing?:boolean;origin?:string}>()
  const [wrapped,showWrapped]=useState<WrapperFile>()
  const [source,input]=useState<UnitInput>('channel')
  const [tail,setTail]=useState(1)
  const [pitch,setPitch]=useState(60)
  const [result,cache]=useState<UnitResult>()
  const [playing,play]=useState<'wet'|'dry'>()
  const [local,store]=useState<StoredPatch[]>([])
  const [patchName,namePatch]=useState('')
  const [chosen,chooseSound]=useState('')
  const [midi,setMidi]=useState<NativeMidi>()
  const [fixedBlock,setFixedBlock]=useState<number>()
  const [section,page]=useState<UnitPage>('controls')
  const [scope,setScope]=useState<'all'|'changed'|'exposed'>('all')
  const [compare,side]=useState<'A'|'B'>('A')
  const [other,stash]=useState<{patch:StoredPatch;details:UnitDetails;owner?:string}>()
  const presetFile=useRef(0)
  const [sampling,multisample]=useState(false)
  const [monitoring,monitor]=useState(false)
  const [destination,sendTo]=useState(channel.id)
  const midiTask=useRef<AbortController|undefined>(undefined)
  const context=useRef<AudioContext|undefined>(undefined)
  const voice=useRef<AudioBufferSourceNode|undefined>(undefined)
  const cursor=useRef<HTMLDivElement>(null)
  const frame=useRef(0)
  const mounted=useRef(true)
  const hasNotes=pattern.notes.some(n=>n.channel===channel.id&&!n.muted&&n.velocity>0)
  const sample=!!channel.sample&&!channel.font&&!channel.drum
  const units=useMemo(()=>{
    const text=query.trim().toLowerCase()
    return catalog.filter(u=>(format==='All'||(u.format??'AU')===format)&&
      (kind==='all'||u.kind==='unknown'||(kind==='effect'?u.kind!=='instrument':u.kind==='instrument'))&&
      (!favoritesOnly||favorites.includes(u.id))&&u.name.toLowerCase().includes(text))
  },[catalog,format,kind,query,favorites,favoritesOnly])
  const linked=!!(props.controls&&owner===openedOwner&&savedPatch&&selected&&
    selected.id===savedPatch.id&&(selected.classIndex??0)===(savedPatch.classIndex??0)&&
    state===savedPatch.state&&preset===savedPatch.preset&&
    (props.effect?nativeFxEnabled(props.effect):!props.insertEffect&&nativeEnabled(savedPatch)))
  const bindings=new Map<number,Target>()
  const values={...changes}
  if(linked&&savedPatch?.controls) {
    const available=new Map(details?.parameters.map(p=>[p.id,p]))
    const current=new Map(savedPatch.params)
    for(const c of savedPatch.controls){
      const p=available.get(c.id)
      if(!p||p.min!==c.min||p.max!==c.max||p.integer!==c.integer||p.log!==c.log||!exposed.includes(c.id))continue
      const key=`native${c.id}` as const
      if(props.insertEffect){
        if(props.insertIndex===undefined||props.slot===undefined)continue
        bindings.set(c.id,{insert:props.insertIndex,target:fxTarget(props.slot,'native',key)})
      }else bindings.set(c.id,{insert:channel.insert,target:chTarget(channel.id,key)})
      values[c.id]=current.get(c.id)??c.initial
    }
  }
  const parameters=details?.parameters.filter(p=>exposed.includes(p.id))??[]
  for(const p of parameters)values[p.id]??=p.value
  const controls=parameters.length?parameters.map(control):undefined
  const params=Object.entries(values).map(([key,value]):[number,number]=>[Number(key),value])

  function stop(){
    cancelAnimationFrame(frame.current)
    if(voice.current){voice.current.onended=null;voice.current.stop();voice.current.disconnect();voice.current=undefined}
    if(cursor.current)cursor.current.style.display='none'
    play(undefined)
  }
  function resetAudio(){stop();cache(undefined);report('')}
  useEffect(()=>{
    // The pattern or mixer can change behind a floating wrapper.
    if(result){stop();cache(undefined)}
    if(!project.channels.some(c=>c.id===destination))sendTo(channel.id)
    if(source==='sample'&&!sample)input(hasNotes?'channel':'test')
  },[project,pattern])
  async function action(label:string,run:()=>Promise<void>) {
    report('')
    working(label)
    try {await run()} catch(e) {if(mounted.current)report(formatError(e))}
    finally {if(mounted.current)working('')}
  }
  function choose(unit:Unit) {
    link(undefined)
    expose([])
    review(undefined)
    setSnapshot(undefined)
    monitor(false)
    multisample(false)
    resetAudio();select(unit);load(undefined);setPreset(undefined);change({});match('');namePatch('')
    input(unit.kind!=='instrument'&&sample?'sample':hasNotes?'channel':'test')
    page('controls');setScope('all');setMidi(undefined);setFixedBlock(undefined);chooseSound('');side('A');stash(undefined)
    store(localSounds(unit))
  }
  function setFormat(f:typeof formats[number]){
    selectFormat(f)
    filter(props.insertEffect?'effect':'all')
    if(f==='All'||selected&&(selected.format??'AU')===f)return
    const first=catalog.find(u=>(u.format??'AU')===f&&(!props.insertEffect||u.kind!=='instrument')&&(!favoritesOnly||favorites.includes(u.id))&&
      u.name.toLowerCase().includes(query.trim().toLowerCase()))
    if(first)choose(first)
    else {monitor(false);multisample(false);resetAudio();select(undefined);load(undefined)}
  }
  function scan(){
    monitor(false)
    resetAudio()
    void action('Checking installed plugins…',async()=>{
      const all=await scanUnits()
      if(!mounted.current)return
      setCatalog(all)
      const wanted=selected?.id??savedPatch?.id
      const matching=all.filter(u=>(format==='All'||(u.format??'AU')===format)&&(!props.insertEffect||u.kind!=='instrument'))
      const first=matching.find(u=>u.id===wanted)??(savedPatch?.id===wanted&&wanted?undefined:matching[0])
      if(first)choose(first)
      else {select(undefined);load(undefined);report(savedPatch?.id===wanted&&wanted?
        'This plugin is unavailable. Choose another plugin or rescan after installing it.':
        'No matching instruments or effects were found.')}
    })
  }
  useEffect(()=>{
    mounted.current=true
    const timer=setTimeout(scan,0)
    return ()=>{
      mounted.current=false
      midiTask.current?.abort()
      clearTimeout(timer)
      cancelAnimationFrame(frame.current)
      if(voice.current){voice.current.onended=null;voice.current.stop()}
      void context.current?.close()
    }
  },[])
  function open(unit:Unit){
    const patch=savedPatch
    if(patch&&patch.id===unit.id)
      inspect({...unit,classIndex:patch.classIndex},patch.preset,{...patch,name:''},owner)
    else inspect(unit)
  }
  function inspect(unit:Unit,factory?:number,saved?:StoredPatch,projectOwner?:string) {
    monitor(false)
    resetAudio()
    if(saved?.state){review({unit,patch:saved,owner:projectOwner});return}
    readPatch(unit,factory,saved,projectOwner)
  }
  function readPatch(unit:Unit,factory?:number,saved?:StoredPatch,projectOwner?:string,standard?:boolean) {
    review(undefined)
    void action('Opening '+shortName(unit)+'…',async()=>{
      if(saved?.state!==undefined&&!validNativeState(unit.id,saved.state))throw new Error('This plugin snapshot is invalid.')
      const data=await inspectUnit(unit,factory,saved?.state,standard&&!unit.format?true:undefined)
      if(!mounted.current)return
      if(data.kind){
        const opened={...unit,name:data.name||unit.name,kind:data.kind}
        if(unit.classIndex!==selected?.classIndex||unit.kind!==data.kind){
          multisample(false)
          input(!data.midiOnly&&data.kind==='effect'&&sample?'sample':hasNotes?'channel':'test')
          store(localSounds(opened))
        }
        select(opened)
        if(!data.classes||data.classes.length<=1)setCatalog(rows=>rows.map(row=>row.id===unit.id?opened:row))
      }
      const same=unit.id===selected?.id&&(unit.classIndex??0)===(selected?.classIndex??0)
      const savedRoutes=savedPatch&&unit.id===savedPatch.id&&(unit.classIndex??0)===(savedPatch.classIndex??0)
      link(projectOwner)
      if(!details||!same){
        side('A');stash(undefined)
        route(readRoutes(data,savedRoutes?savedPatch:undefined))
        expose(savedRoutes?savedPatch.controls?.map(c=>c.id)??[]:[])
      }
      const instrument=(data.kind??unit.kind)==='instrument'
      if(!same||!details||saved){
        setMidi(instrument?saved?.midi:undefined)
        setFixedBlock(!data.midiOnly?saved?.fixedBlock:undefined)
      }
      setPreset(factory);change(saved?presetValues(saved,data.parameters):{});load(data);match('');setSnapshot(saved?.state)
      chooseSound(saved?.name??'');setScope('all')
      if(saved?.program!==undefined)setProgram(saved.program)
      namePatch(saved?.name??'')
    })
  }
  const sound=(name:string):StoredPatch=>({name,params,preset,state,midi,fixedBlock,program:selected?.gm?program:undefined})
  const persist=(next:StoredPatch[],label:string)=>{
    if(!selected)return
    if(next.length>64){report('Remove a saved preset before adding another.');return}
    try {
      localStorage.setItem(patchKey(selected),JSON.stringify(next))
      store(next);namePatch(label);chooseSound(label);report('')
    } catch {report('Could not store the preset on this device.')}
  }
  function remember(){
    const name=patchName.trim()
    if(name)persist([sound(name),...local.filter(p=>p.name!==name)],name)
  }
  function showWrapperFile(name:string,rows:WrapperRow[],original?:{number?:number}){
    if(!mounted.current)return
    const target=original&&rows.findIndex(row=>props.insertEffect?
      row.insert!==undefined&&row.insert===props.insertIndex&&row.slot===props.slot:
      row.channel!==undefined&&row.channel===original.number)
    const matched=rows.findIndex(row=>wrapperMatches(row,selected,details))
    const preferred=rows.findIndex(row=>row.state&&row.instrument!==!!props.insertEffect)
    const any=rows.findIndex(row=>row.state)
    const index=[target,matched,preferred,any].find(i=>i!==undefined&&i>=0)??0
    const hint=target===-1?'No saved state for this '+(props.insertEffect?'slot':'channel')+'. Showing all plugins.':undefined
    showWrapped({name,rows,index,hint})
  }
  function readCurrent(){
    const {original}=props
    if(!original)return
    resetAudio()
    void action('Reading original plugin states…',async()=>{
      const {rows,number}=await originalPluginRows(original,channel.id)
      showWrapperFile(original.filename,rows,{number})
    })
  }
  function importWrapper(){
    const file=document.createElement('input')
    file.type='file'
    file.accept='.flp,.fst'
    file.onchange=()=>{
      const source=file.files?.[0]
      if(!source||!mounted.current)return
      resetAudio()
      void action('Reading FL Studio plugin states…',async()=>{
        if(source.size>maxWrapperFile)throw new Error('Choose a project or preset under 128 MiB.')
        showWrapperFile(source.name,await wrapperRows(new Uint8Array(await source.arrayBuffer())))
      })
    }
    file.click()
  }
  function reviewWrapper(row:WrapperRow){
    if(!selected||!details||!wrapped)return
    resetAudio()
    try{
      const patch=wrapperSound(row,selected,details)
      review({unit:selected,patch:{...patch,midi,fixedBlock},standard:true,origin:wrapped.name+' · '+row.position})
    }catch(e){report(formatError(e))}
  }
  function importSound(file:File){
    if(!selected||!details)return
    if(file.size>maxPresetBytes){report('Select an Orion native preset of 1 MiB or less.');return}
    const id=++presetFile.current
    working('Reading preset…')
    void file.arrayBuffer().then(bytes=>{
      if(!mounted.current||id!==presetFile.current)return
      working('')
      if(!file.name.toLowerCase().endsWith('.orionunit')){
        const patch=standardPreset(selected,details,new Uint8Array(bytes),file.name)
        resetAudio()
        review({unit:selected,patch:{...patch,midi,fixedBlock},standard:true})
        return
      }
      const patch=readPreset(selected,new TextDecoder().decode(bytes))
      inspect(selected,patch.preset,patch)
    }).catch(e=>{if(mounted.current){working('');report(formatError(e))}})
  }
  function exportSound(){
    if(!selected)return
    const name=patchName.trim()||shortName(selected).slice(0,80)
    void action('Saving preset…',async()=>{await writeExport(name,'orionunit',serializePreset(selected,sound(name)))})
  }
  function exportPlugin(){
    if(!selected||!details)return
    stop()
    review({unit:selected,patch:sound(patchName.trim()||shortName(selected).slice(0,80)),exporting:true})
  }
  function savePlugin(){
    if(!pending?.exporting||!details)return
    const {unit,patch}=pending
    review(undefined)
    void action('Saving plugin preset…',async()=>{
      const blob=await exportStandard(unit,details,patch)
      if(mounted.current)await writeExport(patch.name,presetExtension(unit)!,blob)
    })
  }
  function compareWith(next:'A'|'B'){
    if(!selected||!details||compare===next)return
    resetAudio()
    side(next);stash({patch:sound(patchName),details,owner:openedOwner})
    // Keep an initial B copy independent of recorded automation on A.
    if(!other){link(undefined);change(values);return}
    const {patch}=other
    setPreset(patch.preset);load(other.details);change(presetValues(patch,other.details.parameters))
    setFixedBlock(patch.fixedBlock)
    setMidi(patch.midi);setProgram(patch.program??0);setSnapshot(patch.state);namePatch(patch.name)
    link(other.owner);chooseSound(patch.name);setScope('all');match('')
  }
  function favorite(unit:Unit) {
    const next=favorites.includes(unit.id)?favorites.filter(id=>id!==unit.id):[...favorites,unit.id]
    star(next)
    try{localStorage.setItem(favoritesKey,JSON.stringify(next))}catch{/* retain for this session */}
  }
  function configure(p:Parameter,value:number){
    const t=bindings.get(p.id)
    if(!t&&value===(changes[p.id]??p.value))return
    resetAudio()
    if(t)props.controls!.change(t,toSlider(p,value),'unit-'+owner+'-'+p.id)
    const next={...changes}
    if(value===p.value&&!state)delete next[p.id]
    else next[p.id]=value
    change(next)
  }
  function toggleControl(p:Parameter) {
    const active=exposed.includes(p.id)
    if(!active&&exposed.length>=128){report('Expose up to 128 parameters per plugin.');return}
    const target=bindings.get(p.id)
    if(target&&[project.links??[],project.automation,...project.alternates?.map(a=>a.automation)??[],
      ...project.patterns.map(p=>p.events??[])]
      .some(rows=>rows.some(row=>matches(target,row)))){
      report('Remove automation and MIDI links before hiding this control.')
      return
    }
    if(linked)props.edit(d=>{
      const patch=props.insertEffect?d.inserts[props.insertIndex!]?.effects[props.slot!]?.native:
        d.channels.find(c=>c.id===channel.id)?.native
      if(!patch||patch.id!==savedPatch?.id||patch.classIndex!==savedPatch.classIndex||patch.state!==savedPatch.state||
        (props.effect&&(patch as NativeFxPatch).instance!==props.effect.instance))return
      const next=(patch.controls??[]).filter(c=>c.id!==p.id)
      if(!active){
        next.push(control(p))
        const raw=values[p.id]??p.value
        const pair=patch.params.find(([id])=>id===p.id)
        if(pair)pair[1]=raw
        else patch.params.push([p.id,raw])
      }
      patch.controls=next
    })
    expose(active?exposed.filter(i=>i!==p.id):[...exposed,p.id])
    report('')
  }
  function mirror(params:UnitPatch['params'],edits:UnitPatch['params']){
    resetAudio()
    const next=Object.fromEntries(params)
    if(bindings.size)for(const [id] of edits) {
      const target=bindings.get(id)
      const row=target&&details?.parameters.find(p=>p.id===id)
      if(!row||!target)continue
      const raw=next[id]??row.value
      if(raw!==values[id])props.controls!.change(target,toSlider(row,raw),'unit-'+owner+'-'+id)
    }
    change(next)
  }
  function linkInstrument(replace=!!channel.native){
    if(!selected||!details||selected.kind!=='instrument'||!props.native)return
    stop()
    try{
      if(routes.outputs.some(row=>!project.inserts[row.insert]||!details.outputs?.[row.bus]))
        throw new Error('Choose an available output and track in Mixer routing.')
      props.native({name:selected.name,id:selected.id,params,preset,state,controls,midi,fixedBlock,program:selected.gm?program:undefined,
        classIndex:selected.classIndex,outputs:routes.outputs.length?routes.outputs:undefined},replace)
      close()
    }catch(e){report(formatError(e))}
  }
  function linkEffect(){
    if(!selected||!details||selected.kind==='instrument'||!props.insertEffect)return
    stop()
    try{
      if(routes.source&&(!details.inputs?.[routes.aux]||
        !sidechainSources(project.inserts)[props.insertIndex??0]?.includes(routes.source)))
        throw new Error('Choose a connected mixer send in Mixer routing or turn off the sidechain.')
      if(routes.outputs.some(o=>!details.outputs?.[o.bus]||
        !project.inserts[props.insertIndex??0]?.sends?.some(s=>s.insert===o.insert&&s.amount===0)))
        throw new Error('Choose a zero-level send for each effect return or clear the returns.')
      props.insertEffect({name:selected.name,id:selected.id,params,preset,state,controls,fixedBlock,classIndex:selected.classIndex,
        outputs:routes.outputs.length?routes.outputs:undefined,
        output:routes.output||undefined,sidechain:routes.source?{bus:routes.aux,insert:routes.source}:undefined,
        instance:props.effect?.instance??uid()})
      close()
    }catch(e){report(formatError(e))}
  }
  function renderTarget(){
    // The current slot must not process the dry audition signal a second time.
    return props.effect?{...props,project:{...project,inserts:project.inserts.map(bus=>({...bus,
      effects:bus.effects.map(fx=>fx?.native?.instance===props.effect!.instance?null:fx)}))}}:props
  }
  function burn(){
    if(!selected||!details)return
    stop()
    void action('Recording plugin MIDI into a new pattern…',async()=>{
      const task=new AbortController()
      midiTask.current=task
      try{
        const created=await burnUnitMidi(renderTarget(),{unit:selected,params,preset,state,source,tail,pitch,midi,
          program:selected.gm?program:undefined},details,destination,task.signal)
        if(!mounted.current)return
        props.edit(p=>{p.patterns.push(created)})
        props.selectChannel(destination)
        props.selectPattern(created.id)
        close()
      }finally{midiTask.current=undefined}
    })
  }
  const make=async()=>{
    if(result)return result
    if(!selected||!details)throw new Error('Open a plugin first.')
    const audio=await renderUnit(renderTarget(),{unit:selected,params,preset,state,source,tail,pitch,midi,fixedBlock,program:selected.gm?program:undefined})
    if(mounted.current)cache(audio)
    return audio
  }
  function audition(dry=false){
    const key=dry?'dry':'wet'
    if(playing===key){stop();return}
    stop()
    void action(result?'Preparing audio…':'Rendering through the plugin…',async()=>{
      const ctx=context.current??=new AudioContext({latencyHint:'interactive'})
      await ctx.resume()
      const audio=await make()
      if(!mounted.current)return
      const buffer=await ctx.decodeAudioData(dry&&audio.dry?audio.dry.slice().buffer:audio.wav.slice(0))
      if(!mounted.current)return
      const node=ctx.createBufferSource()
      const gain=ctx.createGain()
      gain.gain.value=.72
      node.buffer=buffer
      node.connect(gain).connect(ctx.destination)
      voice.current=node
      const start=ctx.currentTime
      const paint=()=>{
        if(cursor.current){
          cursor.current.style.display='block'
          cursor.current.style.left=100*clamp((ctx.currentTime-start)/buffer.duration,0,1)+'%'
        }
        frame.current=requestAnimationFrame(paint)
      }
      play(key)
      node.onended=()=>{if(voice.current===node)stop()}
      node.start()
      paint()
    })
  }
  function apply(mode:'sample'|'new'|'save') {
    if(!selected)return
    stop()
    void action(result?'Preparing WAV…':'Rendering through the plugin…',async()=>{
      const audio=await make()
      if(!mounted.current)return
      const label=(selected.gm?programs[program]:shortName(selected))+' - '+
        (source==='test'?noteName(pitch):source==='pattern'?pattern.name:channel.name)
      const name=label.slice(0,150)
      const blob=new Blob([audio.wav],{type:'audio/wav'})
      if(mode==='save'){await writeExport(name,'wav',blob);return}
      if(!audio.peak)throw new Error('The render is silent. Check the source, instrument and preset.')
      if(project.channels.length>=512||mode==='new'&&project.patterns.length>=1024)
        throw new Error('This project has reached its channel or pattern limit.')
      const sample=await dataUrl(blob)
      if(!mounted.current)return
      if(new Blob([JSON.stringify(project)]).size+sample.length+32768>maxFile)
        throw new Error('This render would exceed the project size limit. Use Save WAV instead.')
      const id=uid(), patternId=mode==='new'?uid():undefined
      const {duration,peaks}=audio
      props.edit(p=>addUnitRender(p,{sample,duration,peaks},name,id,patternId))
      props.selectChannel(id)
      if(patternId)props.selectPattern(patternId)
      close()
    })
  }
  const rows=details?.parameters.filter(p=>(scope==='all'||(scope==='changed'?
    (values[p.id]??p.value)!==p.value:exposed.includes(p.id)))&&p.name.toLowerCase().includes(paramQuery.toLowerCase().trim()))??[]
  const chosenIndex=local.findIndex(p=>p.name===chosen)
  const presetId=chosenIndex===-1?String(preset??-1):'s'+chosenIndex
  function choosePreset(v:string){
    if(!selected)return
    if(v.startsWith('s')){const saved=local[Number(v.slice(1))]!;inspect(selected,saved.preset,saved)}
    else inspect(selected,v==='-1'?undefined:Number(v))
  }
  function browsePreset(delta:number){
    const ids=['-1',...details!.presets.map(p=>String(p.id)),...local.map((_,i)=>'s'+i)]
    choosePreset(ids[(Math.max(ids.indexOf(presetId),0)+delta+ids.length)%ids.length]!)
  }
  const canMap=!!(props.controls&&selected&&details&&!details.midiOnly&&
    (props.insertEffect?selected.kind!=='instrument':props.native&&selected.kind==='instrument'))
  const transport=props.transport
  const destinationName=props.insertIndex===undefined?'Channel · '+channel.name:
    (project.inserts[props.insertIndex]?.name??'Mixer')+' · Slot '+((props.slot??0)+1)
  return <UnitFrame close={close} scan={scan} busy={!!busy} pending={!!pending} cancelReview={()=>review(undefined)}
    focused={props.focused} onBlocked={props.onBlocked} collapse={stop}
    title={(monitoring?(selected?.kind==='instrument'?'Live monitor · ':'Effect editor · '):sampling?'Capture · ':'')+destinationName}>
    {active=><>
      <div className="dw-unit-body" inert={!!busy}>
        <aside className="dw-unit-catalog" inert={!!pending}>
          <label className="dw-unit-search"><Search size={13}/><input type="search" aria-label="Find native plugins" placeholder="Find a plugin" value={query} onChange={e=>search(e.target.value)}/></label>
          <div className="dw-unit-modes">
            {formats.map(f=><Tool key={f} title={f==='All'?'All formats':f+' plugins'} active={format===f}
              onClick={()=>setFormat(f)}>{f}</Tool>)}
          </div>
          <div className="dw-unit-modes">
            {(['all','instrument','effect'] as const).map(key=><Tool key={key} title={key==='all'?'All units':types[key]+'s'} active={kind===key} onClick={()=>filter(key)}>{key==='all'?'All':types[key]+'s'}</Tool>)}
            <Tool title="Favorites" active={favoritesOnly} onClick={()=>toggle(!favoritesOnly)}><Star size={12}/></Tool>
          </div>
          <div className="dw-unit-list">
            {units.map(u=><div key={u.id} className={selected?.id===u.id?'selected':''}>
              <button title={u.name} aria-label={u.name} onClick={()=>{if(selected?.id!==u.id)choose(u)}} onDoubleClick={()=>open(u)}>
                {u.kind==='instrument'?<KeyboardMusic size={14}/>:<SlidersHorizontal size={13}/>}
                <span>{shortName(u)}<small>{formatName(u)} · {u.name.includes(': ')?u.name.split(': ')[0]:types[u.kind]}</small></span>
              </button>
              <button title={'Favorite '+u.name} aria-pressed={favorites.includes(u.id)} onClick={()=>favorite(u)}><Star size={11}/></button>
            </div>)}
            {!busy&&!units.length&&<p>No matching plugins</p>}
          </div>
          <div className="dw-unit-count">
            <span title={units.length+' of '+catalog.length+' installed'}>
              {units.length}{props.original?' / '+catalog.length:' of '+catalog.length+' installed'}
            </span>
            {props.original&&<Tool title="Read plugin states from the current FLP" onClick={readCurrent} disabled={sampling||monitoring}>Current FLP</Tool>}
            <Tool title="Read FLP or FST plugin states" onClick={importWrapper} disabled={sampling||monitoring}>FLP / FST</Tool>
          </div>
        </aside>
        <div className="dw-unit-editor">
          {pending?.replacing?<div className="dw-unit-empty dw-unit-review" role="alertdialog" aria-label="Replace channel instrument">
            <b>Replace the instrument on “{channel.name}”?</b>
            <p><strong>{pending.unit.name}</strong> will replace this channel’s sound and instrument controls.
              Notes and mixer routing stay on the channel. Links to unavailable controls will be removed.</p>
            <div className="dw-actions">
              <button onClick={()=>review(undefined)}>Cancel</button>
              <button onClick={()=>{review(undefined);linkInstrument(true)}}>Replace instrument</button>
            </div>
          </div>:pending?.exporting?<div className="dw-unit-empty dw-unit-review" role="alertdialog" aria-label="Export external plugin state">
            <b>Save a .{presetExtension(pending.unit)} preset?</b>
            <p><strong>{pending.unit.name}</strong> will open in a separate process to capture its current settings.
              The preset may include private file paths, embedded samples or references to external content.</p>
            <p>Orion routing, MIDI settings and automation stay in your project.</p>
            <div className="dw-actions">
              <button onClick={()=>review(undefined)}>Cancel</button>
              <button onClick={savePlugin}>Save plugin preset</button>
            </div>
          </div>:pending?<div className="dw-unit-empty dw-unit-review" role="alertdialog" aria-label="Restore external plugin state">
            <b>Restore external plugin state?</b>
            {pending.origin&&<p>{pending.origin} · {Math.ceil(nativeStateBytes(pending.patch.state!)/1024)} KiB</p>}
            <p>{pending.standard?'The preset “'+pending.patch.name+'”':'This snapshot'} will pass data to <strong>{pending.unit.name}</strong>. It may contain file paths, embedded samples or links to external content.</p>
            <p>Only restore a snapshot if you trust the source and this plugin.{!pending.standard&&' Choose Controls only to skip the snapshot and load exposed parameters.'}</p>
            <div className="dw-actions">
              <button onClick={()=>review(undefined)}>Cancel</button>
              {!pending.standard&&<button onClick={()=>readPatch(pending.unit,pending.patch.preset,{...pending.patch,state:undefined})}>Controls only</button>}
              <button onClick={()=>readPatch(pending.unit,pending.patch.preset,pending.patch,pending.owner,pending.standard)}>Restore snapshot</button>
            </div>
          </div>:<>
          {wrapped&&!sampling&&!monitoring&&<WrapperPanel file={wrapped} unit={selected} details={details} effect={!!props.insertEffect}
            close={()=>showWrapped(undefined)} select={index=>showWrapped({...wrapped,index})} review={reviewWrapper}
            find={row=>{
              if(row.family!=='VST3'&&row.family!=='CLAP')return
              toggle(false);filter('all');selectFormat(row.family)
              const query=row.name.toLowerCase()
              const matches=catalog.filter(u=>u.format===row.family&&u.name.toLowerCase().includes(query))
              search(matches.length?row.name:'')
              if(matches.length===1)choose(matches[0]!)
              else {
                resetAudio();select(undefined);load(undefined)
                if(!catalog.some(u=>u.format===row.family))
                  report('No '+row.family+' plugins found. Rescan after installing the matching plugin.')
              }
            }}/>}
          {selected&&<div className="dw-unit-title">
            <div><b title={selected.name}>{selected.name}</b><small>{details?.midiOnly?'MIDI processor':types[selected.kind]} · {formatName(selected)} · v{selected.version}</small></div>
            {details&&selected.kind==='instrument'&&!sampling&&<Tool title="Monitor live instrument" active={monitoring}
              onClick={()=>{stop();report('');monitor(!monitoring)}}>
              <AudioLines size={13}/>{monitoring?'Stop monitor':'Monitor'}
            </Tool>}
            {details&&selected.kind!=='instrument'&&<Tool title="Open effect editor session" active={monitoring}
              onClick={()=>{stop();report('');monitor(!monitoring)}}>
              <SlidersHorizontal size={13}/>{monitoring?'Done':'Edit effect'}
            </Tool>}
            {details&&selected.kind==='instrument'&&props.capture&&
              <Tool title="Capture instrument" active={sampling} onClick={()=>{stop();monitor(false);multisample(!sampling)}}>
                <KeyboardMusic size={13}/>{sampling?'Render':'Capture instrument'}
              </Tool>}
            {!details?<button className="dw-unit-open" onClick={()=>open(selected)}>{selected.id===savedPatch?.id?(props.insertEffect?'Load effect':'Load instrument'):selected.format?'Open plugin':'Open unit'} <ChevronRight size={13}/></button>:
              <Tool title="Reset plugin" onClick={()=>{setProgram(0);inspect(selected)}}><RotateCcw size={13}/> Reset</Tool>}
          </div>}
          {!details||!selected?<div className="dw-unit-empty">
            <AudioLines size={43} strokeWidth={1.3}/>
            <b>{selected?'Open a plugin to set its controls':'Installed instruments and effects'}</b>
            <p>{props.insertEffect?'Open an installed effect, then choose Use effect to activate this mixer slot. Other native slots remain unchanged.':
              selected&&selected.id===savedPatch?.id?'Load this channel’s saved controls, then choose Use instrument to enable it for this session.':
              'Use a native instrument in the channel rack, monitor MIDI live or render sounds and effects to a stereo WAV.'}</p>
            <p>Only open plugins you trust. VST3 and CLAP roles appear after opening. Each plugin runs in a separate process.</p>
          </div>:<>
            {details.classes&&details.classes.length>1&&<label className="dw-unit-program">Plugin class
              <select aria-label="Plugin class" value={selected.classIndex??0} onChange={e=>inspect({...selected,classIndex:+e.target.value})}>
                {details.classes.map(item=><option key={item.id} value={item.id}>{item.name}</option>)}
              </select>
            </label>}
            {!sampling&&!monitoring&&<div className="dw-unit-controls">
              <div className="dw-unit-pages">
                {(['controls','setup','presets'] as const).map(tab=>
                  <Tool key={tab} title={'Wrapper '+tab} active={tab===section} onClick={()=>page(tab)}>
                    {tab==='controls'?'Controls':tab==='setup'?'Settings':'My presets'}
                  </Tool>)}
              </div>
              <div className="dw-unit-pages">
                {(['A','B'] as const).map(tag=>
                  <Tool key={tag} title={'Compare sound '+tag} active={compare===tag} onClick={()=>compareWith(tag)}>{tag}</Tool>)}
                <Tool title="Copy current settings to other sound" onClick={()=>stash({patch:sound(patchName),details})}>
                  {compare==='A'?'A → B':'B → A'}
                </Tool>
              </div>
            </div>}
            {!sampling&&!monitoring&&section==='controls'&&<div className="dw-unit-routing">
              <label>Source
                <select aria-label="Render source" value={source} onChange={e=>{resetAudio();input(e.target.value as UnitInput)}}>
                  <option value="channel">Channel · {channel.name}</option>
                  <option value="pattern">Pattern · {pattern.name}</option>
                  {selected.kind!=='instrument'&&!details.midiOnly&&sample&&<option value="sample">Sample region · {channel.name}</option>}
                  <option value="test">Test note</option>
                </select>
              </label>
              {source==='test'&&<label>Pitch
                <select aria-label="Test note pitch" value={pitch} onChange={e=>{resetAudio();setPitch(Number(e.target.value))}}>
                  {Array.from({length:128},(_,i)=><option key={i} value={i}>{noteName(i)}</option>)}
                </select>
              </label>}
              <label>Tail
                <select aria-label="Render tail" value={tail} onChange={e=>{resetAudio();setTail(Number(e.target.value))}}>
                  {[0,.5,1,2,4,8,16].map(t=><option key={t} value={t}>{t?t+' s':'Cut'}</option>)}
                </select>
              </label>
            </div>}
            <div className="dw-unit-patch">
              <Tool title="Previous native preset" disabled={!details.presets.length&&!local.length} onClick={()=>browsePreset(-1)}>
                <ChevronLeft size={12}/>
              </Tool>
              <select aria-label={selected.format?'Plugin preset':'Audio Unit preset'} value={presetId} onChange={e=>choosePreset(e.target.value)}>
                <option value={-1}>Default settings</option>
                {!!details.presets.length&&<optgroup label="Factory">{details.presets.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</optgroup>}
                {!!local.length&&<optgroup label="My presets">{local.map((p,i)=><option key={i} value={'s'+i}>{p.name}</option>)}</optgroup>}
              </select>
              <Tool title="Next native preset" disabled={!details.presets.length&&!local.length} onClick={()=>browsePreset(1)}>
                <ChevronRight size={12}/>
              </Tool>
              {props.native&&!props.insertEffect&&!sampling&&selected.kind==='instrument'&&
                <button className="dw-unit-open" title="Keep this instrument and its settings in the channel rack"
                  onClick={()=>linkInstrument()}>{channel.native?'Use instrument':'Add instrument'}</button>}
              {channel.native&&props.native&&!props.insertEffect&&!sampling&&selected.kind==='instrument'&&
                <Tool title="Add as new channel" onClick={()=>linkInstrument(false)}>Add as new</Tool>}
              {!channel.native&&props.native&&!props.insertEffect&&!sampling&&!monitoring&&selected.kind==='instrument'&&
                <Tool title="Replace channel instrument" onClick={()=>{
                  stop();review({unit:selected,patch:sound(patchName),replacing:true})
                }}>Replace channel</Tool>}
              {props.insertEffect&&selected.kind!=='instrument'&&!details.midiOnly&&
                <button className="dw-unit-open" title="Enable this effect and save its settings"
                  onClick={linkEffect}>Use effect</button>}
            </div>
            {!sampling&&!monitoring&&section==='setup'&&<UnitSetup unit={selected} details={details}
              session={linked?(props.effect?'fx:'+props.effect.instance:'ch:'+channel.id):undefined}
              fixedBlock={fixedBlock} setBlock={n=>{resetAudio();setFixedBlock(n)}}
              midi={midi} configure={next=>{resetAudio();setMidi(next)}}/>}
            {!sampling&&!monitoring&&section==='presets'&&<UnitPresets saved={local} name={patchName} state={!!state}
              standard={presetExtension(selected)} exportPlugin={exportPlugin}
              setName={namePatch} save={remember} load={p=>inspect(selected,p.preset,p)}
              remove={p=>persist(local.filter(item=>item!==p),chosen===p.name?'':chosen)}
              importFile={importSound} exportFile={exportSound}/>}
            {!sampling&&!monitoring&&!details.midiOnly&&(props.insertEffect?selected.kind!=='instrument':selected.kind==='instrument')&&
              <UnitRoutes instrument={selected.kind==='instrument'} details={details} inserts={project.inserts}
                insert={props.insertIndex??channel.insert} routes={routes} set={route}/>}
            {state&&<div className="dw-unit-snapshot">
              <span>Plugin state · {Math.ceil(nativeStateBytes(state)/1024)} KiB · May contain private paths or samples</span>
              <button onClick={()=>{resetAudio();monitor(false);setSnapshot(undefined)}}>Remove</button>
            </div>}
            {selected.gm&&<label className="dw-unit-program">General MIDI
              <select aria-label="General MIDI program" value={program} onChange={e=>{resetAudio();setProgram(+e.target.value)}}>
                {programs.map((name,i)=><option value={i} key={i}>{String(i+1).padStart(3,'0')} · {name}</option>)}
              </select>
            </label>}
            {sampling&&props.capture?<UnitCapturePanel unit={selected} patch={{params,program,preset,state,midi,fixedBlock}} project={project}
              key={JSON.stringify([selected.id,selected.classIndex,program,preset,params,midi,fixedBlock])}
              capture={font=>{props.capture!(font);close()}}
              name={selected.gm?programs[program]!:patchName.trim()||details.presets.find(p=>p.id===preset)?.name||shortName(selected)}/>:<>
            {details.parameters.length>1&&<div className="dw-unit-controls">
              <label className="dw-unit-search"><Search size={12}/><input value={paramQuery} onChange={e=>match(e.target.value)}
                placeholder={'Filter '+details.parameters.length+' parameters'} aria-label="Find parameters"/></label>
              <div className="dw-unit-pages">
                <Tool title="All parameters" active={scope==='all'} onClick={()=>setScope('all')}>All</Tool>
                <Tool title="Changed parameters" active={scope==='changed'} onClick={()=>setScope('changed')}>Changed</Tool>
                {canMap&&<Tool title="Exposed controls" active={scope==='exposed'} onClick={()=>setScope('exposed')}>Exposed</Tool>}
              </div>
            </div>}
            {canMap&&!!details.parameters.length&&<div className="dw-unit-map-help">
              <Waypoints size={12}/>
              <span>{!parameters.length?'Expose parameters for automation and MIDI learn.':
                bindings.size?'Right-click a linked control for automation or MIDI learn.':
                'Apply the plugin to make exposed controls available.'}</span>
              {!!bindings.size&&transport&&<>
                <Tool title={transport.playing?'Stop project':'Play project'} active={transport.playing}
                  onClick={transport.playing?transport.stop:transport.play}>
                  {transport.playing?<Square size={11}/>:<Play size={11}/>}
                </Tool>
                <Tool title="Record automation" active={transport.recording} onClick={transport.record}>REC</Tool>
              </>}
            </div>}
            <div className="dw-unit-params">
              {rows.map(p=>{
                const t=bindings.get(p.id)
                const draw=(value:number)=><ParameterRow p={p} value={value} set={v=>configure(p,v)}
                  expose={canMap?()=>toggleControl(p):undefined} exposed={exposed.includes(p.id)}
                  menu={t?event=>props.controls!.menu(event,t):undefined}/>
                const base=values[p.id]??p.value
                const lane=t&&(props.controls?.project??project).automation.find(a=>matches(t,a))
                return <Fragment key={p.id}>{t&&lane?mixerLevel(toSlider(p,base),lane,props.controls!,
                  v=>draw(nativeRaw(control(p),v))):draw(base)}</Fragment>
              })}
              {!rows.length&&<p>{paramQuery||scope!=='all'?'No matching parameters':'This plugin has no writable global parameters.'}</p>}
            </div>
            {monitoring?<UnitLivePanel active={active} unit={selected} bpm={project.bpm} parameters={details.parameters}
              capture={snapshot=>{resetAudio();setSnapshot(snapshot)}}
              mirror={mirror}
              patch={{params,preset,state,midi,fixedBlock,program:selected.gm?program:undefined}} failed={e=>{monitor(false);report(formatError(e))}}/>:<>
            {details.midiOutput&&<div className="dw-unit-midi">
              <label>Notes to
                <select aria-label="MIDI output channel" value={destination} onChange={e=>sendTo(e.target.value)}>
                  {project.channels.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              </label>
              <button className="dw-unit-open" title="Burn plugin output into a new pattern" onClick={burn}>Burn MIDI</button>
            </div>}
            {!details.midiOnly&&<><div className={'dw-unit-meter'+(result?'':' blank')}>
              {result?<><Wave peaks={result.peaks}/><div ref={cursor}/><span>{result.duration.toFixed(2)} s · {result.peak?(20*Math.log10(result.peak)).toFixed(1)+' dBFS':'Silent'}{result.peak>=.99996?' · Peak at full scale':''}</span></>:<span>44.1 kHz · Stereo · 16-bit PCM</span>}
            </div>
            <div className="dw-actions">
              <button onClick={()=>audition()}>{playing==='wet'?<Square size={11}/>:<Play size={11}/>}{playing==='wet'?'Stop':'Audition'}</button>
              {result?.dry&&<button onClick={()=>audition(true)}>{playing==='dry'?'Stop':'Dry'}</button>}
              <button onClick={()=>apply('save')}><Download size={12}/> Save WAV</button>
              <button title="Add a playable sample channel" onClick={()=>apply('sample')}>Add sample</button>
              <button title="Add the rendered sample and a new pattern" onClick={()=>apply('new')}>New pattern</button>
            </div></>}
            </>}
            </>}
          </>}
          </>}
        </div>
      </div>
      <div className={'dw-unit-status'+(error?' error':'')} role="status">{error||busy||(monitoring?
        'Capture state may include private file paths or samples. Review before sharing.':
        sampling?'Capture · Record the selected instrument as a playable sample bank':
        bindings.size?'Linked controls update the project. Apply the plugin to save other changes.':
        canMap?'Apply the plugin to keep these settings in your project.':
        'Offline · Changes apply on the next render')}</div>
    </>}
  </UnitFrame>
}
