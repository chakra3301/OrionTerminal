import { useEffect, useRef, useState, type CSSProperties, type DragEvent } from 'react'
import { ChevronDown, FolderOpen, Plus, Trash2 } from 'lucide-react'
import { clamp, uid, type Channel, type Project } from './model'
import type { Edit } from './project'
import type { Transport } from './session'
import { audioExt } from './persistence'
import { embeddedBytes, prepareAudio } from './media'
import { balanceText, Knob, Tool, usePopup, Wave } from './controls'
import {
  assignPad, drumGenerators, drumKeys, drumLabel, drumLayer, drumPad, linkDrum, maxDrumLayers, spreadLayers,
  type DrumGenerator, type DrumKit, type DrumLayer, type DrumPad,
} from './drumKit'
import './drumPanel.css'

type Props={channel:Channel; project:Project; edit:Edit; transport:Transport}
const note=(pitch:number)=>['C','C♯','D','D♯','E','F','F♯','G','G♯','A','A♯','B'][pitch%12]!+Math.floor(pitch/12)
const pitchOptions=Array.from({length:128},(_,i)=><option value={i} key={i}>{note(i)} · {i}</option>)
const generatorOptions=Object.entries(drumGenerators).map(([v,name])=><option key={v} value={v}>{name}</option>)
const semitones=(value:number)=>Number(value.toFixed(1))+' st'
const dropType='orion:drum-drop'
const supported=(e:DragEvent)=>e.dataTransfer.types.some(t=>t==='Files'||t==='application/x-daw-voice')

export function drumDrop(el:Element|null,files:File[]) {
  const target=el?.closest<HTMLElement>('[data-daw-pad]')
  if(!target)return false
  target.dispatchEvent(new CustomEvent(dropType,{bubbles:true,detail:{files,index:Number(target.dataset.dawPad)}}))
  return true
}
export function DrumPanel(props:Props) {
  if(!props.channel.drum)return null
  return <div className="dw-drum-scroll"><Pads key={props.channel.id} {...props} kit={props.channel.drum}/></div>
}
function Pads({channel,edit,transport,project,kit}:Props&{kit:DrumKit}) {
  const {menu,rename,message}=usePopup()
  const [slot,setSlot]=useState(0)
  const [selected,setSelected]=useState(0)
  const [hover,setHover]=useState(-1)
  const [velocity,setVelocity]=useState(104)
  const [learn,listen]=useState(false)
  const [busy,setBusy]=useState(false)
  const root=useRef<HTMLDivElement>(null)
  const index=kit.bank*16+slot
  const pad=kit.pads[index]!
  const which=Math.min(selected,Math.max(0,pad.layers.length-1))
  const layer=pad.layers[which]
  const change=(fn:(d:DrumKit)=>void,group?:string)=>edit(d=>{
    const target=d.channels.find(c=>c.id===channel.id)?.drum
    if(target)fn(target)
  },group)
  const update=(fields:Partial<DrumPad>,group?:string)=>change(d=>Object.assign(d.pads[index]!,fields),group)
  const adjust=(fields:Partial<DrumLayer>,group?:string)=>change(d=>{
    const level=d.pads[index]!.layers[which]
    if(level)Object.assign(level,fields)
  },group)
  const focus=(n:number,layerIndex=0)=>{
    setSlot(n%16)
    setSelected(layerIndex)
    listen(false)
    if(Math.floor(n/16)!==kit.bank)change(d=>{d.bank=Math.floor(n/16)})
  }
  const namePad=(n:number)=>{
    const p=kit.pads[n]!
    rename({title:'Pad name and color',value:p.name||'Pad '+(n+1),color:p.color,save:(name,color)=>change(d=>{
      Object.assign(d.pads[n]!,{name,color})
    })})
  }
  function install(n:number,sources:DrumLayer[],mode:'spread'|'add'|'replace') {
    if(!sources.length)return
    const old=kit.pads[n]!
    if(mode==='spread'&&n+sources.length>kit.pads.length)return message('Drop fewer sounds','There are '+(kit.pads.length-n)+' pads from this position.')
    if(mode==='add'&&old.layers.length+sources.length>maxDrumLayers)return message('Layer limit','Each pad holds up to '+maxDrumLayers+' velocity layers.')
    change(d=>{
      sources.forEach((source,i)=>{
        const p=d.pads[mode==='spread'?n+i:n]!
        const empty=!p.layers.length
        if(mode==='spread')p.layers=[source]
        else if(mode==='replace'&&!empty)p.layers[which]={...p.layers[which]!,...source,min:p.layers[which]!.min,max:p.layers[which]!.max}
        else if(p.layers.length<maxDrumLayers)p.layers.push(source)
        if(empty||mode==='spread')p.name=drumLabel(source).replace(/\.[^.]+$/,'').slice(0,160)
      })
    })
    focus(n,mode==='add'?old.layers.length:mode==='replace'?which:0)
  }
  async function load(n:number,files:File[],mode:'spread'|'add'|'replace') {
    if(!files.length||busy)return
    const sources:DrumLayer[]=[]
    let size=embeddedBytes(project.channels)
    if(files.length>(mode==='spread'?32-n:mode==='replace'?1:maxDrumLayers-kit.pads[n]!.layers.length))
      return message('Drop fewer sounds','Use one file per pad or add up to '+maxDrumLayers+' layers on one pad.')
    if(mode==='spread')for(let i=0;i<files.length;i++)for(const l of kit.pads[n+i]!.layers)size-=l.sample?.length??0
    else if(mode==='replace')size-=layer?.sample?.length??0
    setBusy(true)
    try {
      for(const file of files) {
        if(!audioExt.test(file.name)&&!file.type.startsWith('audio/'))throw new Error('Choose an audio file for each pad.')
        const sound=await prepareAudio(file)
        if(!root.current)return
        size+=sound.sample.length
        if(size>=235*1024*1024)throw new Error('Samples would exceed the portable project limit.')
        const item=drumLayer('sample')
        linkDrum(item,sound)
        item.source=file.name.split(/[\\/]/).at(-1)?.slice(0,255)
        sources.push(item)
      }
      install(n,sources,mode)
    } catch(e){message('Cannot load drum sample',e instanceof Error?e.message:String(e))}
    finally{setBusy(false)}
  }
  function browse(mode:'spread'|'add'|'replace',n=index) {
    const input=document.createElement('input')
    input.type='file'
    input.multiple=mode!=='replace'
    input.accept='audio/*,.wav,.wv,.aif,.aiff,.mp3,.flac,.ogg,.m4a,.aac'
    input.onchange=()=>void load(n,Array.from(input.files??[]),mode)
    input.click()
  }
  function drop(event:DragEvent,n:number) {
    if(!supported(event))return
    event.stopPropagation()
    event.preventDefault()
    setHover(-1)
    const mode=event.shiftKey?'add':'spread'
    const generator=event.dataTransfer.getData('application/x-daw-voice')
    if(generator) {
      if(Object.hasOwn(drumGenerators,generator))install(n,[drumLayer(generator as DrumGenerator)],mode)
      else message('Drum pads','Use a drum generator or an audio file.')
    } else void load(n,Array.from(event.dataTransfer.files),mode)
  }
  useEffect(()=>{
    const el=root.current!
    const forward=(event:Event)=>{
      const {index,files}=(event as CustomEvent<{index:number;files:File[]}>).detail
      void load(index,files,'spread')
    }
    const trigger=(event:Event)=>{
      const hit=(event as CustomEvent<{id:string;pitch:number;velocity:number}>).detail
      if(hit.id!==channel.id)return
      const target=drumPad(kit,hit.pitch)
      if(learn){change(d=>assignPad(d,index,hit.pitch));listen(false)}
      if(!target)return
      const button=el.querySelector<HTMLElement>('[data-daw-pad="'+kit.pads.indexOf(target)+'"]')
      button?.animate([{filter:'brightness('+(1.25+hit.velocity)+')',transform:'translateY(1px)'},{filter:'brightness(1)'}],150)
    }
    el.addEventListener(dropType,forward)
    window.addEventListener('orion:drum-trigger',trigger)
    return ()=>{el.removeEventListener(dropType,forward);window.removeEventListener('orion:drum-trigger',trigger)}
  })
  const play=(n:number,id:string,v=velocity)=>{
    focus(n)
    transport.keyDown(id,kit.pads[n]!.pitch,v/127)
  }
  const replaceVoice=(voice:DrumGenerator)=>{
    const src=drumLayer(voice)
    if(!layer)return install(index,[src],'spread')
    const {volume,pan,tune,min,max,reverse}=layer
    change(d=>{d.pads[index]!.layers[which]={...src,volume,pan,tune,min,max,reverse}})
  }
  const padControls=(target:DrumLayer|DrumPad,isLayer=false)=>{
    const set=isLayer?adjust:update
    return <div className="dw-drum-knobs">
      <label><Knob title={isLayer?'Layer volume':'Pad volume'} size={24} value={target.volume} reset={1} set={(volume,g)=>set({volume},g)}/>VOL</label>
      <label><Knob title={isLayer?'Layer pan':'Pad pan'} size={24} value={target.pan} min={-1} display={balanceText} set={(pan,g)=>set({pan},g)}/>PAN</label>
      <label><Knob title={isLayer?'Layer pitch':'Pad pitch'} size={24} value={target.tune} min={-48} max={48} step={.1} display={semitones} set={(tune,g)=>set({tune},g)}/>PITCH</label>
      {!isLayer?<><label>Cut<input aria-label="Pad cut group" type="number" min="0" max="99" value={pad.cut} onChange={e=>update({cut:clamp(Math.round(+e.target.value),0,99)})}/></label>
      <label>By<input aria-label="Pad cut by group" type="number" min="0" max="99" value={pad.cutBy} onChange={e=>update({cutBy:clamp(Math.round(+e.target.value),0,99)})}/></label></>:
      <><Tool title="Reverse layer" active={target===layer&&layer.reverse} onClick={()=>adjust({reverse:!layer!.reverse})}>Rev</Tool>
      <Tool title="Remove layer" onClick={()=>change(d=>{d.pads[index]!.layers.splice(which,1)})}><Trash2 size={13}/></Tool></>}
    </div>
  }
  return <div ref={root} className="dw-drum">
    <div className="dw-drum-left">
      <div className="dw-drum-row">
        <b>PAD BANK</b>{['A','B'].map((name,i)=><Tool key={name} title={'Drum bank '+name} active={i===kit.bank} onClick={()=>focus(16*i)}>{name}</Tool>)}
        <span/>
        <Tool title="Load files into successive pads" disabled={busy} onClick={()=>browse('spread')}><FolderOpen size={14}/></Tool>
      </div>
      <div className="dw-drum-grid">
        {Array.from({length:16},(_,i)=>{
          const pos=(3-Math.floor(i/4))*4+(i%4)
          const n=kit.bank*16+pos
          const p=kit.pads[n]!
          const key=drumKeys[pos]
          const id=(pointer:number)=>'drum:'+channel.id+':'+pointer
          return <button key={n} data-daw-pad={n} aria-pressed={n===index}
            aria-label={'Pad '+(n+1)+' '+p.name} style={{'--pad':p.color} as CSSProperties}
            className={'dw-drum-pad'+(hover===n?' hover':'')+(p.muted?' muted':'')+(!p.layers.length?' empty':'')}
            title={(p.name||'Empty pad')+' · '+note(p.pitch)+' · MIDI '+p.pitch+' · Drop sound or Shift-drop a layer'}
            onPointerDown={e=>{
              if(e.button!==0)return
              e.currentTarget.setPointerCapture(e.pointerId)
              play(n,id(e.pointerId),e.pointerType==='pen'?clamp(e.pressure*127,1,127):velocity)
            }}
            onLostPointerCapture={e=>transport.keyUp(id(e.pointerId))}
            onClick={e=>{if(e.detail===0){const k=uid();play(n,k);transport.keyUp(k)}}}
            onContextMenu={e=>menu(e,[
              {text:'Rename and color…',run:()=>namePad(n)},
              {text:'Replace with sample…',run:()=>browse('spread',n)},
              {text:'Add sample layers…',run:()=>browse('add',n)},
              {text:'Clear pad',disabled:!p.layers.length,run:()=>change(d=>{d.pads[n]!.layers=[];d.pads[n]!.name=''})},
            ])}
            onDragOver={e=>{if(supported(e)){e.preventDefault();setHover(n)}}}
            onDragLeave={()=>setHover(-1)} onDrop={e=>drop(e,n)}>
            <small>{p.solo?'S':p.muted?'M':key}<span>{note(p.pitch)}</span></small>
            <strong>{p.name||'+'}</strong><i/>
          </button>
        })}
      </div>
      <label className="dw-drum-row">Velocity<input type="range" min={1} max={127} value={velocity} onChange={e=>setVelocity(+e.target.value)}/><b>{velocity}</b></label>
    </div>
    <div className="dw-drum-right">
      <div className="dw-drum-row">
        <button className="dw-drum-name" title="Rename and color pad" onClick={()=>namePad(index)}>{index+1} · {pad.name||'Empty'}</button>
        <Tool title="Mute pad" active={pad.muted} onClick={()=>update({muted:!pad.muted})}>M</Tool>
        <Tool title="Solo pad" active={pad.solo} onClick={()=>update({solo:!pad.solo})}>S</Tool>
      </div>
      <div className="dw-drum-row">MIDI
        <select aria-label="Pad MIDI key" title="Assign key · occupied pitches swap pads" value={pad.pitch} onChange={e=>{
          const key=+e.target.value
          change(d=>assignPad(d,index,key))
        }}>{pitchOptions}</select>
        <Tool title="Assign next MIDI note" active={learn} onClick={()=>listen(!learn)}>{learn?'Play…':'Learn'}</Tool>
      </div>
      {padControls(pad)}
      <div className="dw-drum-row dw-drum-layers">
        <b>LAYERS</b>
        <select aria-label="Current layer" value={which} disabled={!layer} onChange={e=>setSelected(+e.target.value)}>
          {layer?pad.layers.map((l,i)=><option value={i} key={i}>{i+1} · {l.min}–{l.max}</option>):<option>None</option>}
        </select>
        <Tool title="Add sample layers" disabled={busy||pad.layers.length>=maxDrumLayers} onClick={()=>browse('add')}><Plus size={14}/></Tool>
        <Tool title="Layer options" onClick={e=>menu(e,[
          {text:'Split velocity evenly',disabled:!layer,run:()=>change(d=>spreadLayers(d.pads[index]!))},
          {text:'Stack velocity ranges',disabled:!layer,run:()=>change(d=>d.pads[index]!.layers.forEach(l=>{l.min=1;l.max=127}))},
          null,...Object.entries(drumGenerators).map(([v,name])=>({text:'Add '+name,disabled:pad.layers.length>=maxDrumLayers,run:()=>install(index,[drumLayer(v as DrumGenerator)],'add')})),
        ])}><ChevronDown size={14}/></Tool>
      </div>
      <div className="dw-drum-row">
        <Tool title="Replace selected sample" disabled={busy} onClick={()=>browse('replace')}><FolderOpen size={14}/></Tool>
        <select aria-label="Layer generator" title={layer?.source} value={layer?.source?'file':layer?.voice??''} onChange={e=>replaceVoice(e.target.value as DrumGenerator)}>
          {!layer&&<option value="" disabled>Choose sound</option>}
          {layer?.source&&<option value="file" disabled>{layer.sample?'':'Missing · '}{layer.source}</option>}
          {generatorOptions}
        </select>
      </div>
      {layer?<><div className="dw-drum-row dw-drum-zone">
        <input type="number" aria-label="Layer velocity minimum" min={1} max={layer.max} value={layer.min} onChange={e=>adjust({min:clamp(Math.round(+e.target.value),1,layer.max)})}/>
        <div title="Layer velocity range · drag edges">
          <i style={{left:(layer.min-1)/127*100+'%',width:(layer.max-layer.min+1)/127*100+'%'}}/>
          <input type="range" aria-label="Layer low velocity" min={1} max={127} value={layer.min} onChange={e=>adjust({min:Math.min(+e.target.value,layer.max)},'drum-velocity')}/>
          <input type="range" aria-label="Layer high velocity" min={1} max={127} value={layer.max} onChange={e=>adjust({max:Math.max(+e.target.value,layer.min)},'drum-velocity')}/>
        </div>
        <input type="number" aria-label="Layer velocity maximum" min={layer.min} max={127} value={layer.max} onChange={e=>adjust({max:clamp(Math.round(+e.target.value),layer.min,127)})}/>
      </div>
      {padControls(layer,true)}
      {layer.peaks&&<div className="dw-drum-trim" title="Layer start and end · drag edges">
        <Wave peaks={layer.peaks}/>
        <i style={{left:layer.start*100+'%',width:(layer.end-layer.start)*100+'%'}}/>
        <input type="range" aria-label="Layer sample start" min={0} max={1} step=".001" value={layer.start} onChange={e=>adjust({start:Math.min(+e.target.value,layer.end-.001)},'drum-trim')}/>
        <input type="range" aria-label="Layer sample end" min={0} max={1} step=".001" value={layer.end} onChange={e=>adjust({end:Math.max(+e.target.value,layer.start+.001)},'drum-trim')}/>
      </div>}</>:<div className="dw-drum-hint">Drop audio on a pad or choose a drum sound.</div>}
      {busy&&<output>Loading samples…</output>}
    </div>
  </div>
}
