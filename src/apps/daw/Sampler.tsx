import { ClassicPanel } from './ClassicPanel'
import { isClassic } from './classicSynth'
import { isPercussion } from './percussion'
import { NoteControllerPanel } from './NoteControllerPanel'
import { GranularPanel } from './GranularPanel'
import { TravellerPanel } from './TravellerPanel'
import { TransistorPanel } from './TransistorPanel'
import { PercussionPanel } from './PercussionPanel'
import { GmsPanel } from './GmsPanel'
import { OgunPanel } from './OgunPanel'
import { KeysPanel } from './KeysPanel'
import { MidiOutPanel } from './MidiOutPanel'
import { FlexPanel } from './FlexPanel'
import { SynthPanel } from './SynthPanel'
import { MiniPanel } from './MiniPanel'
import { SlicePanel } from './SlicePanel'
import { openSlices } from './sliceTools'
import { FmPanel } from './fmPanel'
import { Harmonic } from './Harmonic'
import { nativeEnabled } from './unitNative'
import { DrumPanel } from './drumPanel'
import { useMemo, useState, type PointerEvent } from 'react'
import { ChevronLeft, ChevronRight, FolderOpen, PencilLine, Play, Volume2 } from 'lucide-react'
import { Frame, type Windows } from './Windows'
import { drag, Knob, Tool, usePopup, Wave } from './controls'
import { ChannelKnob, mixerLevel, type MixerControls } from './MixerLevel'
import { chTarget, matches } from './automation'
import { waveControls, waveValue } from './directWaveControls'
import { type Channel, type Project, clamp, uid, type Voice, type Pattern } from './model'
import { kits, synths, type Edit } from './project'
import { noteName } from './editorsTimeline'
import { percussion } from './audioVoices'
import type { Transport } from './session'
import { ModPanel } from './ModPanel'
import { hasModPanel, modFor, oscTimeScale, oscTimeValue } from './oscControls'
import { SamplerPrePanel } from './SamplerPrePanel'
import { EnvelopePanel, StretchPanel } from './samplerPanel'
import { ChannelFunctionsPanel } from './ChannelFunctionsPanel'
import type { SamplerSettings } from './samplerSettings'

function Keyboard({transport,root,setRoot,zone,setZone}:{
  transport:Transport;root?:number;setRoot:(n:number)=>void
  zone?:[number,number];setZone?:(lo:number,hi:number,g:string)=>void
}) {
  const [base,move]=useState(()=>zone?clamp(Math.floor((root??60)/12)*12-24,0,84):36)
  const off=(n:number)=>!!zone&&(n<zone[0]||n>zone[1])
  const dark=(n:number)=>[1,3,6,8,10].includes(n%12)
  const keys=Array.from({length:Math.min(49,128-base)},(_,i)=>i+base)
  const whites=keys.filter(n=>!dark(n)).length
  const on=(e:PointerEvent,pitch:number)=>{
    const id='pointer'+e.pointerId
    const rect=e.currentTarget.getBoundingClientRect()
    const velocity=clamp((e.clientY-rect.top)/rect.height,.05,1)
    let current=pitch
    const parent=e.currentTarget.parentElement
    transport.keyDown(id,pitch,velocity)
    drag(e,(_,__,point)=>{
      const node=document.elementFromPoint(point.clientX,point.clientY)
      if(!node||node.parentElement!==parent)return
      const key=Number(node.getAttribute('data-key'))
      if(key===current||!node.hasAttribute('data-key'))return
      transport.keyUp(id)
      transport.keyDown(id,key,velocity)
      current=key
    },()=>transport.keyUp(id))
  }
  let white=0
  const positions=keys.map(pitch=>{
    const black=dark(pitch)
    const x=(white+(black?0:.5))/whites
    if(!black)white++
    return {pitch,black,x}
  })
  return <>
    {setZone&&<div className="dw-key-zone" title="Drag to mark a key zone · Right-click to clear"
      onContextMenu={e=>{e.preventDefault();setZone(0,127,uid())}}
      onWheel={e=>{e.stopPropagation();move(v=>clamp(v+Math.sign(e.deltaY)*12,0,84))}}
      onPointerDown={e=>{
        if(e.button!==0||(e.target as HTMLElement).closest('button'))return
        const r=e.currentTarget.getBoundingClientRect()
        const pick=(clientX:number)=>{
          const x=(clientX-r.left)/r.width
          let found=positions[0]!
          for(const note of positions)if(Math.abs(note.x-x)<Math.abs(found.x-x))found=note
          return found.pitch
        }
        const start=pick(e.clientX),group=uid()
        setZone(start,start,group)
        drag(e,(_,__,ev)=>{const end=pick(ev.clientX);setZone(Math.min(start,end),Math.max(start,end),group)})
      }}>
      <button title="Keyboard octave down" onClick={()=>move(clamp(base-12,0,84))}>‹</button>
      {positions.map(({pitch,x},i)=>{
        const left=i?(x+positions[i-1]!.x)/2:0
        const right=i+1<positions.length?(x+positions[i+1]!.x)/2:1
        return <span key={pitch} style={{left:left*100+'%',width:(right-left)*100+'%'}}
          className={pitch===root?'root':off(pitch)?'off':''}>{pitch%12===0?noteName(pitch):''}</span>
      })}
      <button title="Keyboard octave up" onClick={()=>move(clamp(base+12,0,84))}>›</button>
    </div>}
    <div className="dw-keys">
      {positions.map(({pitch,black,x})=>{
        const width=(black?.64:1)/whites
        return <button key={pitch} data-key={pitch} data-muted={off(pitch)} className={(black?'black':'')+(root===pitch?' root':'')}
          title={noteName(pitch)+(root===undefined?'':root===pitch?' · Root note':' · Right-click to set root note')}
          aria-label={noteName(pitch)} style={{left:(x-width/2)*100+'%',width:width*100+'%'}}
          onContextMenu={e=>{e.preventDefault();if(root!==undefined)setRoot(pitch)}}
          onPointerDown={e=>{if(e.button===0)on(e,pitch)}} onKeyDown={e=>{
            if(e.key==='Enter')transport.keyDown('touchkey',pitch)
          }} onKeyUp={()=>transport.keyUp('touchkey')}>{pitch%12===0?noteName(pitch):''}</button>
      })}
    </div>
  </>
}

interface Props {
  wrapper?:import('./wrapperTools').WrapperTools
  openNative?:()=>void
  controls:MixerControls
  pattern:Pattern;onPattern?:(id:string)=>void;openPiano:(patternId:string,channelId:string)=>void
  win:Windows; project:Project; channel:Channel; edit:Edit; transport:Transport
  sample:(id:string)=>void; replace:(voice:Voice,name:string,c:Channel)=>void; mixer:(i:number)=>void
  editSample:(channel:Channel)=>void; bpm:number
}
export function Sampler({wrapper,pattern,onPattern,openPiano,controls,win,project,channel:c,edit,transport,sample,replace,mixer,editSample,bpm,openNative}:Props) {
  const {menu,rename}=usePopup()
  const [current,show]=useState<'source'|'pre'|'envelope'|'misc'>('source')
  const pre=c.voice==='sample'&&!c.font&&!c.drum&&!c.slices&&!c.granular&&!c.traveller
  const tab=current==='pre'&&!pre?'source':current
  const change=(values:Partial<Channel>,group?:string)=>edit(d=>{
    const ch=d.channels.find(ch=>ch.id===c.id)
    if(!ch)return
    Object.assign(ch,values)
    if(hasModPanel(ch)&&ch.modulation&&(values.attack!==undefined||values.release!==undefined)){
      const state=modFor(ch),scale=oscTimeScale(state[17]!,d.bpm)
      state[18]=-1
      if(values.attack!==undefined)state[20]=oscTimeValue(ch.attack/scale)
      if(values.release!==undefined)state[24]=oscTimeValue(ch.release/scale)
    }
  },group)
  const set=(fields:Partial<SamplerSettings>,group?:string)=>change({sampler:{...c.sampler,...fields}},group)
  const preview=()=>transport.preview(c,c.font?60:c.sampler?.root??60)
  const peaks=useMemo(()=>{
    if(c.peaks)return c.peaks
    if(isPercussion(c.voice)||!kits.some(([kind])=>kind===c.voice))return
    const data=percussion(c.voice as Parameters<typeof percussion>[0],44100)
    return Array.from({length:512},(_,n)=>{
      let max=0
      for(let i=Math.floor(n*data.length/512);i<(n+1)*data.length/512;i++)max=Math.max(max,Math.abs(data[i]!))
      return max
    })
  },[c.peaks,c.voice])
  const start=c.sampleStart??0
  const end=c.sampleEnd??1
  const choose=(voice:Voice)=>{
    show('source')
    if(voice==='sample') sample(c.id)
    else replace(voice,[...kits,...synths].find(([v])=>v===voice)![1],c)
  }
  return <Frame id="sampler" preferred={c.voice==='additive'&&c.additive?.origin?{w:914,h:548}:undefined} win={win} subtitle={c.name} icon={<Volume2 size={14}/>}
    tools={<>
      <Tool title="Instrument settings" active={tab==='source'} onClick={()=>show('source')}>{c.voice==='sample'?'Sample':'Instrument'}</Tool>
      {pre&&<Tool title="Precomputed sample effects" active={tab==='pre'} onClick={()=>show('pre')}>Pre FX</Tool>}
      {!c.slices&&!c.granular&&!c.traveller&&!c.controller&&!c.font&&!c.drum&&!c.native&&<Tool title="Volume envelope and LFO" active={tab==='envelope'} onClick={()=>show('envelope')}>ENV / LFO</Tool>}
      <Tool title="Root key and polyphony" active={tab==='misc'} onClick={()=>show('misc')}>Misc</Tool>
      {wrapper&&wrapper.hasSteps(c)&&<>
        <Tool title="Previous generator preset" onClick={()=>wrapper.step(c,-1)}><ChevronLeft size={12}/></Tool>
        <Tool title="Generator presets" onClick={e=>menu(e,wrapper.presets(c))}>Presets</Tool>
        <Tool title="Next generator preset" onClick={()=>wrapper.step(c,1)}><ChevronRight size={12}/></Tool>
      </>}
    </>}
    menu={e=>menu(e,[
      ...(wrapper?[...wrapper.generator(c),null]:[]),
      {text:'Rename and color…',run:()=>rename({title:'Channel name',value:c.name,color:c.color,save:(name,color)=>change({name,color})})},
      {text:'Open audio…',run:()=>sample(c.id)},
      {text:'Piano roll',hint:'F7',run:()=>win.open('piano')},
      {text:'Mixer track',hint:'F9',run:()=>mixer(c.insert)},
      {text:'Enable main pitch',checked:!c.ignoreMasterPitch,run:()=>change({ignoreMasterPitch:!c.ignoreMasterPitch})},
      {text:'Pitch wheel range · '+(c.bendRange??2)+' st',run:()=>rename({
        title:'Pitch wheel range in semitones (1–48)',value:String(c.bendRange??2),
        save:value=>{if(Number.isFinite(Number(value)))change({bendRange:clamp(Math.round(Number(value)),1,48)})},
      })},
    ])}>
    {tab==='misc'?<>
      <ChannelFunctionsPanel key={c.id} channel={c} controls={controls} project={project} edit={edit} preview={preview}/>
      <Keyboard key={'misc-'+c.id} transport={transport} root={c.sampler?.root??60} setRoot={root=>set({root})}
        zone={[c.misc?.low??0,c.misc?.high??127]} setZone={(low,high,g)=>change({misc:{...c.misc,low,high}},g)}/>
    </>:c.controller?<NoteControllerPanel channel={c} edit={edit} transport={transport} controls={controls}/>:
    c.granular?<GranularPanel key={c.id} channel={c} edit={edit} controls={controls} lanes={project.automation} preview={(ch,pitch)=>transport.preview(ch,pitch??60)} onPick={()=>sample(c.id)}/>:
    c.traveller?<TravellerPanel key={c.id} channel={c} edit={edit} preview={(ch,pitch)=>transport.preview(ch,pitch??60)} onPick={()=>sample(c.id)}/>:
    c.slices?<SlicePanel channel={c} project={project} pattern={pattern} edit={edit} transport={transport}
      openPiano={openPiano} mixer={mixer} editSample={editSample}/>:
    c.drum?<DrumPanel channel={c} edit={edit} transport={transport} project={project}/>:<>
    <div className="dw-sampler-body">
      <div className="dw-row dw-voice">
        <Tool title="Preview channel" onClick={preview}><Play size={13} fill="currentColor"/></Tool>
        <select aria-label="Generator" value={c.voice} onChange={e=>choose(e.target.value as Voice)}>
          {[...kits,...synths].map(([voice,name])=><option key={voice} value={voice}>{name}</option>)}
          <option value="sample">Sampler</option>
          {c.native&&<option value="native">Native plugin</option>}
        </select>
        <Tool title="Load or relink sample" onClick={()=>sample(c.id)}><FolderOpen size={15}/></Tool>
        <span title={c.font?.preset||c.source||c.name}>{c.font?.preset||c.source||c.name}</span>
        <button className="dw-track" onClick={()=>mixer(c.insert)}>FX {c.insert||'M'}</button>
      </div>
      {tab!=='pre'&&!(tab==='envelope'&&hasModPanel(c))&&((c.voice!=='osc3'&&c.voice!=='fm'&&c.voice!=='additive'&&c.voice!=='mini'&&c.voice!=='ogun'&&c.voice!=='gms'&&c.voice!=='transistor'&&!isClassic(c.voice)&&!isPercussion(c.voice)&&c.voice!=='flkeys'&&c.voice!=='midiout'&&c.voice!=='flex')||tab!=='source')&&<div className="dw-knob-bank">
        <label><ChannelKnob title="Channel volume" size={32} channel={c} parameter="volume" controls={controls} lanes={(controls.project??project).automation}/>Vol</label>
        <label><ChannelKnob title="Channel pan" size={32} channel={c} parameter="pan" controls={controls} lanes={(controls.project??project).automation}/>Pan</label>
        <label><Knob title="Pitch" size={32} value={c.tune} min={Math.min(-24,c.tune)} max={Math.max(24,c.tune)} step={1} display={v=>v+' st'} set={(tune,g)=>change({tune},g)}/>Pitch</label>
        <label><ChannelKnob title="Pitch wheel" size={32} channel={c} parameter="bend" controls={controls} lanes={(controls.project??project).automation}/>Bend</label>
        <label><ChannelKnob title="Volume multiplier" size={32} channel={c} parameter="multiplier" controls={controls} lanes={(controls.project??project).automation}/>Gain</label>
        {!c.font&&!c.native&&<>
          <label><Knob title="Attack" size={32} value={Math.sqrt(c.attack/30)} reset={Math.sqrt(.004/30)} step={.001} display={v=>Math.round(v*v*30000)+' ms'} set={(v,g)=>change({attack:v*v*30},g)}/>Attack</label>
          <label><Knob title="Release" size={32} value={Math.sqrt(c.release/30)} reset={Math.sqrt(.18/30)} step={.001} display={v=>Math.round(v*v*30000)+' ms'} set={(v,g)=>change({release:v*v*30},g)}/>Release</label>
        </>}
        <label><ChannelKnob title="Low pass cutoff" size={32} channel={c} parameter="cutoff" controls={controls} lanes={(controls.project??project).automation}/>Cutoff</label>
      </div>}
      {c.directWave&&tab==='source'&&<div className="dw-knob-bank" title="DirectWave envelope · sets the selected stage across all zones">
        {waveControls.map(({key,name,reset})=>{
          const t={insert:c.insert,target:chTarget(c.id,key)}
          const lane=(controls.project??project).automation.find(l=>matches(l,t))
          const display=(x:number)=>key==='dw34'?Math.round(100*x)+'%':Math.round(10000*x**4)+' ms'
          return <label key={key}>{mixerLevel(waveValue(c.directWave,key),lane,controls,value=>
            <Knob title={'DirectWave '+name+' · All zones'} size={27} value={value} reset={reset}
              display={display} set={(x,g)=>controls.change(t,x,g)} menu={e=>controls.menu(e,t)}/>,t)}{name}</label>
        })}
      </div>}
      {c.native?<div className="dw-channel-native">
        <strong>{c.native.name}</strong>
        <span>{nativeEnabled(c.native)?'Active · '+c.native.params.length+' parameter overrides':
          openNative?'Open the installed plugin to enable this channel for this session.':'Open this project in Orion Studio on macOS to use this plugin.'}</span>
        {openNative&&<button onClick={openNative}>{nativeEnabled(c.native)?'Edit instrument…':'Open native plugin…'}</button>}
      </div>:c.font?<div className="dw-sp-font">
        <b>{c.font.preset} · Bank {c.font.bank} · Program {c.font.program}</b>
        <span>{c.font.samples.length} samples · {c.font.zones.length} zones</span>
        <div>{c.font.zones.map((zone,i)=><button type="button" key={i}
          title={noteName(zone.low)+' – '+noteName(zone.high)+' · velocity '+zone.velMin+' – '+zone.velMax}
          onClick={()=>transport.preview(c,Math.round((zone.low+zone.high)/2),(zone.velMin+zone.velMax)/254)}
          style={{left:zone.low/128*100+'%',width:(zone.high-zone.low+1)/128*100+'%',
            bottom:zone.velMin/128*100+'%',height:(zone.velMax-zone.velMin+1)/128*100+'%'}}/>)}
        </div>
      </div> : tab==='envelope'&&hasModPanel(c)?<ModPanel key={c.id} controls={controls} channel={c} bpm={bpm} edit={edit}/>:
      tab==='pre'?<SamplerPrePanel key={c.id} ch={c} set={set} preview={preview}/>:
      tab==='envelope'?<EnvelopePanel ch={c} bpm={bpm} set={set}/>:

      c.voice==='midiout'?<MidiOutPanel channel={c} edit={edit} preview={pitch=>transport.preview(c,pitch)}/> :
      isClassic(c.voice)?<ClassicPanel key={c.id} channel={c} controls={controls} lanes={(controls.project??project).automation} edit={edit} preview={(ch,pitch)=>transport.preview(ch,pitch??60)}/> :
      c.voice==='transistor'?<TransistorPanel key={c.id} onPattern={onPattern} channel={c} controls={controls} lanes={(controls.project??project).automation} edit={edit} preview={(ch,pitch)=>transport.preview(ch,pitch??60)}/> :
      isPercussion(c.voice)?<PercussionPanel key={c.id} onPattern={onPattern} channel={c} controls={controls} lanes={(controls.project??project).automation} edit={edit} preview={(ch,pitch)=>transport.preview(ch,pitch??60)}/> :
      c.voice==='gms'?<GmsPanel key={c.id} channel={c} controls={controls} lanes={(controls.project??project).automation} edit={edit} preview={ch=>transport.preview(ch,60)}/> :
      c.voice==='ogun'?<OgunPanel key={c.id} channel={c} controls={controls} lanes={(controls.project??project).automation} edit={edit} preview={ch=>transport.preview(ch,60)}/> :
      c.voice==='flkeys'?<KeysPanel key={c.id} channel={c} controls={controls} lanes={(controls.project??project).automation} edit={edit} preview={ch=>transport.preview(ch,60)}/> :
      c.voice==='flex'?<FlexPanel channel={c} controls={controls} lanes={(controls.project??project).automation} edit={edit} preview={ch=>transport.preview(ch,60)}/> :
      c.voice==='mini'?<MiniPanel channel={c} controls={controls} lanes={(controls.project??project).automation} edit={edit} preview={ch=>transport.preview(ch,60)}/> :
      c.voice==='fm'?<FmPanel channel={c} controls={controls} lanes={(controls.project??project).automation} edit={edit} preview={pitch=>transport.preview(c,pitch)}/> :
      c.voice==='additive'?<Harmonic key={c.id} channel={c} edit={edit} controls={controls} preview={ch=>transport.preview(ch,60)}/> :
      c.voice==='osc3'?<SynthPanel channel={c} controls={controls} edit={edit} preview={pitch=>transport.preview(c,pitch)}/> : <>
      {c.flex&&<span className="dw-flex-caption">FLEX · {c.flex.pack} / {c.flex.preset} · Substitute instrument</span>}
      {c.sample&&<StretchPanel ch={c} bpm={bpm} set={set}/>}
      <div className="dw-sample-display" title={peaks?'Preview · drag sample edges to trim':'Envelope · preview sound'} onClick={preview}>
        {peaks ? <Wave peaks={peaks}/> :
          <svg viewBox="0 0 400 80" preserveAspectRatio="none">
            <path d={'M0 76 L'+(2+c.attack*60)+' 5 Q'+(65+c.attack*60)+' 38 212 38 L'+(385-c.release*40)+' 38 L399 76'} stroke="currentColor" strokeWidth="2" fill="none"/>
          </svg>}
        {c.sample && (['left','right'] as const).map(side=><div key={side} className={'dw-trim '+side} style={{width:(side==='left'?start:1-end)*100+'%'}}>
          <button title={side==='left'?'Sample start':'Sample end'} onClick={e=>e.stopPropagation()}
            onDoubleClick={()=>change({sampleStart:0,sampleEnd:1})} onPointerDown={e=>{
              const w=e.currentTarget.parentElement!.parentElement!.clientWidth
              const group=uid()
              drag(e,dx=>change(side==='left'?{sampleStart:clamp(start+dx/w,0,end-.001)}:{sampleEnd:clamp(end+dx/w,start+.001,1)},group))
            }}/>
        </div>)}
      </div>
      <div className="dw-row dw-sampler-flags">
        {peaks && <Tool title="Reverse" active={c.reverse} onClick={()=>change({reverse:!c.reverse})}>Reverse</Tool>}
        {c.sample && <>
          {!c.audioClip&&<Tool title="Slice loop" onClick={()=>edit(d=>{
            const ch=d.channels.find(a=>a.id===c.id)
            if(ch)openSlices(ch,d.bpm)
          })}>Slice loop</Tool>}
          <Tool title="Normalize" active={c.normalize} onClick={()=>change({normalize:!c.normalize})}>Normalize</Tool>
          <Tool title="Loop while held" active={c.loopSample} onClick={()=>change({loopSample:!c.loopSample})}>Loop</Tool>
          {pre&&!c.audioClip&&!c.loopSample&&!c.modulation?.[18]&&c.sampler?.sustain===undefined&&
            <Tool title="Play to sample end after note-off. An enabled volume envelope or loop overrides this."
              active={c.sampler?.oneShot} onClick={()=>set({oneShot:!c.sampler?.oneShot})}>One shot</Tool>}
          <button title="Reset selection" onClick={()=>change({sampleStart:0,sampleEnd:1})}>{((c.duration??0)*(end-start)).toFixed(2)} s</button>
        </>}
        <Tool title="Edit audio" onClick={()=>editSample(c)}><PencilLine size={12}/> Edit audio</Tool>
      </div>
    </>}
    </div>
    <Keyboard transport={transport} root={c.font?undefined:c.sampler?.root??60} setRoot={root=>set({root})}/>
    </>}
  </Frame>
}
