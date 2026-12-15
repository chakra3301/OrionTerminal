import { useEffect, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight, CircleHelp, FolderOpen, RotateCcw } from 'lucide-react'
import { chTarget, matches } from './automation'
import { mixerLevel, type MixerControls } from './MixerLevel'
import { Knob, Tool, usePopup } from './controls'
import { currentKeys, loadKeys, loadKeysFolder } from './keysBank'
import { defaultKeys, keyBanks, keyNames, keysBank, keysUnits } from './keysSettings'
import { keysDecay, keysLfo, keysRelease } from './keysStrip'
import type { Automation, Channel } from './model'
import type { Edit } from './project'
import './keys.css'

const labels=['Decay','Release','Hardness','Vel → Hard','Muffle','Vel → Muff','Sens','Stereo','Tune','Detune','Stretch','Treble','Pan','LFO','Overdrive']
const dials=[0,1,14,13,3,4,null,8,12,7,11,10,5,2,6,9]
function caption(i:number,x:number) {
  if(i===8)return keysUnits(i,x)+' ct'
  if(i===9)return +(50*x*x).toFixed(1)+' ct'
  if(i===10)return +(100*x-50).toFixed(1)+' ct'
  if(i===13)return +keysLfo(x).toFixed(2)+' Hz'
  if(i===11)return +(24*x-12).toFixed(1)+' dB'
  if(i===12)return x===.5?'Off':(x<.5?'Pan ':'Trem ')+Math.round(Math.abs(x*200-100))+'%'
  if(i===0||i===1){
    const time=i?keysRelease(x):keysDecay(x)
    return !Number.isFinite(time)?'Sustain':time>=1?+time.toFixed(2)+' s':Math.round(time*1000)+' ms'
  }
  return Math.round([2,3,5].includes(i)?200*x-100:x*100)+'%'
}

interface Props {
  channel:Channel;controls:MixerControls;lanes:Automation[];edit:Edit;preview:(c:Channel)=>void
}

export function KeysPanel({channel:c,controls,lanes,edit,preview}:Props){
  const patch=c.piano??defaultKeys()
  const id=keysBank(patch.name)
  const [bank,setBank]=useState(()=>currentKeys(id))
  const [loading,busy]=useState(!bank)
  const input=useRef<HTMLInputElement>(null)
  const {message}=usePopup()
  const active=useRef(id)
  active.current=id
  useEffect(()=>{
    let current=true
    busy(true)
    setBank(currentKeys(id))
    loadKeys(id).then(result=>{if(current){setBank(result);busy(false)}})
    return ()=>{current=false}
  },[id])
  const initial=defaultKeys(id)
  const choose=(name:string)=>{
    const piano=defaultKeys(name)
    edit(p=>{
      const ch=p.channels.find(ch=>ch.id===c.id)
      if(ch?.voice==='flkeys')ch.piano=piano
    })
    preview({...c,piano})
  }
  const source=async(files:File[])=>{
    if(!files.length)return
    busy(true)
    try{
      const loaded=await loadKeysFolder(files,id)
      if(active.current===id){setBank(loaded);preview(c)}
    }catch(err){message('Sample set unavailable',err instanceof Error?err.message:String(err))}
    finally{if(active.current===id)busy(false)}
  }
  const index=keyBanks.indexOf(id)
  const step=(d:number)=>choose(keyBanks[(index+d+keyBanks.length)%keyBanks.length]!)
  const info=bank?bank.zones.length+' samples · '+bank.layers+' velocity '+(bank.layers===1?'layer':'layers')+' · '+bank.rate/1000+' kHz':
    loading?'Loading samples…':'Orion synthesis'
  return <section className="dw-flkeys" aria-label="FL Keys">
    <div className="dw-flkeys-bar">
      <b>FL KEYS</b>
      <Tool title="Previous instrument" onClick={()=>step(-1)}><ChevronLeft size={14}/></Tool>
      <select aria-label="FL Keys instrument" value={id} onChange={e=>choose(e.target.value)}>
        {index<0&&<option value={id}>{id}</option>}
        {keyBanks.map(n=><option key={n}>{n}</option>)}
      </select>
      <Tool title="Next instrument" onClick={()=>step(1)}><ChevronRight size={14}/></Tool>
      <Tool title="Sample set information" onClick={()=>message(patch.name,info+'. '+(bank?
        'Orion plays your local samples. They stay on this device.':
        'Orion plays a synthesized instrument. Load a Wavtables folder to use your own samples.'))}>
        <CircleHelp size={14}/>
      </Tool>
    </div>
    <div className="dw-flkeys-grid">
      {['Environment','Misc','Velocity','Tuning'].map(label=><b key={label}>{label}</b>)}
      {dials.map(i=>{
        if(i===null)return <span key="spacer" className="dw-flkeys-trace" aria-hidden="true"/>
        const t={insert:c.insert,target:chTarget(c.id,`piano${i}`)}
        return <label key={i}>
          {mixerLevel(patch.values[i]!,lanes.find(a=>matches(a,t)),controls,x=><>
            <Knob title={'FL Keys '+keyNames[i]} size={38} value={x} reset={initial.values[i]}
              step={i===8?.005:.001} display={value=>caption(i,value)}
              set={(v,g)=>controls.change(t,v,g)} menu={e=>controls.menu(e,t)}/>
            <span>{labels[i]}</span><output>{caption(i,x)}</output>
          </>)}
        </label>
      })}
    </div>
    <div className="dw-flkeys-foot">
      <i data-loaded={!!bank}/><span>{info}</span>
      <input ref={input} type="file" multiple hidden {...{webkitdirectory:''}} onChange={e=>{
        void source(Array.from(e.currentTarget.files??[]))
        e.currentTarget.value=''
      }}/>
      <Tool title="Load local Wavtables folder" disabled={loading||index<0} onClick={()=>input.current?.click()}>
        <FolderOpen size={13}/> Load samples
      </Tool>
      <Tool title="Reset FL Keys controls" onClick={()=>choose(id)}><RotateCcw size={13}/></Tool>
    </div>
  </section>
}
