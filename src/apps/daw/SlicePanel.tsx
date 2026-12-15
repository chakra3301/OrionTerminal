import { useCallback, useEffect, useRef, useState, type MouseEvent } from 'react'
import { AudioLines, ChevronDown, ChevronLeft, ChevronRight, FileAudio, FolderOpen, GripVertical, PencilLine, Piano, Play, Save, Scissors, Square } from 'lucide-react'
import { Knob, Tool, usePopup, type MenuItem } from './controls'
import { cloneSlices, type SlicePatch, type SliceRegion } from './formatsSlices'
import { clamp, makeChannel, makePattern, uid, type Channel, type Pattern, type Project } from './model'
import { embeddedBytes, prepareAudio, setSample } from './media'
import { audioExt, writeExport } from './persistence'
import type { Edit } from './project'
import type { Transport } from './session'
import { loadWave, waveFile } from './waveAudio'
import type { Wave } from './waveData'
import { cueWave, extractRegion } from './sliceAudio'
import {
  addMarker, alignSlice, assignKeys, cueEnd, decodedRange, detectSlices, dropMarker, dumpSlices, findSlice,
  framesIn, fromCues, grooves, moveMarker, openSlices, remapKey, sampleInfo, setBeats, sliceByGrid, sliceLabel,
  sliceScore, updateSlices, type Groove, type SliceSelection,
} from './sliceTools'
import { keyText, SliceDeck, SliceFader, SliceWave, TriggerKeys } from './sliceView'
import './slice.css'

type Props={
  channel:Channel;project:Project;pattern:Pattern;edit:Edit;transport:Transport
  openPiano:(patternId:string,channelId:string)=>void;editSample:(channel:Channel)=>void;mixer:(index:number)=>void
}
const ms=(n:number)=>Math.min(100,n)+' ms'
const round=(n:number)=>Number(n.toFixed(2))
const fit=(p:SlicePatch,bpm:number)=>clamp(p.bpm/bpm,.25,4)
const tones=['Kick','Snare','Hi-hat','Open hat','Clap','Tom','Rim','Crash','Shaker','Percussion','Bass','Vocal']
const numbers=Array.from({length:128},(_,i)=>i)
const errorText=(e:unknown)=>e instanceof Error?e.message:String(e)

export function SlicePanel({project,channel:c,pattern,transport,edit,openPiano,editSample,mixer}:Props) {
  const p=c.slices!
  const duration=c.duration??0
  const total=framesIn(duration,p)
  const {menu,message,rename}=usePopup()
  const input=useRef<HTMLInputElement>(null)
  const [wave,setWave]=useState<Wave>()
  const [failure,setFailure]=useState('')
  const [loading,setLoading]=useState(false)
  const [auto,setAuto]=useState(false)
  const [sync,setSync]=useState(false)
  const [learn,setLearn]=useState(false)
  const [sensitivity,setSensitivity]=useState(.6)
  const [selected,select]=useState(0)
  const [extended,extend]=useState(0)
  const [playing,light]=useState(-1)
  const [previewing,show]=useState(false)
  const last=Math.max(0,p.regions.length-1)
  const current=clamp(selected,0,last)
  const first=clamp(Math.min(current,extended),0,last)
  const end=clamp(Math.max(current,extended),0,last)
  const selection:SliceSelection=[first,end]
  const range=first<end?selection:undefined
  const value=p.regions[current]
  const key=value?.key??p.firstKey
  const active=useRef<AbortController|null>(null)
  const pending=useRef(0)
  const job=useRef(0)
  const label=c.name.replace(/\.[a-zA-Z0-9]{2,5}$/,'').slice(0,120)
  const warn=(e:unknown)=>message('Loop slicer',errorText(e))
  const stop=useCallback(()=>{
    active.current?.abort()
    active.current=null
    window.clearTimeout(pending.current)
    light(-1)
    show(false)
  },[])
  const choose=(index:number,shift=false)=>{
    if(shift)extend(index)
    else{select(index);extend(index)}
  }
  useEffect(()=>{
    let alive=true
    setWave(undefined)
    setFailure('')
    setLoading(false)
    choose(0)
    if(c.sample)void loadWave(c).then(w=>{if(alive)setWave(w)}).catch(e=>{if(alive)setFailure(errorText(e))})
    return ()=>{alive=false;stop();job.current++}
  },[c.id,c.sample,stop])
  function commit(next:SlicePatch,group?:string,rewrite=false) {
    edit(d=>{
      const ch=d.channels.find(x=>x.id===c.id)
      if(!ch?.slices)return
      ch.slices=next
      if(auto&&rewrite)dumpSlices(d,pattern.id,ch,'Normal')
    },group)
  }
  function update(run:(patch:SlicePatch)=>void,group?:string,rewrite=false) {
    try {
      const next=cloneSlices(p)
      run(next)
      commit(next,group,rewrite)
    } catch(e){warn(e)}
  }
  const set=(fields:Partial<SlicePatch>,group?:string)=>commit({...p,...fields},group)
  const patchRegion=(index:number,fields:Partial<SliceRegion>)=>update(d=>Object.assign(d.regions[index]!,fields))
  const assign=(midi:number,index=current)=>update(d=>remapKey(d,index,midi),undefined,true)
  const renameSlice=(i:number)=>rename({title:'Slice name',value:sliceLabel(p.regions[i]!,i),save:name=>patchRegion(i,{name})})
  function reverse(index:number) {
    const state=!p.regions[index]?.reverse
    update(d=>{for(let i=index===current?first:index;i<=(index===current?end:index);i++)d.regions[i]!.reverse=state})
  }
  function pulse(index:number) {
    window.clearTimeout(pending.current)
    light(index)
    pending.current=window.setTimeout(()=>light(-1),210)
  }
  useEffect(()=>{
    const trigger=(e:Event)=>{
      const hit=(e as CustomEvent<{channel:string;pitch:number}>).detail
      if(hit?.channel!==c.id)return
      if(learn) {
        setLearn(false)
        assign(hit.pitch)
      } else {
        const i=p.regions.findIndex(r=>r.key===hit.pitch)
        if(i>=0)pulse(i)
      }
    }
    window.addEventListener('orion:slice-hit',trigger)
    return ()=>window.removeEventListener('orion:slice-hit',trigger)
  })
  function audition(index:number) {
    if(index<0||index>=p.regions.length)return
    choose(index)
    if(!c.sample)return
    stop()
    const r=p.regions[index]!
    const span=((p.toEnd?total:cueEnd(p,index,total))-r.start)/p.rate
    if(!(span>0))return
    const controller=active.current=new AbortController()
    const hit=clamp(r.key,0,127)
    const source=r.key===hit?c:{...c,slices:{...p,regions:p.regions.map((row,i)=>i===index?{...row,key:hit}:row.key===hit?{...row,key:128}:row)}}
    transport.preview(source,hit,1,span*p.fit*2**(-c.tune/12)+.2,controller.signal)
    pulse(index)
  }
  function preview() {
    if(!c.sample)return
    if(previewing)return stop()
    stop()
    const controller=active.current=new AbortController()
    const source={...c,id:c.id+'-raw',reverse:false,tune:0,slices:undefined,loopSample:false,sampler:undefined,sampleStart:0,sampleEnd:1}
    const time=performance.now()
    transport.preview(source,60,1,duration,controller.signal)
    show(true)
    const track=()=>{
      if(controller.signal.aborted)return
      const seconds=(performance.now()-time)/1000
      if(seconds>=duration){stop();return}
      light(findSlice(p,seconds*p.rate))
      pending.current=window.setTimeout(track,20)
    }
    track()
  }
  async function load(file:File) {
    if(!file.type.startsWith('audio/')&&!audioExt.test(file.name))return warn('Choose an audio loop, such as a WAV or FLAC file.')
    const task=++job.current
    setLoading(true)
    stop()
    try {
      const sample=await prepareAudio(file)
      if(task!==job.current)return
      if(embeddedBytes(project.channels.filter(x=>x.id!==c.id))+sample.sample.length>=235*1024*1024)
        throw new Error('This sample exceeds the portable project limit.')
      const ready:Channel={...c,slices:cloneSlices(p)}
      setSample(ready,sample,true)
      if(!c.sample&&p.regions.length)updateSlices(c,ready,false)
      else {
        delete ready.slices
        openSlices(ready,project.bpm)
        const patch=ready.slices!
        if(sample.cues)fromCues(patch,sample.cues,sample.duration)
        else detectSlices(patch,framesIn(sample.duration,patch),await loadWave(ready),sensitivity)
        if(sync)patch.fit=fit(patch,project.bpm)
      }
      if(task!==job.current)return
      edit(d=>{
        const ch=d.channels.find(t=>t.id===c.id)
        if(!ch?.slices)return
        setSample(ch,sample,true)
        ch.slices=ready.slices
        if(auto)dumpSlices(d,pattern.id,ch,'Normal')
      })
    } catch(e){if(task===job.current)warn(e)}
    finally{if(task===job.current)setLoading(false)}
  }
  async function output(kind:'wav'|'region'|'rack',index=current) {
    if(!wave)return
    try {
      if(kind==='wav')return await writeExport(label+' - markers','wav',await cueWave(wave,p,total))
      const region=p.regions[index]!
      const pcm=extractRegion(wave,p,index,total,region.reverse!==c.reverse)
      const audio=waveFile(pcm)
      const name=(label+' - '+sliceLabel(region,index)).slice(0,155)
      if(kind==='region')return await writeExport(name,'wav',audio)
      if(project.channels.length>=512)throw new Error('The rack already has 512 channels.')
      const sample=await prepareAudio(new File([audio],name+'.wav',{type:'audio/wav'}))
      if(embeddedBytes(project.channels)+sample.sample.length>=235*1024*1024)throw new Error('This slice exceeds the portable project limit.')
      const next=makeChannel('sample',name,c.insert)
      setSample(next,sample,true)
      next.color=c.color
      next.attack=0
      next.sampler={root:clamp(region.key,0,127)}
      edit(d=>d.channels.push(next))
    } catch(e){warn(e)}
  }
  function save(e:MouseEvent) {
    menu(e,[
      {text:'Save loop with WAV markers',disabled:!wave,run:()=>void output('wav')},
      {text:'Save selected slice',disabled:!wave||!value,run:()=>void output('region')},
      {text:'Copy slice to new channel',disabled:!wave||!value,run:()=>void output('rack')},null,
      {text:'Edit loop waveform…',disabled:!c.sample,run:()=>editSample(c)},
      {text:'Switch to standard sampler',run:()=>edit(d=>{
        const ch=d.channels.find(x=>x.id===c.id)
        if(ch)delete ch.slices
      })},
    ])
  }
  function split(frame:number) {
    const next=cloneSlices(p)
    const index=addMarker(next,frame,total)
    if(index<0)return warn('The MIDI range is full. Remove a marker or assign fewer slices.')
    if(next.regions.length!==p.regions.length)commit(next,undefined,true)
    choose(index)
  }
  function remove(index:number) {
    if(p.regions.length<2)return
    update(next=>dropMarker(next,index),undefined,true)
    choose(Math.max(0,index-1))
  }
  function regionMenu(e:MouseEvent,index:number,position?:number) {
    const row=p.regions[index]
    if(!row)return
    choose(index)
    const frame=position??Math.round((row.start+cueEnd(p,index,total))/2)
    menu(e,[
      {text:'Play '+sliceLabel(row,index),hint:keyText(row.key),run:()=>audition(index)},
      {text:'Rename…',run:()=>renameSlice(index)},
      {text:'Reverse',checked:row.reverse,run:()=>reverse(index)},null,
      {text:'Split slice',disabled:p.regions.length>=128,run:()=>split(frame)},
      {text:'Remove marker',disabled:p.regions.length<2,run:()=>remove(index)},null,
      {text:'Assign next MIDI key',checked:learn,run:()=>setLearn(!learn)},
      {text:'Copy slice to new channel',disabled:!wave,run:()=>void output('rack',index)},
      {text:'Save slice as WAV',disabled:!wave,run:()=>void output('region',index)},
    ])
  }
  function markers(edit:(next:SlicePatch)=>void,group?:string) {
    update(edit,group,true)
    choose(0)
  }
  const detect=(s:number,group?:string)=>{
    if(!wave)return
    setSensitivity(s)
    markers(next=>detectSlices(next,total,wave,s),group)
  }
  function sliceMenu(e:MouseEvent) {
    if(!wave)return
    menu(e,[
      {text:'Use embedded WAV markers',run:()=>{
        const cues=sampleInfo(c)?.cues
        if(!cues)return warn('This sample has no embedded markers.')
        markers(next=>fromCues(next,cues,duration))
      }},
      ...([['Dull',.12],['Medium',.6],['Sharp',.95]] as const).map(([name,s])=>({text:name+' auto-slicing',run:()=>detect(s)})),
      null,...([['1/6 beat',6],['1/4 beat',4],['1/3 beat',3],['1/2 beat',2],['Beat',1],['2 beats',.5]] as const).map(([text,n])=>{
        const div=(p.beats||duration*p.bpm/60)*n
        return {text,disabled:div>128,hint:Math.ceil(div)+' slices',run:()=>markers(next=>sliceByGrid(next,total,div))}
      }),
      {text:'Equal divisions…',run:()=>rename({title:'Number of slices (1–128)',value:String(p.regions.length||8),save:n=>{
        if(Number.isInteger(+n)&&+n>0&&+n<=128)markers(next=>sliceByGrid(next,total,+n))
        else warn('Use a whole number from 1 to 128.')
      }})},
      {text:'No slicing',run:()=>markers(next=>sliceByGrid(next,total,1))},null,
      {text:'Snap all to zero crossings',run:()=>update(next=>{
        next.regions.forEach((r,i)=>moveMarker(next,i,alignSlice(r.start,total,wave),total))
      },undefined,true)},
      {text:'Remap all keys from selected note',hint:keyText(key),disabled:key+p.regions.length>128,run:()=>update(next=>assignKeys(next,key),undefined,true)},
      {text:'Map to consecutive MIDI keys',disabled:p.regions.length>128,run:()=>update(next=>assignKeys(next,Math.min(60,128-next.regions.length)),undefined,true)},
    ])
  }
  function dump(mode:Groove,fresh=false) {
    const score=sliceScore(c,project.bpm,mode,range)
    if(!score?.notes.length)return warn('No playable slices in this range. Assign keys first.')
    if(score.skipped)return warn('Some markers are outside MIDI range or overlap. Remap keys or select a playable range.')
    if(fresh&&project.patterns.length>=1024)return warn('This project already has 1,024 patterns.')
    const id=fresh?uid():pattern.id
    edit(d=>{
      if(fresh)d.patterns.push({...makePattern(d.patterns.length+1),name:label,color:c.color,id})
      dumpSlices(d,id,c,mode,range)
    })
    stop()
    openPiano(id,c.id)
  }
  function dumpMenu(e:MouseEvent) {
    menu(e,[
      {text:'Dump to new pattern',hint:range?end-first+1+' slices':'Full loop',run:()=>dump('Normal',true)},null,
      ...grooves.map(mode=>({text:mode,run:()=>dump(mode)})),
    ])
  }
  const tempo=(beats:boolean)=>rename({
    title:beats?'Quarter-note beats in loop':'Original loop BPM',value:String(round(beats?p.beats:p.bpm)),save:n=>{
      const min=beats?.125:10
      if(!(Number(n)>=min&&+n<=999))return warn('Enter a value between '+min+' and 999.')
      update(next=>{
        if(beats)setBeats(next,duration,+n)
        else {next.bpm=+n;next.beats=clamp(+n*duration/60,.125,999)}
        if(sync)next.fit=fit(next,project.bpm)
      },undefined,true)
    },
  })
  const presets=(e:MouseEvent)=>{
    const entries:MenuItem[]=tones.map(name=>({text:name,checked:name===value?.name,run:()=>patchRegion(current,{name})}))
    menu(e,[{text:'Automatic',run:()=>patchRegion(current,{name:''})},null,...entries])
  }
  const fileName=c.source||'Drop an audio loop'
  return <div className="dw-sl" data-daw-channel={c.id} onDragOver={e=>{if(e.dataTransfer.types.includes('Files'))e.preventDefault()}}
    onDrop={e=>{
      const file=e.dataTransfer.files[0]
      if(!file)return
      e.preventDefault()
      e.stopPropagation()
      void load(file)
    }}>
    <input hidden type="file" accept="audio/*,.wav,.flac,.aif,.aiff,.wv,.ogg,.opus" ref={input} onChange={e=>{
      const file=e.target.files?.[0]
      e.target.value=''
      if(file)void load(file)
    }}/>
    <div className="dw-sl-head">
      <Tool title="Open and slice audio" onClick={()=>input.current?.click()}><FolderOpen size={15}/></Tool>
      <button className="name" title={fileName} onClick={()=>input.current?.click()}><span>{fileName}</span></button>
      <Tool title="Save and edit" onClick={save}><Save size={13}/><ChevronDown size={10}/></Tool>
      <button className="tempo" title="Original loop tempo" disabled={!duration} onClick={()=>tempo(false)}>{round(p.bpm)} <small>BPM</small></button>
      <button className="tempo" title="Loop length in beats" disabled={!duration} onClick={()=>tempo(true)}>{round(p.beats)} <small>BEATS</small></button>
      <button className="dw-track" title="Open mixer insert" onClick={()=>mixer(c.insert)}>FX {c.insert||'M'}</button>
    </div>
    <div className="dw-sl-main">
      <div className="dw-sl-properties">
        <div className="dw-sl-controls">
          <Tool title={previewing?'Stop loop':'Audition original loop'} disabled={!c.sample} onClick={preview} active={previewing}>
            {previewing?<Square size={11} fill="currentColor"/>:<Play size={12} fill="currentColor"/>}
          </Tool>
          <Tool title="Edit audio in Wave Editor" disabled={!c.sample} onClick={()=>editSample(c)}><PencilLine size={13}/></Tool>
          <Tool title="Slice by transients or grid" disabled={!wave} onClick={sliceMenu}><Scissors size={14}/> Slice <ChevronDown size={10}/></Tool>
          <Tool title="Dump beat to piano roll" disabled={!value||!duration} onClick={dumpMenu}><Piano size={15}/> Dump <ChevronDown size={10}/></Tool>
        </div>
        <div className="dw-sl-lamps">
          <button aria-pressed={auto} title="Update this channel in the current pattern on load, marker or tempo edits" onClick={()=>setAuto(!auto)}>Auto dump</button>
          <button aria-pressed={sync} title="Fit duration to the current project BPM on load or tempo edits" onClick={()=>{
            setSync(!sync)
            if(!sync)set({fit:fit(p,project.bpm)})
          }}>Auto fit</button>
          <button aria-pressed={!!(p.fadeIn||p.fadeOut)} title="Short edge fades" onClick={()=>set(p.fadeIn||p.fadeOut?{fadeIn:0,fadeOut:0}:{fadeIn:1,fadeOut:3})}>Declick</button>
        </div>
        <div className="dw-sl-region">
          <div>
            <button title="Previous slice" disabled={current===0} onClick={()=>choose(current-1)}><ChevronLeft size={13}/></button>
            <select aria-label="Selected slice" value={current} disabled={!value} onChange={e=>choose(+e.target.value)}>
              {p.regions.map((r,i)=><option key={i} value={i}>{i+1} · {sliceLabel(r,i)}</option>)}
            </select>
            <button title="Next slice" disabled={current===last} onClick={()=>choose(current+1)}><ChevronRight size={13}/></button>
            <button title="Rename slice · Right-click for presets" disabled={!value} onClick={()=>renameSlice(current)} onContextMenu={presets}><PencilLine size={12}/></button>
            <button aria-pressed={!!value?.reverse} disabled={!value} title="Reverse selected slices" onClick={()=>reverse(current)}>Rev</button>
            <select title="Trigger key · right-click a keyboard key to assign" aria-label="Slice trigger key" value={key} disabled={!value} onChange={e=>assign(+e.target.value)}>
              {key>127&&<option value={key}>Off</option>}
              {numbers.map(n=><option key={n} value={n}>{keyText(n)}</option>)}
            </select>
          </div>
          <button className="dw-sl-hit" title="Audition slice · Right-click for slice actions" disabled={!wave||!value}
            onClick={()=>audition(current)} onContextMenu={e=>regionMenu(e,current)}>
            {wave&&value?<><SliceWave wave={wave} view={decodedRange(p,current,total,wave)}/><small>{value.start} fr</small></>:
              <span>{c.sample?'Loading waveform…':'No region'}</span>}
          </button>
        </div>
      </div>
      <div className="dw-sl-faders">
        <SliceFader label="Pitch" title="Slice pitch" display={round(p.tune)+' st'} level={clamp(p.tune/24+.5,0,1)} origin={.5}
          set={(v,g)=>set({tune:round(v*24-12)},g)}/>
        <SliceFader label="Time" title="Time multiplier" display={Math.round(p.fit*100)+'%'} level={Math.log2(p.fit)/4+.5} origin={.5}
          set={(v,g)=>{setSync(false);set({fit:2**(v*4-2)},g)}}/>
        <SliceFader label="Att" title="Slice attack" display={ms(p.fadeIn)} level={Math.sqrt(clamp(p.fadeIn/100,0,1))} origin={0}
          set={(v,g)=>set({fadeIn:Math.round(v*v*100)},g)}/>
        <SliceFader label="Dec" title="Slice decay" display={ms(p.fadeOut)} level={Math.sqrt(clamp(p.fadeOut/100,0,1))} origin={0}
          set={(v,g)=>set({fadeOut:Math.round(v*v*100)},g)}/>
      </div>
    </div>
    {wave&&!loading?<SliceDeck key={c.id+total} patch={p} wave={wave} total={total} current={current} selection={selection}
      playing={playing} choose={choose} audition={audition} split={split} remove={remove} menu={regionMenu}
      shift={(i,pos,group)=>update(next=>moveMarker(next,i,pos,total),group,true)}/>:
      <button className="dw-sl-empty" disabled={loading} onClick={()=>input.current?.click()}>
        <FileAudio size={26}/>
        <b>{loading||c.sample&&!failure?'Decoding loop…':c.source?'Relink '+c.source:'Open or drop a loop'}</b>
        <span>{failure||'Use WAV markers or detect transients automatically'}</span>
      </button>}
    <div className="dw-sl-bottom">
      <AudioLines size={16}/><b>SLICE</b>
      <span>{p.regions.length} regions</span>
      <div className="dw-sl-lamps">
        <button title="Continue playback through the rest of the loop" aria-pressed={p.toEnd} onClick={()=>set({toEnd:!p.toEnd})}>Play to end</button>
        <button title="Assign the next played MIDI key" aria-pressed={learn} disabled={!value} onClick={()=>setLearn(!learn)}>{learn?'Play key…':'Learn'}</button>
      </div>
      <GripVertical size={11}/>
      <button title="Find transient markers at current sensitivity" disabled={!wave} onClick={()=>detect(sensitivity)}>Detect</button>
      <Knob title="Transient sensitivity" value={sensitivity} reset={.6} set={detect} size={23}/>
    </div>
    <TriggerKeys patch={p} current={current} assign={assign} playing={playing} hit={audition}/>
  </div>
}
