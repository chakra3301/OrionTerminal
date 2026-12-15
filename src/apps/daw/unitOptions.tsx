import { useEffect, useRef, useState } from 'react'
import { Download, FolderOpen, Trash2 } from 'lucide-react'
import { Tool } from './controls'
import type { Unit, UnitDetails } from './unit'
import type { StoredPatch } from './unitPresets'
import { defaultNativeMidi, nativeBlockSizes, type NativeMidi } from './unitNative'
import { nativePerformance } from './unitPerformance'

function Performance({session}:{session:string}){
  const [stats,report]=useState(()=>nativePerformance(session))
  useEffect(()=>{
    const update=()=>report(nativePerformance(session))
    update()
    const timer=setInterval(update,400)
    return ()=>clearInterval(timer)
  },[session])
  if(!stats.streams)return null
  return <div className="dw-unit-facts" title={'Time per block includes plugin processing, transfer and scheduling. Longest round trip '+stats.peak.toFixed(1)+' ms.'}>
    <b>{stats.bypassed?'Bypassed':'Playback'}</b>
    <span>{stats.mean.toFixed(1)} ms round trip</span>
    <span>{Math.round(100*stats.load)}% of block</span>
    <span className={stats.late?'dw-unit-warning':''}>{stats.late} late</span>
    <span>{stats.latency} samples latency</span>
  </div>
}

type SetupProps={
  unit:Unit;details:UnitDetails;midi?:NativeMidi;configure:(values:NativeMidi)=>void
  session?:string
  fixedBlock?:number;setBlock:(n?:number)=>void
}
export function UnitSetup({unit,details,midi=defaultNativeMidi,configure,fixedBlock,setBlock,session}:SetupProps){
  const edit=(value:Partial<NativeMidi>)=>configure({...midi,...value})
  return <section className="dw-unit-options" aria-label="Wrapper settings">
    <div className="dw-unit-facts">
      <b>Isolated host</b>
      {details.precision===64&&<span title="The plugin requires float64. Orion converts audio at the plugin boundary.">64-bit DSP</span>}
      <span>{details.inputs?.length??0} in</span>
      <span>{details.outputs?.length??1} out</span>
      <span>{details.parameters.length} {details.parameters.length===1?'control':'controls'}</span>
      {!!details.latency&&<span title="Reported when opening the plugin. Mixer playback checks again after initialization.">
        Latency · {details.latency} samples</span>}
    </div>
    {session&&<Performance session={session}/>}
    {unit.format&&!details.midiOnly&&<div className="dw-unit-switches">
      <label>Processing buffer
        <select aria-label="Processing buffer" value={fixedBlock??0} onChange={e=>setBlock(+e.target.value||undefined)}>
          <option value={0}>Automatic</option>
          {nativeBlockSizes.map(size=><option key={size} value={size}>{size} samples</option>)}
        </select>
      </label>
      <span>{fixedBlock?'Adds '+fixedBlock+' samples of latency.':'Try a fixed size if the plugin crackles.'}
        {details.midiOutput?' MIDI burn stays automatic.':''}</span>
    </div>}
    {unit.kind==='instrument'?<>
      <div className="dw-unit-switches">
        <label>MIDI channel
          <select aria-label="Plugin MIDI channel" value={midi.channel} onChange={e=>edit({channel:+e.target.value})}>
            <option value={-1}>Note color</option>
            {Array.from({length:16},(_,i)=><option key={i} value={i}>{i+1}</option>)}
          </select>
        </label>
        <label><input type="checkbox" checked={midi.release} onChange={e=>edit({release:e.target.checked})}/>Release velocity</label>
        <label><input type="checkbox" checked={midi.pressure} onChange={e=>edit({pressure:e.target.checked})}/>Mod X to pressure</label>
        <label><input type="checkbox" checked={midi.sendRange} onChange={e=>edit({sendRange:e.target.checked})}/>Send bend range</label>
      </div>
      <small>{midi.channel===-1?'Piano roll colors select channels 1–16. Live MIDI keeps its incoming channel.':
        'Project notes use the selected MIDI channel. Pressure requires a compatible instrument.'}</small>
    </>:<small>Open the editor session to use the plugin window. Changes to a linked control can be automated during playback.</small>}
  </section>
}

type LibraryProps={
  saved:StoredPatch[];name:string;state:boolean;setName:(value:string)=>void;save:()=>void
  load:(p:StoredPatch)=>void;remove:(p:StoredPatch)=>void;importFile:(file:File)=>void;exportFile:()=>void
  standard?:string;exportPlugin:()=>void
}
export function UnitPresets({saved,name,state,setName,save,load,remove,importFile,exportFile,standard,exportPlugin}:LibraryProps){
  const file=useRef<HTMLInputElement>(null)
  const [deleting,ask]=useState<StoredPatch>()
  return <section className="dw-unit-options" aria-label="My presets">
    <div className="dw-unit-files">
      <input placeholder="Preset name" value={name} maxLength={80} aria-label="Preset name" onChange={e=>setName(e.target.value)}/>
      <Tool title="Save preset on this device" onClick={save} disabled={!name.trim()}>
        {saved.some(p=>p.name===name.trim())?'Update':'Save preset'}
      </Tool>
      <input ref={file} hidden type="file" accept={standard?'.orionunit,.'+standard:'.orionunit'} onChange={e=>{
        const selected=e.currentTarget.files?.[0]
        e.currentTarget.value=''
        if(selected)importFile(selected)
      }}/>
      <Tool title="Open native preset" onClick={()=>file.current?.click()}><FolderOpen size={12}/> Open</Tool>
      <Tool title="Export native preset" onClick={exportFile}><Download size={12}/> Orion</Tool>
      {standard&&<Tool title={'Export .'+standard} onClick={exportPlugin}><Download size={12}/> {standard==='vstpreset'?'VST3':'AU'}</Tool>}
    </div>
    {state&&<small className="dw-unit-warning">This preset includes external state. It may contain private file paths or samples.</small>}
    {!!saved.length?<div className="dw-unit-presets">{saved.map(p=><div key={p.name}>
      <button aria-label={'Load '+p.name} title={'Load '+p.name} onClick={()=>load(p)}>{p.name}</button>
      <span>{p.state?'Snapshot':p.params.length+' controls'}</span>
      {deleting===p?<><button onClick={()=>ask(undefined)}>Cancel</button>
        <button onClick={()=>{remove(p);ask(undefined)}}>Delete</button></>:
        <Tool title={'Delete '+p.name} onClick={()=>ask(p)}><Trash2 size={11}/></Tool>}
    </div>)}</div>:<small>Open or save .orionunit{standard?' and .'+standard:''} presets for this plugin.</small>}
  </section>
}
