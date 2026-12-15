import { memo, useEffect, useMemo, useRef, useState, type MouseEvent } from 'react'
import { AudioWaveform, ChevronDown, CopyPlus, Link2, Play, RefreshCw, Scissors, Settings2, Spline, Square, Unlink } from 'lucide-react'
import { Knob, Tool, usePopup, type MenuItem } from './controls'
import { useSourceDisplays } from './editorsSpectralView'
import { audioPlan, audioSeconds, canCopyAudio, copyAudio, timedPeaks, type AudioChange, type AudioPlan, type ResizeAudio } from './editorsAudio'
import { stepsPerBar, stepsPerBeat, uid, type Channel, type Clip, type Pattern } from './model'
import { lengthFactor, sampleSeconds, sampleTempo } from './samplerSettings'
import { sourceLength } from './editorsSources'
import { tempoMap, type TempoMap } from './tempo'
import { Score } from './editorsPicker'
import type { SliceSource } from './editorsClipSlices'
import type { EditorProps } from './Editors'
import './editorsAudio.css'

export const TimedAudioScore=memo(function TimedAudioScore({a,c,clip,bpm,clock,px,gain,fades}:{
  a:Pattern;c:Channel;clip:Clip;bpm:number;clock:TempoMap;px:number;gain:boolean;fades:boolean
}) {
  const path=timedPeaks(a,c,clip,bpm,clock,clip.length*px*2,gain,fades)
  return <Score path={path} length={clip.length} width={clip.length}/>
})

export type SourceMenu=(e:MouseEvent,a:Pattern,c:Channel,clip?:Clip)=>MenuItem[]
type AudioProps=EditorProps & {
  audio:Map<string,Channel>
  selected:Set<string>
  select:(ids:Set<string>)=>void
  edge:ResizeAudio
  slice:(plan:SliceSource)=>void
  properties:(clip:Clip)=>void
  fitAudio:(plan:AudioPlan,detect:boolean)=>void
  visible:boolean
}
const round=(value:number)=>Number(value.toFixed(3))
const pitchText=(n:number)=>(n>0?'+':'')+round(n)+' st'

export function useAudioClip(props:AudioProps) {
  const {message,menu,rename}=usePopup()
  const {project,pattern,selected,select,selectPattern,openWave,openChannel,previewChannel,edit,audio,edge}=props
  const display=useSourceDisplays(audio,message)
  const clock=useMemo(()=>tempoMap(project),[project.bpm,project.automation,project.mutedTracks])
  const sample=props.visible?audio.get(pattern.id):undefined
  const current=useMemo(()=>{
    if(!sample)return
    const clip=selected.size===1?project.clips.find(c=>selected.has(c.id)&&c.pattern===pattern.id):undefined
    return audioPlan(project,pattern,sample,clip,clock)
  },[project,pattern,sample,selected,clock])
  const mode=edge==='resample'?'resample':'stretch'
  const commit=(mutation:AudioChange,group?:string)=>{
    if(typeof mutation==='string')return message('Audio clip',mutation)
    edit(mutation,group)
  }
  function unique({a,c,clip}:AudioPlan) {
    const issue=canCopyAudio(project,[c])
    if(issue)return message('Make unique as sample',issue)
    const id=uid()
    edit(d=>copyAudio(d,a,c,id,clip))
    selectPattern(id)
    select(new Set(clip?[clip.id]:[]))
  }
  const audition=useRef<{controller:AbortController;timer:number}|undefined>(undefined)
  const [playing,showPlaying]=useState<string>()
  function stop() {
    if(audition.current) {
      window.clearTimeout(audition.current.timer)
      audition.current.controller.abort()
      audition.current=undefined
    }
    showPlaying(undefined)
  }
  useEffect(()=>{stop()},[pattern.id,props.playing,props.visible,project.channels])
  useEffect(()=>()=>{
    if(audition.current) {
      audition.current.controller.abort()
      window.clearTimeout(audition.current.timer)
    }
  },[])
  function preview({a,c,clip}:AudioPlan) {
    stop()
    if(playing===a.id||!previewChannel)return
    const note=a.notes[0]!
    const local=clock.bpm(clip?.start??project.clips.find(t=>t.pattern===a.id)?.start??0)
    const sampler=c.sampler
    const ch=sampler&&sampler.mode!=='stretch'&&(sampler.sourceBpm||sampler.beats)?{
      ...c,sampler:{...sampler,time:lengthFactor(sampler,local,sampleSeconds(c)),sourceBpm:undefined,beats:undefined},
    }:c
    const length=Math.min(180,audioSeconds(ch,note.pitch,project.bpm)+.05)
    const controller=new AbortController()
    audition.current={controller,timer:window.setTimeout(stop,length*1000+40)}
    showPlaying(a.id)
    previewChannel(ch,note.pitch,note.velocity,length,controller.signal)
  }
  function fitAudio(plan:AudioPlan,detect=false) {
    stop()
    props.fitAudio(plan,detect)
  }
  function fitMenu(plan:AudioPlan):MenuItem[] {
    const {length,c}=plan
    const bar=stepsPerBar(project)
    const beat=stepsPerBeat(project)
    const durations=new Map<number,string>([[beat,'1 beat'],[beat*2,'2 beats']])
    for(const i of [1,2,4,8,16,32])durations.set(i*bar,i===1?'1 bar':i+' bars')
    const fit=(span:number)=>commit(plan.fit(span,{mode}))
    return [
      {text:'Detect tempo…',disabled:props.recording,run:()=>fitAudio(plan,true)},
      {text:'Time stretching…',disabled:props.recording,run:()=>fitAudio(plan)},
      {text:'Original duration',run:()=>commit(plan.natural())},
      {text:'Fit to tempo…',hint:round(sampleTempo(c.sampler,sampleSeconds(c))??project.bpm)+' BPM',run:()=>rename({
        title:'Original tempo in BPM',value:String(round(sampleTempo(c.sampler,sampleSeconds(c))??project.bpm)),
        save:value=>commit(plan.match(Number(value),mode)),
      })},
      {text:'Set length in beats…',hint:String(round(length/beat)),run:()=>rename({
        title:'Length in beats',value:String(round(length/beat)),save:value=>fit(Number(value)*beat),
      })},
      ...(props.range&&props.mode==='song'?[{text:'Fit to time selection',run:()=>fit(props.range!.end-props.range!.start)}]:[]),
      null,
      ...[...durations].sort(([a],[b])=>a-b).map(([span,text])=>({
        text,checked:Math.abs(span-length)<1e-6,hint:mode==='stretch'?'Stretch':'Resample',run:()=>fit(span),
      })),
    ]
  }
  function replaceMenu({a,clip}:AudioPlan):MenuItem[] {
    return project.patterns.filter(p=>audio.has(p.id)).map(p=>({
      text:p.name,color:p.color,checked:a.id===p.id,run:()=>{
        if(!clip||a.id===p.id)return
        edit(d=>{
          const target=d.clips.find(row=>row.id===clip.id)
          if(!target)return
          if(!target.offset&&Math.abs(target.length-sourceLength(a,true))<1e-7)target.length=sourceLength(p,true)
          target.pattern=p.id
        })
        selectPattern(p.id)
        select(new Set([clip.id]))
      },
    }))
  }
  const context:SourceMenu=(_e,a,c,clip)=>{
    const plan=audioPlan(project,a,c,clip,clock)
    const uniqueText=clip?'Make unique as sample':'Clone as new sample'
    return [
      ...(clip?[{text:'Clip properties…',hint:'⌥ Double-click',disabled:props.recording,run:()=>{stop();props.properties(clip)}},
        {text:'Slice Playlist clip…',disabled:props.recording,run:()=>{stop();props.slice({...plan,clip})}}]:[]),
      ...(openWave?[
        {text:'Edit audio…',run:()=>openWave(c)},
        {text:'Pitch and time…',run:()=>openWave(c,'warp')},
        {text:'Separate stems…',disabled:props.recording,run:()=>{stop();openWave(c,'stems',clip?.id)}},
      ]:[]),
      ...(previewChannel?[{text:playing===a.id?'Stop preview':'Preview source',run:()=>preview(plan)}]:[]),
      {text:uniqueText,run:()=>unique(plan)},
      ...(clip?[{text:'Select audio source…',disabled:audio.size<2,children:replaceMenu(plan)}]:[]),
      {text:'Fit to tempo…',disabled:props.recording,run:()=>fitAudio(plan)},
      plan.guard?{text:'Time stretching…',run:()=>message('Audio clip',plan.guard!)}:{text:'Time stretching',children:fitMenu(plan)},
      display.menu(c),
      {text:'Audio source',hint:c.name,children:[
        ...(openChannel?[{text:'Channel settings…',run:()=>openChannel(c.id)}]:[]),
        ...(openWave?[{text:'Edit source slices…',run:()=>openWave(c,'slice')}]:[]),
        {text:'Reverse',checked:c.reverse,run:()=>commit(plan.change({reverse:!c.reverse}))},
        {text:'Normalize',checked:c.normalize,run:()=>commit(plan.change({normalize:!c.normalize}))},
      ]},
      null,
    ]
  }
  const strip=current&&<AudioStrip plan={current} beat={stepsPerBeat(project)} mode={mode} playing={playing===pattern.id}
    slice={current.clip&&!props.recording?()=>{stop();props.slice({...current,clip:current.clip!})}:undefined}
    openWave={openWave} openChannel={openChannel} preview={previewChannel?()=>preview(current):undefined}
    unique={()=>unique(current)} swap={audio.size>1&&current.clip?e=>menu(e,replaceMenu(current)):undefined}
    detect={props.recording?undefined:()=>fitAudio(current,true)} fit={e=>menu(e,fitMenu(current))} commit={commit}/>
  return {strip,context,clock,views:display.views,busy:display.busy}
}

function AudioStrip({plan,beat,mode,playing,slice,preview,openChannel,openWave,fit,detect,unique,swap,commit}:{
  plan:AudioPlan;beat:number;mode:string;slice?:()=>void;playing:boolean;preview?:()=>void
  openWave?:EditorProps['openWave'];openChannel?:EditorProps['openChannel']
  fit:(e:MouseEvent)=>void;detect?:()=>void;unique:()=>void;swap?:(e:MouseEvent)=>void
  commit:(change:AudioChange,group?:string)=>void
}) {
  const {a,c,count,clip,guard,shared,length}=plan
  const first=c.sampleStart??0,last=c.sampleEnd??1
  const uniqueText=clip?'Make unique as sample':'Clone as new sample'
  return <div className="daw-ed-audio" role="group" aria-label="Audio clip source">
    {preview&&<Tool title={playing?'Stop audio preview':'Preview audio source'} active={playing} onClick={preview}>
      {playing?<Square size={12} fill="currentColor"/>:<Play size={12} fill="currentColor"/>}
    </Tool>}
    <span className="source" title={c.source??a.name} style={{borderColor:a.color}}>{a.name}</span>
    <span className="duration" title="Source duration on the Playlist">{plan.seconds.toFixed(2)} s</span>
    <span className="linked" title={'Source edits affect all '+count+' linked clips across arrangements.'}>
      <Link2 size={12}/>{count}
    </span>
    <Tool title={uniqueText} onClick={unique}>{clip?<Unlink size={13}/>:<CopyPlus size={13}/>}</Tool>
    {swap&&<Tool title="Select audio source" onClick={swap}><RefreshCw size={12}/></Tool>}
    <i/>
    {openChannel&&<Tool title="Open audio channel settings" onClick={()=>openChannel(c.id)}><Settings2 size={14}/></Tool>}
    {slice&&<Tool title="Slice Playlist clip" onClick={slice}><Scissors size={13}/></Tool>}
    {openWave&&<Tool title="Warp timing and tune notes" onClick={()=>openWave(c,'warp')}><Spline size={14}/></Tool>}
    {openWave&&<Tool title="Open in Wave Editor" onClick={()=>openWave(c)}><AudioWaveform size={15}/></Tool>}
    <i/>
    {detect&&<Tool title="Detect tempo and stretch" onClick={detect}>BPM</Tool>}
    {guard?<span className="guard" title={guard}>{shared?'Shared channel · '+uniqueText:'Channel settings · '+guard}</span>:<>
      <Tool title={'Fit audio length · '+(mode==='resample'?'Repitch':'Keep pitch')} onClick={fit}>
        Fit <b>{round(length/beat)}</b> beats <ChevronDown size={11}/>
      </Tool>
      <i/>
      <span className="param">Pitch</span>
      <Knob title="Audio pitch" min={Math.min(-24,c.tune)} max={Math.max(24,c.tune)} step={1}
        display={pitchText} value={c.tune} set={(tune,g)=>commit(plan.fit(length,{tune}),g)}/>
      <b>{pitchText(c.tune)}</b>
      <span className="param">In</span>
      <Knob title="Sample start" max={Math.max(first,last-.001)} step={.001} value={first}
        set={(n,g)=>commit(plan.trim(n,last),g)}/>
      <b>{Math.round(first*100)}%</b>
      <span className="param">Out</span>
      <Knob title="Sample end" min={Math.min(last,first+.001)} reset={1} step={.001} value={last}
        set={(n,g)=>commit(plan.trim(first,n),g)}/>
      <b>{Math.round(last*100)}%</b>
      <i/>
      <Tool title="Reverse audio" active={c.reverse} onClick={()=>commit(plan.change({reverse:!c.reverse}))}>Rev</Tool>
      <Tool title="Normalize audio" active={!!c.normalize} onClick={()=>commit(plan.change({normalize:!c.normalize}))}>Norm</Tool>
    </>}
  </div>
}
