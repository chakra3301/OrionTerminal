import { useEffect, useMemo, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight, Play, Search } from 'lucide-react'
import { Dialog } from './controls'
import { clamp, makeChannel, type Channel, type Project } from './model'
import { fontChannel, fontMatches, maxFontSize, parseFont, validateFont, type FontPreset, type SoundFont, type SoundFontPatch } from './font'
import './fontBrowser.css'

interface Props {
  file: File
  project: Project
  channelId: string
  onClose: () => void
  onApply: (changes: Map<string,Partial<Channel>>) => void
  onAdd?: (channel:Channel) => void
  onPreview?: (channel:Channel,pitch:number,velocity?:number,duration?:number,signal?:AbortSignal) => void
}

const pitchName = (key:number) => ['C','C♯','D','D♯','E','F','F♯','G','G♯','A','A♯','B'][key%12]!+Math.floor(key/12)
const code = (n:number) => String(n).padStart(3,'0')
const message = (e:unknown) => e instanceof Error ? e.message : 'The selected preset could not be loaded.'
function closestNote(patch: SoundFontPatch) {
  let best=Infinity, pitch=60, velocity=96
  for (const z of patch.zones) {
    const key=clamp(60,z.low,z.high)
    const v=clamp(96,z.velMin,z.velMax)
    const distance=Math.abs(60-key)+Math.abs(96-v)/127
    if (distance<best) { best=distance; pitch=key; velocity=v }
  }
  return {pitch,velocity}
}

export function SoundFontBrowser({file,project,channelId,onApply,onAdd,onClose,onPreview}:Props) {
  const [font,setFont]=useState<SoundFont>()
  const [error,setError]=useState('')
  const [filter,setFilter]=useState('')
  const [selected,select]=useState<number>()
  const [octave,setOctave]=useState<number>()
  const [velocity,setVelocity]=useState<number>()
  const [busy,setBusy]=useState(false)
  const preview=useRef<AbortController|undefined>(undefined)
  useEffect(()=>{
    let live=true
    setFont(undefined)
    select(undefined)
    setOctave(undefined)
    setVelocity(undefined)
    setFilter('')
    setError('')
    if (file.size>maxFontSize) setError('Choose a SoundFont up to 256 MiB.')
    else file.arrayBuffer().then(buffer=>{
      if (live) setFont(parseFont(new Uint8Array(buffer)))
    }).catch(err=>{if (live) setError(message(err))})
    return ()=>{live=false; preview.current?.abort()}
  },[file])
  const channels=project.channels
  const current=channels.find(c=>c.id===channelId)
  const matches=useMemo(()=>font ? fontMatches(font,channels) : new Map<string,FontPreset>(),[font,channels])
  const options=useMemo(()=>{
    const q=filter.trim().toLowerCase()
    return font?.presets.filter(p=>(p.name+' '+code(p.bank)+' '+code(p.program)).toLowerCase().includes(q)) ?? []
  },[font,filter])
  const currentID=selected ?? matches.get(channelId)?.id
  const preset=options.find(p=>p.id===currentID) ?? options[0]
  const loaded=useMemo(()=>{
    if (!font || !preset) return
    try {
      const patch=font.patch(preset.id)
      return {patch,...closestNote(patch)}
    } catch (e) { return {error:message(e),patch:undefined,pitch:60,velocity:96} }
  },[font,preset])
  const selectedPatch=loaded?.patch
  const firstKey=Math.min(103,(octave ?? Math.max(0,Math.floor((loaded?.pitch ?? 60)/12)-1))*12)
  const strength=velocity ?? loaded?.velocity ?? 96
  const playable=(key:number)=>selectedPatch?.zones.some(z=>
    z.low<=key && z.high>=key && strength>=z.velMin && strength<=z.velMax)
  useEffect(()=>()=>preview.current?.abort(),[selectedPatch])
  const channel=(patch:SoundFontPatch):Channel=>({
    ...makeChannel('sample',patch.preset,0),...fontChannel(patch,file.name),
  })
  const audition=(pitch:number)=>{
    if (!selectedPatch || !onPreview) return
    if (!playable(pitch)) return
    preview.current?.abort()
    preview.current=new AbortController()
    onPreview(channel(selectedPatch),pitch,strength/127,.85,preview.current.signal)
  }
  const apply=(mode:'selected'|'add'|'midi')=>{
    if (!font) return
    setError('')
    setBusy(true)
    try {
      const changes=new Map<string,Partial<Channel>>()
      const cache=new Map<number,SoundFontPatch>()
      if (preset && selectedPatch) cache.set(preset.id,selectedPatch)
      let encoded=0
      const account=(bytes:number)=>{
        encoded+=bytes
        if (encoded>=maxFontSize) throw new Error('These sounds exceed the project audio limit. Assign fewer channels.')
      }
      for (const c of channels) {
        const p=mode==='midi' ? matches.get(c.id) : mode==='selected' && c.id===channelId ? preset : undefined
        if (!p) {
          account((c.sample?.length ?? 0)+(c.font ? validateFont(c.font) : 0))
          continue
        }
        const patch=cache.get(p.id) ?? font.patch(p.id)
        cache.set(p.id,patch)
        account(validateFont(patch))
        const replacement=fontChannel(patch,file.name)
        if (mode==='midi') replacement.name=c.name
        changes.set(c.id,replacement)
      }
      if (mode==='add' && selectedPatch && onAdd) {
        account(validateFont(selectedPatch))
        onAdd(channel(selectedPatch))
      } else if (changes.size) onApply(changes)
      onClose()
    } catch(e) { setError(message(e)) }
    finally { setBusy(false) }
  }

  return <Dialog title="SoundFont 2" close={onClose}>
    {!font && !error && <p>Reading presets…</p>}
    {font && <>
      <div className="dw-font-heading"><b>{font.name || file.name}</b><span>{font.presets.length} preset{font.presets.length===1?'':'s'}</span></div>
      {font.presets.length>1 && <label className="dw-row"><Search size={14}/><input className="dw-field" aria-label="Search SoundFont presets" placeholder="Search names, banks or programs" value={filter} onChange={e=>setFilter(e.target.value)}/></label>}
      <select className="dw-font-list" aria-label="Bank, program and preset" size={Math.min(7,Math.max(2,options.length))}
        value={preset?.id ?? ''} onChange={e=>{select(Number(e.target.value));setOctave(undefined);setVelocity(undefined);setError('')}}>
        {options.map(p=><option key={p.id} value={p.id}>{code(p.bank)} / {code(p.program)}　{p.name}</option>)}
        {!options.length && <option disabled value="">No matching presets</option>}
      </select>
      {selectedPatch && <div className="dw-font-heading">
        <span>{selectedPatch.samples.length} sample{selectedPatch.samples.length===1?'':'s'} · {selectedPatch.zones.length} zone{selectedPatch.zones.length===1?'':'s'}</span>
        {onPreview && <button disabled={!playable(loaded.pitch)} className="dw-font-play" onClick={()=>audition(loaded.pitch)}><Play size={12} fill="currentColor"/>Preview {pitchName(loaded.pitch)}</button>}
      </div>}
      {selectedPatch && onPreview && <>
      <div className="dw-font-toolbar">
        <button aria-label="Lower octave" disabled={!firstKey} onClick={()=>setOctave(Math.ceil(firstKey/12)-1)}><ChevronLeft size={14}/></button>
        <span>{pitchName(firstKey)} – {pitchName(firstKey+24)}</span>
        <button aria-label="Higher octave" disabled={firstKey===103} onClick={()=>setOctave(Math.floor(firstKey/12)+1)}><ChevronRight size={14}/></button>
        <label>Velocity <input type="range" min={1} max={127} value={strength}
          onChange={e=>setVelocity(Number(e.currentTarget.value))}/><output>{strength}</output></label>
      </div>
      <div className="dw-font-keys">
        {Array.from({length:25},(_,i)=>{
          const key=firstKey+i
          return <button key={key} disabled={!playable(key)} title={pitchName(key)} aria-label={'Preview '+pitchName(key)}
            className={[1,3,6,8,10].includes(key%12)?'sharp':''} onClick={()=>audition(key)}>
            {key%12===0 && pitchName(key)}
          </button>
        })}
      </div></>}
      <p>Sample loops, tuning and volume envelopes are included. Modulators, filters and effects may sound different.</p>
      {!!matches.size && <button className="dw-font-match" onClick={()=>apply('midi')} disabled={busy}>
        Assign matching MIDI programs to {matches.size} channel{matches.size===1?'':'s'}
      </button>}
      {loaded?.error && <p role="alert">{loaded.error}</p>}
    </>}
    {error && <p role="alert">{error}</p>}
    <div className="dw-actions dw-font-actions">
      <button onClick={onClose}>Cancel</button>
      {current && <button disabled={busy || !selectedPatch} title={'Replace '+current.name} onClick={()=>apply('selected')}>Replace channel</button>}
      {onAdd && <button disabled={busy || !selectedPatch || channels.length>=512} onClick={()=>apply('add')}>Add channel</button>}
    </div>
  </Dialog>
}
