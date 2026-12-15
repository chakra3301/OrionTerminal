import { useEffect,useRef } from 'react'
import type { Effect,Project } from './model'
import { settings } from './fx'
import { pitchNotes,tuneScale } from './fxStudio'
import { inspectSlot } from './fxStudioScope'
import './fxPitch.css'

const ports=Array.from({length:256},(_,index)=><option value={index} key={index}>{index}</option>)

export function InternalPort({fx,project,patch}:{
  fx:Effect;project?:Project;patch:(v:Partial<Effect>)=>void
}){
  const port=fx.params?.midiPort??-1
  const sources=project?.channels.filter(c=>c.voice==='midiout'&&!c.muted)
  const available=new Set(sources?.map(c=>c.midiOut?.port??0))
  const name=port<0?'':sources?.find(c=>(c.midiOut?.port??0)===port)?.name
  const missing=port>=0&&sources&&!available.has(port)
  return <label className="dw-internal-port" title="Use a MIDI Out channel on the same numbered port. No hardware is required.">
    MIDI port
    <select aria-label="MIDI port" value={port}
      onChange={e=>{
        const n=Number(e.target.value),params={...fx.params}
        if(n<0)delete params.midiPort
        else params.midiPort=n
        patch({params:Object.keys(params).length?params:undefined})
      }}>
      <option value={-1}>Off</option>
      {available.size>0&&<optgroup label="MIDI Out channels">{[...available].map(i=>
        <option key={i} value={i} title={sources?.find(c=>(c.midiOut?.port??0)===i)?.name}>{i}</option>)}</optgroup>}
      <optgroup label={available.size?'Other ports':'All ports'}>{available.size?
        ports.filter((_,i)=>!available.has(i)):ports}</optgroup>
    </select>
    {port>=0&&<small data-missing={!!missing} title={missing?'Add a MIDI Out channel on port '+port:name}>
      {missing?'No MIDI Out':name||'Internal'}
    </small>}
  </label>
}

const noteName=(n:number)=>pitchNotes[(n+120)%12]!+Math.floor(n/12)
const marks=Array.from({length:41},(_,i)=>{
  const x=10+i*6
  return <path key={i} d={'M'+x+' 35v-'+(i%10===0?14:i%5===0?9:5)} stroke="currentColor" strokeWidth={i===20?2:1}/>
})
function trace(m:number|undefined,reference:number){
  const f=m??0
  if(f<=0)return
  const note=69+12*Math.log2(f/reference),nearest=Math.round(note)
  return {name:noteName(nearest),index:(nearest+120)%12,cents:Math.round((note-nearest)*100),hz:f.toFixed(1)+' Hz'}
}

export function PitchPanel({fx,project,patch}:{
  fx:Effect;project?:Project;patch:(v:Partial<Effect>)=>void
}){
  const p=settings(fx)
  const tonic=Math.round(p('key')),scale=Math.round(p('scale'))
  const mode=p('harmonize')>=.5?3:p('octaves')>=.5?2:p('midi')>=.5?1:0
  const set=(values:Record<string,number>)=>patch({params:{...fx.params,...values}})
  const el=useRef<HTMLDivElement>(null),current=useRef(fx)
  current.current=fx
  useEffect(()=>{
    const root=el.current!
    const keys=root.querySelectorAll<HTMLElement>('.dw-studio-notes > div')
    const input=root.querySelector<HTMLElement>('[data-in]')!,output=root.querySelector<HTMLElement>('[data-out]')!
    const inHz=root.querySelector<HTMLElement>('[data-in-hz]')!,outHz=root.querySelector<HTMLElement>('[data-out-hz]')!
    const needle=root.querySelector<SVGPathElement>('[data-needle]')!
    const offset=root.querySelector<HTMLElement>('[data-cents]')!
    let timer=0
    const tick=()=>{
      const state=inspectSlot(current.current),params=current.current.params
      const channel=(params?.reference??0)===1?1:0
      const ref=440*2**(((params?.hertz??.5)*2-1)/12)
      const raw=trace(state?.[channel],ref),target=trace(state?.[channel?6:2],ref)
      const chord=(state?.[7]??0)>1?Array.from({length:4},(_,i)=>trace(state?.[i+2],ref)).filter(t=>t!==undefined):[]
      const other=(params?.reference??0)>=.5&&channel===0?trace(state?.[1],ref):undefined
      const side=other&&trace(state?.[6],ref)
      input.textContent=raw?raw.name+(other?' · '+other.name:''):'—'
      output.textContent=target?target.name+(side?' · '+side.name:''):'—'
      inHz.textContent=raw?.hz??'Listening'
      outHz.textContent=chord.length?chord.map(x=>x.name).join('  '):target?.hz??'No pitch'
      offset.textContent=raw?(raw.cents>0?'+':'')+raw.cents+' ct':'— ct'
      needle.setAttribute('transform','translate('+((raw?.cents??0)*2.4)+' 0)')
      needle.setAttribute('opacity',raw?'1':'.3')
      for(let i=0;i<keys.length;i++){
        keys[i]!.toggleAttribute('data-source',i===raw?.index||i===other?.index)
        keys[i]!.toggleAttribute('data-target',i===target?.index||i===side?.index||chord.some(note=>note.index===i))
      }
      timer=window.setTimeout(tick,state?40:160)
    }
    tick()
    return ()=>clearTimeout(timer)
  },[])
  return <div ref={el} className="dw-pitch-panel">
    <div className="dw-studio-bar">
      <div className="dw-studio-tabs">{['Auto','MIDI','Octaves','Harmonize'].map((name,i)=>
        <button type="button" key={name} aria-pressed={mode===i}
          title={['Snap to enabled notes','Use MIDI note names in the closest octave','Follow exact MIDI pitches','Play up to four MIDI voices, highest first'][i]}
          onClick={()=>set({midi:Number(i>0),octaves:Number(i===2),harmonize:Number(i===3)})}>{name}</button>)}</div>
      <InternalPort fx={fx} patch={patch} project={project}/>
      <label>Ref
        <select aria-label="Pitch reference" value={p('reference')===1?1:p('reference')>=.5?.5:0}
          onChange={e=>set({reference:Number(e.target.value)})}>
          <option value={0}>Left</option><option value={.5}>Independent</option><option value={1}>Right</option>
        </select>
      </label>
    </div>
    <div className="dw-studio-bar">
      <select aria-label="Root" value={tonic} onChange={e=>{
        const value=Number(e.target.value)
        set(scale===3?{key:value}:tuneScale(value,scale))
      }}>{pitchNotes.map((s,i)=><option key={s} value={i}>{s}</option>)}</select>
      <div className="dw-studio-tabs">{['Chromatic','Major','Minor','Custom'].map((name,i)=>
        <button type="button" key={name} aria-pressed={scale===i}
          onClick={()=>set(i===3?{scale:i}:tuneScale(tonic,i))}>{name}</button>)}</div>
      <span>{mode===0?'Green notes attract pitch':p('midiPort')<0?'Select a MIDI Out port':'Hold a MIDI Out note to tune'}</span>
    </div>
    <div className="dw-studio-notes">
      {pitchNotes.map((s,i)=><div key={s} className={s.includes('♯')?'black':''}>
        <button type="button" aria-label={'Tune to '+s} aria-pressed={!!p('key'+i)}
          onClick={()=>set({['key'+i]:p('key'+i)?0:1,scale:3})}>{s}</button>
        <button type="button" aria-label={'Bypass '+s} aria-pressed={!!p('bypass'+i)}
          onClick={()=>set({['bypass'+i]:p('bypass'+i)?0:1})}>Pass</button>
      </div>)}
    </div>
    <div className="dw-pitch-meter">
      <section>Input<b data-in/><span data-in-hz/></section>
      <div title="Input pitch relative to the nearest note">
        <svg viewBox="0 0 260 42" aria-hidden="true">
          <path d="M10 35h240" stroke="currentColor"/>
          <path d="M118 19h24v16h-24z" fill="#a4efac30"/>{marks}
          <text x="10" y="15">−50</text><text x="250" y="15" textAnchor="end">+50</text>
          <path data-needle="" d="M130 15v23m-3-22h6l-3 4z" fill="#ffa357" stroke="#ffa357" strokeWidth="2"/>
        </svg>
        <b data-cents/>
      </div>
      <section>Target<b data-out/><span data-out-hz/></section>
    </div>
  </div>
}
