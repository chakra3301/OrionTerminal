import { useState, useSyncExternalStore } from 'react'
import { Play, RefreshCw, Send } from 'lucide-react'
import { Knob } from './controls'
import { clamp, type Channel } from './model'
import type { Edit } from './project'
import { defaultMidiOut, isWide, type MidiControl, type MidiOutPatch } from './midiOutSettings'
import { listMidiDevices, midiDevices } from './midiOutDevices'
import {
  connectMidiOut, disconnectMidiOut, midiOutDevice, midiOutDial, midiOutError, midiOutPatch,
  midiOutPending, midiOutStop, midiOutVersion, watchMidiOutputs,
} from './midiOut'
import './midiOut.css'

type Props={channel:Channel;edit:Edit;preview:(pitch:number)=>void}
const nine=Array.from({length:9},(_,i)=>i)
const count=(n:number)=>Array.from({length:n},(_,i)=>i)
const presets=[1,7,10,11,71,74,73,72,91]
const captions=['Mod','Volume','Pan','Expr','Res','Cutoff','Attack','Release','Reverb']
const number=(v:string,max:number)=>clamp(Math.round(Number(v)||0),0,max)
const hint='Scan and connect a device for this session. Record its audio before export.'
const label=(c:MidiControl)=>c.short||c.name||((c.kind??'cc').toUpperCase()+' '+c.cc)

export function MidiOutPanel({channel,edit,preview}:Props){
  const [list,refresh]=useState(midiDevices)
  const [selected,choose]=useState('')
  const [busy,wait]=useState(false)
  const [notice,show]=useState('')
  const [index,pick]=useState(0)
  useSyncExternalStore(watchMidiOutputs,midiOutVersion)
  const patch=channel.midiOut??defaultMidiOut()
  const {port}=patch,page=patch.page??0
  const device=midiOutDevice(port),pending=midiOutPending(port)
  const available=list.some(d=>d.id===selected)
  const error=notice||midiOutError(port)
  const control=(i:number)=>{
    const slot=page*9+i
    return patch.cc?.find((c,k)=>(c.slot??k)===slot)??{
      slot,cc:page?slot:presets[i]!,value:0,disabled:true,kind:'cc' as const,name:page?'CC '+slot:captions[i],
    }
  }
  const active:MidiControl=control(index)
  const set=(values:Partial<MidiOutPatch>,group?:string)=>edit(d=>{
    const current=d.channels.find(c=>c.id===channel.id)
    if(current?.voice==='midiout')current.midiOut={...patch,...values}
  },group)
  const change=(i:number,values:Partial<MidiControl>,group?:string,send=false)=>{
    const slot=page*9+i
    const cc=(patch.cc??[]).map((c,k)=>({...c,slot:c.slot??k})).filter(c=>c.slot!==slot)
    const fresh={...control(i),...values,slot}
    cc.push(fresh)
    cc.sort((a,b)=>a.slot-b.slot)
    set({cc},group)
    if(send&&!fresh.disabled)midiOutDial({...channel,midiOut:{...patch,cc}},fresh)
  }
  async function run(action:()=>Promise<void>){
    wait(true)
    show('')
    try{await action()}catch(e){show(e instanceof Error?e.message:String(e))}finally{wait(false)}
  }
  const scan=()=>run(async()=>{
    const devices=await listMidiDevices()
    refresh(devices)
    if(!devices.length)show('No MIDI outputs found. Connect your device and scan again.')
  })
  const connect=()=>run(()=>connectMidiOut(port,selected))
  const bank=(side:'msb'|'lsb')=>{
    const high=side==='msb',other=high?'lsb':'msb'
    const v=patch.bank===undefined||patch.bankPart===other?-1:high?patch.bank>>7:patch.bank&127
    return <label>{side.toUpperCase()}<select aria-label={'Bank '+side.toUpperCase()} value={v}
      onChange={e=>{
        const next=Number(e.target.value),hasOther=patch.bank!==undefined&&patch.bankPart!==side
        const value=high?Math.max(0,next)*128+((patch.bank??0)&127):((patch.bank??0)&0x3f80)+Math.max(0,next)
        set({bank:next<0&&!hasOther?undefined:value,bankPart:next<0?hasOther?other:undefined:hasOther?undefined:side})
      }}><option value={-1}>—</option>{count(128).map(n=><option value={n} key={n}>{n}</option>)}</select></label>
  }
  return <section className="dw-midiout" aria-label="External MIDI output">
    <div className="dw-mo-line dw-mo-port">
      <button className="dw-mo-btn" disabled={busy||pending} onClick={scan}><RefreshCw size={11}/>Scan</button>
      <select className="dw-mo-grow" aria-label="MIDI destination" value={device?.id??(available?selected:'')}
        disabled={!!device||pending} onChange={e=>{choose(e.target.value);show('')}}>
        <option value="">Choose MIDI output…</option>
        {list.map(d=><option key={d.id} value={d.id}>{d.name}</option>)}
        {device&&!list.some(d=>d.id===device.id)&&<option value={device.id}>{device.name}</option>}
      </select>
      <button className="dw-mo-btn" disabled={busy||pending||!device&&!available} aria-pressed={!!device}
        title={'Route all channels on port '+port+' to this device for this session'}
        onClick={device?()=>disconnectMidiOut(port):connect}>{device?'Disconnect':pending?'Opening…':'Connect'}</button>
      <button className="dw-mo-btn panic" title="Stop all outgoing MIDI notes" onClick={midiOutStop}>Panic</button>
      <button className="dw-mo-btn" title="Play C5 on the connected device" disabled={!device} onClick={()=>preview(60)}><Play size={11}/></button>
    </div>
    <div className="dw-mo-line dw-mo-settings">
      <label>Port<input type="number" aria-label="MIDI port" value={port} min={0} max={255}
        onChange={e=>{show('');set({port:number(e.target.value,255)})}}/></label>
      <label>Ch<select aria-label="MIDI channel" value={patch.channel}
        onChange={e=>set({channel:Number(e.target.value)})}>{count(16).map(i=><option key={i} value={i}>{i+1}</option>)}</select></label>
      {bank('msb')}{bank('lsb')}
      <label>Patch<select aria-label="MIDI program" value={patch.program??-1}
        onChange={e=>set({program:Number(e.target.value)<0?undefined:Number(e.target.value)})}>
        <option value={-1}>—</option>{count(128).map(i=><option key={i} value={i}>{i+1}</option>)}</select></label>
      <button className="dw-mo-btn" title="Send patch and active controllers" disabled={!device} onClick={()=>midiOutPatch(channel)}><Send size={10}/>Send</button>
    </div>
    <div className="dw-mo-line dw-mo-page">
      {count(8).map(i=><button key={i} aria-pressed={i===page} className="dw-mo-btn" title={'Controller page '+(i+1)}
        onClick={()=>set({page:i})}>{i+1}</button>)}
      <input aria-label="Controller page name" className="dw-mo-grow" maxLength={64} value={patch.pages?.[page]??''}
        placeholder={'Page '+(page+1)} onChange={e=>set({pages:count(8).map(i=>i===page?e.target.value:patch.pages?.[i]??'')})}/>
      <button className="dw-mo-btn dw-mo-wide" aria-pressed={!!patch.sendControls}
        title="Send channel volume, pan and pitch bend" onClick={()=>set({sendControls:!patch.sendControls})}>Vol · Pan · Bend</button>
      <button className="dw-mo-btn dw-mo-wide" aria-pressed={!!patch.colorChannels}
        title="Map piano roll note colors to MIDI channels" onClick={()=>set({colorChannels:!patch.colorChannels})}>Colors</button>
    </div>
    <div className="dw-mo-dials">
      {nine.map(i=>{
        const c:MidiControl=control(i),max=c.hi??(isWide(c)?16383:127),min=c.lo??0
        return <div key={i} className={i===index?'selected':''} onPointerDown={()=>pick(i)}>
          <button className="dw-mo-label" aria-pressed={!c.disabled} title={(c.disabled?'Activate ':'Disable ')+label(c)}
            onClick={()=>{pick(i);change(i,{disabled:!c.disabled},undefined,!!c.disabled)}}>{label(c)}</button>
          <Knob title={label(c)} value={clamp(c.value,min,max)} size={27} min={min} max={Math.max(min+1,max)} step={1}
            reset={min} display={v=>String(v)} menu={e=>{e.preventDefault();pick(i)}}
            set={(v,g)=>{pick(i);change(i,{value:clamp(v,min,max)},g,true)}}/>
          <output>{c.value}</output>
        </div>
      })}
    </div>
    <div className="dw-mo-line dw-mo-edit">
      <select aria-label="Controller type" className="kind" value={active.kind??'cc'} onChange={e=>{
        const kind=e.target.value as MidiControl['kind']
        const wide=kind==='rpn'||kind==='nrpn'
        change(index,{kind,cc:Math.min(active.cc,wide?16383:119),value:Math.min(active.value,wide?16383:127),
          hi:undefined,lo:undefined,disabled:true})
      }}><option value="cc">CC</option><option value="rpn">RPN</option><option value="nrpn">NRPN</option>
        <option value="pressure">Pressure</option></select>
      <input type="number" min={0} max={isWide(active)?16383:119} aria-label="Controller number" value={active.cc}
        disabled={active.kind==='pressure'} onChange={e=>change(index,{cc:number(e.target.value,isWide(active)?16383:119)})}/>
      <select aria-label="Controller MIDI channel" value={active.channel??-1}
        onChange={e=>change(index,{channel:Number(e.target.value)<0?undefined:Number(e.target.value)})}>
        <option value={-1}>Ch</option>{count(16).map(i=><option key={i} value={i}>{i+1}</option>)}
      </select>
      <input aria-label="Controller name" className="dw-mo-grow" value={active.name??''} maxLength={64}
        onChange={e=>change(index,{name:e.target.value,short:undefined})}/>
      <button className="dw-mo-btn" aria-pressed={!active.disabled} onClick={()=>change(index,{disabled:!active.disabled},undefined,!!active.disabled)}>
        {active.disabled?'Enable':'Enabled'}</button>
      <button className="dw-mo-btn" onClick={()=>set({cc:patch.cc?.map(c=>({...c,disabled:true}))})}>Disable all</button>
    </div>
    <span className={'dw-mo-help'+(error?' error':device?' live':'')} title={error||hint}>
      {error||(device?'Port '+port+' → '+device.name+' · Disconnects when Orion loses focus.':hint)}
    </span>
  </section>
}
