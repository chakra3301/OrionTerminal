import { useMemo, useRef, useState } from 'react'
import { FileCode2, FolderOpen, Save } from 'lucide-react'
import { writeExport } from './persistence'
import { addressText, behaviors, byAction, type Profile } from './midiSurface'
import { maxLayoutBytes, readLayout, writeLayout } from './midiSurfaceLayout'
import { translateController } from './midiSurfaceScript'

type Candidate={name:string;text:string;script:boolean}
type Props={profile:Profile;apply:(next:Profile)=>void;guarded:(channel:number,n:number)=>boolean}
const example=`# name = Transport & fader
import transport, mixer, midi

def OnControlChange(event):
    if event.data1 == 41 and event.data2 > 0:
        transport.globalTransport(midi.FPT_Play, 1)
        event.handled = True
    elif event.data1 == 7:
        mixer.setTrackVolume(mixer.trackNumber(), event.data2 / 127)
        event.handled = True`
export function MidiSurfaceLayouts({profile,apply,guarded}:Props){
  const input=useRef<HTMLInputElement>(null)
  const [file,choose]=useState<Candidate>()
  const [channel,setChannel]=useState(0)
  const [kind,setKind]=useState<'note'|'cc'>('cc')
  const [error,fail]=useState('')
  const [message,report]=useState('')
  const [busy,setBusy]=useState(false)
  const preview=useMemo(()=>{
    if(!file)return
    try{
      if(file.script){
        const data=translateController(file.text,file.name,channel,kind)
        return {profile:data.profile,script:data}
      }
      return {profile:readLayout(file.text)}
    }catch(err){return {error:(err as Error).message}}
  },[file,channel,kind])
  async function load(local:File){
    setBusy(true);choose(undefined);fail('');report('')
    try{
      if(local.size>maxLayoutBytes)throw Error('Keep controller files under 64 KiB.')
      if(!/\.(orionmidi|py)$/i.test(local.name))throw Error('Choose an .orionmidi layout or a device_*.py file.')
      const text=new TextDecoder('utf-8',{fatal:true}).decode(await local.arrayBuffer())
      choose({name:local.name,text,script:/\.py$/i.test(local.name)})
    }catch(err){fail((err as Error).message)}
    finally{setBusy(false)}
  }
  async function save(){
    setBusy(true);fail('');report('')
    try{
      const blob=new Blob([writeLayout(profile)],{type:'application/json'})
      if(await writeExport(profile.name,'orionmidi',blob))report('Saved '+profile.name+'.orionmidi')
    }catch(err){fail((err as Error).message)}
    finally{setBusy(false)}
  }
  const script=preview?.script
  const active=preview?.profile??profile
  const pads=active.pads
  const hasLayout=!!(active.links.length||pads)
  return <div className="dw-layout-transfer">
    <div className="dw-remote-section">
      <input hidden type="file" accept=".orionmidi,.py" aria-label="Choose MIDI layout" ref={input}
        onChange={e=>{const local=e.target.files?.[0];e.target.value='';if(local)void load(local)}}/>
      <button disabled={busy} onClick={()=>input.current?.click()}><FolderOpen size={13}/>Import layout…</button>
      <button disabled={busy||!!file||!hasLayout} onClick={()=>void save()}><Save size={12}/>Export .orionmidi…</button>
      {file&&<button onClick={()=>{choose(undefined);fail('')}}>Cancel</button>}
      {!file&&<button disabled={busy} onClick={()=>{choose({name:'device_Example.py',text:example,script:true});fail('');report('')}}>
        <FileCode2 size={13}/>Try example</button>}
    </div>
    {file?<div className="dw-mapping-title">
      <span title={file.name}>{file.script?'Translate · ':'Import · '}{file.name}</span>
      {file.script&&<>
        <label>Default channel<select aria-label="Default channel" value={channel} onChange={e=>setChannel(+e.target.value)}>
          {Array.from({length:16},(_,i)=><option value={i} key={i}>{i+1}</option>)}</select></label>
        <label>Default type<select aria-label="Default type" value={kind} onChange={e=>setKind(e.target.value==='note'?'note':'cc')}>
          <option value="cc">CC</option><option value="note">Note</option></select></label>
      </>}
    </div>:<p>Share control assignments, pickup and pad ranges as .orionmidi. Port names and output permissions stay private.
      Import also reads direct mappings from FL Studio device_*.py files up to 64 KiB.</p>}
    {file?.script&&<p>Static translation only. Python never runs. Defaults apply to addresses without a channel or type filter.
      {' '}Buttons trigger once per press.{script?.fullPress?' Any nonzero press replaces a 127-only filter.':''}
      {script?.bank?' Mixer inserts 1–8 follow the selected bank of eight.':''}</p>}
    {(preview?.error||error)&&<p role="alert">{preview?.error||error}</p>}
    {message&&<p role="status">{message}</p>}
    {preview?.profile&&<>
      <div className="dw-remote-section">
        <strong>{active.name} · {active.links.length} assignments{active.pickup?' · Pickup on project links':''}</strong>
        <button disabled={busy} onClick={()=>{
          apply(active)
          choose(undefined)
          report('Loaded '+active.name+'. Enable the layout to use it. Undo restores the previous assignments.')
        }}>Replace {profile.name}</button>
      </div>
      <p>Applies to any enabled input. Layout control and feedback turn off until re-enabled. Project links keep priority.</p>
    </>}
    {!file&&!hasLayout&&<p>Use Learn on any control or import a file. Review each assignment before replacing this layout.</p>}
    {(!file||preview?.profile)&&<>
      {pads&&<div className="dw-remote-project"><span>Performance pads and scenes</span>
        <span>Ch {pads.channel+1} · Notes {pads.first}–{pads.first+71}</span><span>{pads.flip?'Bottom up':'Top down'}</span></div>}
      {active.links.map(b=>{
        const a=byAction.get(b.action)!
        const shadow=b.kind==='cc'&&guarded(b.channel,b.number)
        return <div className="dw-remote-project" key={b.action}>
          <span>{a.group} · {a.title}</span>
          <span className={shadow?'shadow':''}>{addressText(b)}</span>
          <span>{shadow?'Project link':behaviors[b.behavior]}</span>
        </div>
      })}
    </>}
    {(!file||file.script)&&<details><summary>Supported controller scripts</summary>
      <p>Use OnMidiMsg, OnMidiIn, OnNoteOn or OnControlChange with literal addresses and direct calls.
      Supported actions include play, stop, arm notes and automation, marker jumps, window selection, mixer controls
      and channel volume or pan. Custom code, loops and device output commands cannot be imported.</p>
      <pre>{example}</pre>
    </details>}
  </div>
}
