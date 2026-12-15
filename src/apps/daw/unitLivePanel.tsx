import { useEffect, useRef, useState } from 'react'
import { Camera, Minus, PanelsTopLeft, Plus, Radio } from 'lucide-react'
import { Tool } from './controls'
import { noteName } from './editorsTimeline'
import { clamp } from './model'
import type { Parameter, Unit, UnitPatch } from './unit'
import { LiveUnit, liveChanges, mergeLiveEdits, midiMessage, monitorKey, monitorKeys, type MidiMessage, type MonitorState } from './unitLive'

type Props={
  unit:Unit; patch:UnitPatch; parameters:Parameter[]; bpm:number; failed:(error:unknown)=>void
  mirror:(params:UnitPatch['params'],edits:UnitPatch['params'])=>void
  capture:(state:string)=>void
  active?:boolean
}
const keys=Array.from({length:25},(_,i)=>{
  const semitone=i%12
  const white=[0,2,4,5,7,9,11].filter(n=>n<semitone).length+Math.floor(i/12)*7
  const black=[1,3,6,8,10].includes(semitone)
  return {i,black,style:{left:(white-(black?.32:0))*100/15+'%',width:(black?.64:1)*100/15+'%'}}
})

export function UnitLivePanel({unit,bpm,patch,parameters,failed,mirror,capture,active=true}:Props){
  const instrument=unit.kind==='instrument'
  const armed=useRef(active)
  armed.current=active
  const client=useRef<LiveUnit|undefined>(undefined)
  const panel=useRef<HTMLDivElement>(null)
  const initial=useRef({unit,bpm,patch})
  const previous=useRef(patch)
  const [volume,setVolume]=useState(.4)
  const [ready,start]=useState(false)
  const [saving,save]=useState(false)
  const [error,report]=useState('')
  const [editor,showEditor]=useState<MonitorState['editor']>('closed')
  const [peak,setPeak]=useState(0)
  const [base,transpose]=useState(60)
  const [played,show]=useState<number[]>([])
  const held=useRef(new Map<string,number>())
  const notes=useRef(new Set<number>())
  const origin=useRef(base)
  const onError=useRef(failed)
  const onEdit=useRef(mirror)
  const onCapture=useRef(capture)
  onCapture.current=capture
  onEdit.current=mirror
  onError.current=failed
  origin.current=base

  function midi(event:MidiMessage){
    const [status,n,v]=event,kind=status&240
    const target=initial.current.patch.midi?.channel
    const channel=target===undefined||target===-1?status&15:target
    if(kind===144||kind===128){
      const id=128*channel+n
      if(kind===144&&v)notes.current.add(id)
      else notes.current.delete(id)
      show([...notes.current].map(i=>i%128))
    }
    client.current?.change({midi:[[kind|channel,n,v]]})
  }
  function release(id:string){
    const pitch=held.current.get(id)
    if(pitch!==undefined){
      held.current.delete(id)
      midi([128,pitch,0])
    }
  }
  function play(id:string,pitch:number,velocity:number){
    release(id)
    held.current.set(id,pitch)
    midi([144,pitch,velocity])
  }
  function panic(){
    held.current.clear()
    notes.current.clear()
    show([])
    const events:MidiMessage[]=[]
    for(let i=0;i<16;i++)events.push([176+i,64,0],[176+i,123,0],[176+i,120,0],[224+i,0,64])
    client.current?.change({midi:events})
  }

  useEffect(()=>{
    let last=-1,framesAt=performance.now()
    const monitor=new LiveUnit(state=>{
      const now=performance.now()
      if(last!==state.frames){last=state.frames;framesAt=now;if(last>0)start(true)}
      else if(now-framesAt>5000){
        monitor.stop()
        onError.current(new Error('The default output stopped responding. Check the device and reopen Monitor.'))
        return
      }
      setPeak(value=>Math.max(state.peak,value*.65))
      if(state.editor)showEditor(state.editor)
      if(state.state||state.stateError){
        save(false)
        report(state.stateError??'')
        if(state.state)onCapture.current(state.state)
      }
      if(state.edits?.length){
        const next=mergeLiveEdits(previous.current,state.edits,parameters)
        if(next!==previous.current){
          previous.current=next
          onEdit.current(next.params,state.edits)
        }
      }
    },e=>onError.current(e))
    client.current=monitor
    const timer=setTimeout(()=>{
      const {unit,bpm,patch}=initial.current
      monitor.start(unit,bpm,patch,armed.current?.4:0)
    },0)
    const poll=setInterval(()=>monitor.change(),100)
    const external=(e:Event)=>{
      if(!armed.current)return
      const message=midiMessage((e as CustomEvent).detail)
      if(message)midi(message)
    }
    const down=(e:KeyboardEvent)=>{
      if(!armed.current||e.defaultPrevented)return
      const key=monitorKey(e)
      if(key<0)return
      e.preventDefault()
      e.stopPropagation()
      if(e.repeat)return
      play(e.code,origin.current+key,100)
    }
    const up=(e:KeyboardEvent)=>{
      if(held.current.has(e.code)){e.preventDefault();e.stopPropagation();release(e.code)}
    }
    panel.current?.focus({preventScroll:true})
    if(instrument){
      window.addEventListener('orion-daw-unit-midi',external)
      window.addEventListener('keydown',down,true)
      window.addEventListener('keyup',up,true)
      window.addEventListener('blur',panic)
    }
    return ()=>{
      clearTimeout(timer);clearInterval(poll)
      window.removeEventListener('orion-daw-unit-midi',external)
      window.removeEventListener('keydown',down,true)
      window.removeEventListener('keyup',up,true)
      window.removeEventListener('blur',panic)
      client.current=undefined
      monitor.stop()
    }
  },[])

  useEffect(()=>{
    if(!instrument)return
    if(!active)panic()
    client.current?.change({volume:active?volume:0})
  },[active,instrument])

  useEffect(()=>{
    const updates=liveChanges(previous.current,patch,parameters)
    previous.current=patch
    if(updates.params||updates.program!==undefined)client.current?.change(updates)
  },[patch,parameters])

  return <div ref={panel} className={instrument?'dw-unit-live':'dw-unit-editor-session'} tabIndex={-1}
    data-midi-active={active&&instrument?'yes':undefined}
    aria-label={instrument?'Live instrument monitor':'Silent effect editor'}>
    {instrument&&<><div className="dw-unit-live-level">
      <Radio size={13}/><b>{!active?'Muted':ready?'Live':'Starting…'}</b>
      <div className="dw-unit-live-peak" role="meter" aria-label="Instrument peak" aria-valuemin={0} aria-valuemax={1}
        aria-valuenow={peak} title="Instrument level before monitor volume">
        <span style={{width:clamp(1+Math.log10(Math.max(1e-5,peak))/3,0,1)*100+'%'}}/>
      </div>
      <label>Monitor<input type="range" min={0} max={1} step={.01} value={volume} aria-label="Monitor volume"
        onChange={e=>{const value=Number(e.target.value);setVolume(value);client.current?.change({volume:value})}}/></label>
      <Tool title="Lower keyboard octave" disabled={base<=0} onClick={()=>transpose(base-12)}><Minus size={11}/></Tool>
      <span>{noteName(base)}</span>
      <Tool title="Raise keyboard octave" disabled={base>=96} onClick={()=>transpose(base+12)}><Plus size={11}/></Tool>
      <Tool title="All notes off" onClick={panic}>Panic</Tool>
    </div>
    <div className="dw-unit-live-keys">
      {keys.map(({i,black,style})=>{
        const pitch=base+i
        return <button key={i} type="button" title={noteName(pitch)} aria-label={'Play '+noteName(pitch)}
          className={black?'black':''} aria-pressed={played.includes(pitch)} style={style}
          onPointerDown={e=>{
            if(e.button!==0)return
            e.preventDefault()
            panel.current?.focus({preventScroll:true})
            e.currentTarget.setPointerCapture(e.pointerId)
            const rect=e.currentTarget.getBoundingClientRect()
            play('p'+e.pointerId,pitch,Math.round(38+89*clamp((e.clientY-rect.top)/rect.height,0,1)))
          }} onLostPointerCapture={e=>release('p'+e.pointerId)}
          onKeyDown={e=>{if(e.key===' '||e.key==='Enter'){e.preventDefault();if(!e.repeat)play('focus',pitch,100)}}}
          onKeyUp={e=>{if(e.key===' '||e.key==='Enter')release('focus')}} onBlur={()=>release('focus')}>
          {monitorKeys[i]??(i%12===0?noteName(pitch):'')}
        </button>
      })}
    </div></>}
    <div className="dw-unit-live-footer">
      <Tool title="Native plugin editor" disabled={!ready||editor==='unsupported'} active={editor==='open'}
        onClick={()=>client.current?.change({editor:editor!=='open'})}>
        <PanelsTopLeft size={12}/>{editor==='open'?'Close editor':'Plugin editor'}
      </Tool>
      <Tool title="Capture plugin state" disabled={!ready||saving} onClick={()=>{
        save(true)
        report('')
        client.current?.change({capture:true})
      }}><Camera size={12}/>{saving?'Saving…':patch.state?'Update state':'Capture state'}</Tool>
      <small>{error||(!active&&instrument?'Click this window to resume MIDI and typing.':
        editor==='unsupported'?'No compatible Cocoa editor. Use the controls above.':
        editor==='open'?'Capture state after editing to keep private plugin settings.':
        instrument?'Type A–P or play MIDI · Direct to default output':'Silent session · Capture state before leaving the editor.')}</small>
    </div>
  </div>
}
