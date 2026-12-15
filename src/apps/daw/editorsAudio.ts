import { clipGainAt } from './audioPlan'
import { embeddedBytes } from './media'
import { chTarget, decodeTarget } from './automation'
import { clamp, palette, uid, type Channel, type Clip, type Pattern, type Project } from './model'
import { maxFile } from './persistence'
import { sampleRates, type SamplerSettings } from './samplerSettings'
import { tempoMap, type TempoMap } from './tempo'
import { representsAudio, sourceLength } from './editorsSources'

export type ResizeAudio='trim'|'stretch'|'resample'
export type AudioChange=((d:Project)=>void)|string
type FitOptions={
  mode?:Exclude<ResizeAudio,'trim'>
  left?:boolean
  tune?:number
  sourceBpm?:number
  first?:number
  last?:number
}

export function canCopyAudio(p:Project,sources:Channel[]) {
  if(!sources.length)return
  if(p.channels.length+sources.length>512)return 'A project can hold 512 channels.'
  if(p.patterns.length+sources.length>1024)return 'A project can hold 1,024 patterns.'
  if(p.patterns.reduce((sum,a)=>sum+a.notes.length,sources.length)>250000)return 'A project can hold 250,000 notes.'
  const size=embeddedBytes(sources)+embeddedBytes(p.channels)
  let states=0
  for(const c of p.channels)states+=c.native?.state?.length??0
  for(const bus of p.inserts)for(const fx of bus.effects)if(fx) {
    states+=(fx.impulse?.pcm.length??0)+(fx.nativeState?.length??0)+(fx.native?.state?.length??0)
  }
  if(size>=235*1024*1024||size+states>=maxFile)return 'The embedded samples would exceed the project limit.'
}

// Audio data URLs are immutable. Give the independent source its own rack
// channel, settings, trigger and pattern while retaining the mixer assignment.
export function copyAudio(d:Project,a:Pattern,c:Channel,id:string,clip?:Clip) {
  const root=a.name.replace(/ #\d+$/,'').slice(0,152)
  const names=new Set([...d.patterns,...d.channels].map(row=>row.name))
  let n=2
  while(names.has(root+' #'+n))n++
  const name=root+' #'+n
  const color=palette[d.patterns.length%palette.length]!
  const channel={...c,id:uid(),name,color,sampler:c.sampler&&{...c.sampler},peaks:c.peaks?.slice()}
  d.channels.push(channel)
  const events=a.events?.map(lane=>{
    const source=decodeTarget(lane.target)
    const target=source?.kind==='channel'&&source.id===c.id?chTarget(channel.id,source.key):lane.target
    return {...lane,id:uid(),target,points:lane.points.map(n=>({...n}))}
  })
  d.patterns.push({...a,id,name,color,events,notes:[{...a.notes[0]!,id:uid(),channel:channel.id,group:undefined}]})
  if(clip) {
    const target=d.clips.find(i=>i.id===clip.id)
    if(target)target.pattern=id
  }
}

export function audioSeconds(c:Channel,pitch:number,bpm:number) {
  const {stretch,rate}=sampleRates(c,pitch,bpm)
  return (c.duration??0)*((c.sampleEnd??1)-(c.sampleStart??0))*(1-(c.sampler?.preOffset??0))*stretch/clamp(rate,1/1024,1024)
}

function retime(pattern:Pattern,span:number) {
  const ratio=span/pattern.length
  if(pattern.events)pattern.events=pattern.events.map(lane=>({...lane,
    points:lane.points.map(n=>({...n,step:Math.min(span,n.step*ratio)})),
  }))
  pattern.length=span
}

// Compute every move from one immutable drag snapshot. Scaling the existing
// offsets together with lengths keeps slices aligned with the source audio.
export function audioPlan(p:Project,a:Pattern,c:Channel,clip?:Clip,clock:TempoMap=tempoMap(p)) {
  const note=a.notes[0]!
  const length=sourceLength(a,true)
  const focus=clip??p.clips.find(row=>row.pattern===a.id)
  const start=focus?.start??0
  const offset=(focus?.offset??0)%length
  const trigger=start-offset
  const seconds=clock.time(trigger+length)-clock.time(trigger)
  const shared=p.patterns.some(row=>row!==a&&row.id!==a.id&&row.notes.some(n=>n.channel===c.id))||
    !!p.layers?.some(rack=>rack.source===c.id||rack.branches.some(b=>b.target===c.id))
  const guard=!c.sample||!c.duration?'Relink the audio in Channel settings to edit this source.':
    shared?'Another pattern or MIDI layer plays this channel. Use Make unique as sample to edit a separate copy.':
    note.start||note.slide?'Move the sample trigger to the start of its pattern before stretching.':undefined
  const instances=[p,...p.alternates??[]].map(row=>row.clips.flatMap((item,index)=>item.pattern===a.id?[{item,index}]:[]))
  const count=instances.reduce((n,rows)=>n+rows.length,0)
  let min=1/1024/length,max=1e6/length
  for(const rows of instances)for(const {item} of rows) {
    min=Math.max(min,1e-7/item.length)
    max=Math.min(max,1e6/Math.max(item.length,item.offset??0,item.fadeIn??0,item.fadeOut??0))
  }
  function change(values:Partial<Channel>):AudioChange {
    if(guard)return guard
    return d=>{
      const target=d.channels.find(ch=>ch.id===c.id)
      if(target)Object.assign(target,values)
    }
  }
  function fit(span:number,{mode='stretch',left,tune=c.tune,sourceBpm,first=c.sampleStart??0,last=c.sampleEnd??1}:FitOptions={}):AudioChange {
    if(guard)return guard
    const ratio=span/length
    const at=start+(left&&focus?focus.length*(1-ratio):0)
    if(!Number.isFinite(ratio)||ratio<min||ratio>max||at< -1e-7||at>1e6)
      return 'Choose a length that keeps all linked clips within the Playlist.'
    if(first<0||last>1||last<=first)return 'The end of the sample must follow the start.'
    const onset=at-offset*ratio
    const desired=clock.time(onset+span)-clock.time(onset)
    // The stretch cache processes once at project BPM. Resample uses
    // the local rate at the point where playback starts (also on a slice).
    const bpm=mode==='stretch'?p.bpm:clock.bpm(at)
    const sampler:SamplerSettings={...c.sampler,mode,beats:undefined,sourceBpm:sourceBpm??c.sampler?.sourceBpm??p.bpm,time:1}
    const next={...c,tune,sampler,sampleStart:first,sampleEnd:last}
    const base=audioSeconds(next,note.pitch,bpm)
    const time=desired/base
    const product=time*sampler.sourceBpm!
    if(!Number.isFinite(time)||product<10*.125-1e-8||product>522*8+1e-8)
      return 'This duration is outside the available stretch range. Try a closer fit.'
    // Adjust the reference tempo only for ratios outside the Time knob.
    sampler.sourceBpm=clamp(product/clamp(time,.125,8),10,522)
    sampler.time=clamp(product/sampler.sourceBpm,.125,8)
    if(Math.abs(audioSeconds(next,note.pitch,bpm)-desired)>1e-5)
      return 'The playback speed is out of range. Reduce the pitch first.'
    return d=>{
      const target=d.channels.find(ch=>ch.id===c.id)
      const pattern=d.patterns.find(t=>t.id===a.id)
      if(!target||!pattern?.notes[0])return
      Object.assign(target,{tune,sampler:{...sampler},sampleStart:first,sampleEnd:last})
      retime(pattern,span)
      pattern.notes[0].length=span
      instances.forEach((rows,i)=>{
        if(!rows.length)return
        const row=i?d.alternates?.[i-1]:d
        if(!row)return
        for(const {index,item} of rows) {
          const copy=row.clips[index]
          if(!copy||copy.id!==item.id||copy.pattern!==a.id)continue
          if(i===0&&item.id===focus?.id)copy.start=Math.max(0,at)
          copy.length=item.length*ratio
          if(item.offset!==undefined)copy.offset=item.offset*ratio
          if(item.fadeIn!==undefined)copy.fadeIn=item.fadeIn*ratio
          if(item.fadeOut!==undefined)copy.fadeOut=item.fadeOut*ratio
        }
      })
    }
  }
  function resize(size:number,left:boolean,mode:Exclude<ResizeAudio,'trim'>) {
    return fit(length*size/(focus?.length??length),{left,mode})
  }
  function trim(first:number,last:number) {
    const factor=(last-first)/((c.sampleEnd??1)-(c.sampleStart??0))
    const span=clock.step(clock.time(trigger)+seconds*factor)-trigger
    return fit(span,{first,last,mode:c.sampler?.mode??'resample'})
  }
  function natural() {
    const clean={...c,sampler:{...c.sampler,mode:'stretch' as const,time:1,sourceBpm:p.bpm,beats:undefined}}
    const span=clock.step(clock.time(trigger)+audioSeconds(clean,note.pitch,p.bpm))-trigger
    return fit(span,{sourceBpm:p.bpm})
  }
  function match(bpm:number,mode:Exclude<ResizeAudio,'trim'>) {
    if(!Number.isFinite(bpm)||bpm<10||bpm>522)return 'Original tempo must be between 10 and 522 BPM.'
    const duration=(c.duration??0)*((c.sampleEnd??1)-(c.sampleStart??0))*(1-(c.sampler?.preOffset??0))
    return fit(duration*bpm/15,{mode,sourceBpm:bpm})
  }
  return {a,c,clip,guard,shared,length,seconds,count,fit,resize,trim,natural,match,change}
}

export type AudioPlan=ReturnType<typeof audioPlan>

// The Wave editor and browser replace a channel in place. Preserve manual
// trims, offsets and gain envelopes. Only full triggers follow a new duration.
export function refreshAudioClips(d:Project,source:Channel,next:Channel) {
  if(!next.duration||next.voice!=='sample'||source.voice!=='sample')return
  refreshAudioBatch(d,new Map([[source.id,{source,next}]]))
}

// Index the shared arrangements once when changing many clip channels at
// once. A full scan of every placement per source is costly on long edits.
export function refreshAudioBatch(d:Project,changes:Map<string,{source:Channel;next:Channel}>) {
  const clock=tempoMap(d)
  const clips=new Map<string,Clip[]>(),focuses=new Map<string,Clip>()
  for(const row of [d,...d.alternates??[]])for(const clip of row.clips) {
    const list=clips.get(clip.pattern)??[]
    list.push(clip)
    clips.set(clip.pattern,list)
    if(row!==d)continue
    const first=focuses.get(clip.pattern)
    if(!first||first.offset&&!clip.offset)focuses.set(clip.pattern,clip)
  }
  for(const a of d.patterns) {
    const note=a.notes[0]
    if(a.notes.length!==1||!note)continue
    const pair=changes.get(note.channel)
    if(!pair?.next.duration||!representsAudio(a,pair.source))continue
    const {next}=pair
    const old=sourceLength(a,true)
    if(note.start||note.slide||Math.abs(old-note.length)>1e-7)continue
    const focus=focuses.get(a.id)
    const start=focus?.start??0
    const anchor=start-(focus?.offset??0)%old
    const bpm=next.sampler?.mode==='stretch'?d.bpm:clock.bpm(start)
    const span=clamp(clock.step(clock.time(anchor)+audioSeconds(next,note.pitch,bpm))-anchor,1/1024,1e6)
    const previous=a.length
    retime(a,span)
    note.length=span
    for(const clip of clips.get(a.id)??[]) {
      if(clip.offset||!(Math.abs(clip.length-old)<1e-7||clip.length===previous))continue
      clip.length=span
    }
  }
}

// A tempo ramp changes the horizontal position of each transient. Work in
// elapsed seconds inside every trigger, including a chased first slice.
export function clipProbe(a:Pattern,c:Channel,clip:Clip,bpm:number,clock:TempoMap,gain=true,fades=true) {
  const note=a.notes[0]
  const low=c.sampleStart??0,high=c.sampleEnd??1
  const offset=clip.offset??0
  const preview={...clip,gain:gain?clip.gain:1,fadeIn:fades?clip.fadeIn:0,fadeOut:fades?clip.fadeOut:0}
  const length=sourceLength(a,true)
  let onset=NaN,time=0,duration=0
  return (x:number)=>{
    if(!note||!c.duration)return
    const position=Math.min(x,clip.length*(1-1e-9))
    const cycle=Math.floor((offset+position)/length)
    const start=clip.start-offset+cycle*length+note.start
    if(start!==onset) {
      onset=start
      time=clock.time(onset)
      duration=audioSeconds(c,note.pitch,c.sampler?.mode==='stretch'?bpm:clock.bpm(Math.max(onset,clip.start)))
    }
    const step=clip.start+position
    const phase=(clock.time(step)-time)/duration
    if(phase>=0&&(phase<1||c.loopSample)&&(step<onset+note.length||note.length<=1&&!c.loopSample)) {
      const from=c.sampler?.preOffset??0
      const t=from+(phase%1)*(1-from)
      return {index:low+(high-low)*(c.reverse?1-t:t),gain:clipGainAt(preview,step)}
    }
  }
}

export function timedPeaks(a:Pattern,c:Channel,clip:Clip,bpm:number,clock:TempoMap,resolution:number,gain=true,fades=true) {
  const peaks=c.peaks
  if(!a.notes[0]||!peaks?.length||!c.duration)return ''
  const probe=clipProbe(a,c,clip,bpm,clock,gain,fades)
  const count=clamp(Math.ceil(resolution),16,1024)
  const top:string[]=[],bottom:string[]=[]
  for(let i=0;i<=count;i++) {
    const x=clip.length*i/count
    const point=probe(x)
    let value=0
    if(point) {
      const peak=peaks[clamp(Math.floor(point.index*peaks.length),0,peaks.length-1)]!
      value=Math.round(Math.min(1,peak*point.gain)*49)
    }
    const at=Number(x.toFixed(6))+','
    top.push(at+(50-value))
    bottom.push(at+(50+value))
  }
  return 'M'+top.concat(bottom.reverse()).join('L')+'Z'
}

// Build an independent trigger and channel once per stretch drag. Each
// resize derives from the same snapshot, preserving source offsets, fades,
// mixer assignments and event identities through a coalesced undo.
export function variantStretch(p:Project,a:Pattern,c:Channel,clip:Clip,clock=tempoMap(p),selected=new Set([clip.id])) {
  const issue=canCopyAudio(p,[c])
  if(issue)return issue
  const index=p.clips.findIndex(t=>t.id===clip.id)
  if(index<0)return 'Select an audio clip on the Playlist.'
  const id=uid()
  const variant={...clip}
  const view={...p,patterns:p.patterns.slice(),channels:p.channels.slice(),clips:p.clips.slice()}
  view.clips[index]=variant
  copyAudio(view,a,c,id,variant)
  const indices:number[]=[index]
  p.clips.forEach((item,n)=>{
    if(item.pattern===a.id&&index!==n&&selected.has(item.id)) {
      indices.push(n)
      view.clips[n]={...item,pattern:id}
    }
  })
  const trigger=view.patterns.at(-1)!,channel=view.channels.at(-1)!
  const plan=audioPlan(view,trigger,channel,variant,clock)
  function attach(change:AudioChange):AudioChange {
    if(typeof change==='string')return change
    return draft=>{
      const item=draft.clips[index]
      if(!item||item.id!==clip.id)return
      if(item.pattern===a.id) {
        draft.patterns.push({...trigger,notes:trigger.notes.map(n=>({...n}))})
        draft.channels.push({...channel})
        for(const n of indices) {
          const row=draft.clips[n]
          if(row?.id===p.clips[n]!.id)row.pattern=id
        }
      }
      if(item.pattern===id)change(draft)
    }
  }
  return {
    id,
    change:(values:Partial<Channel>)=>attach(plan.change(values)),
    fit:(span:number,options:FitOptions)=>attach(plan.fit(span,options)),
    resize:(size:number,left:boolean,mode:Exclude<ResizeAudio,'trim'>)=>attach(plan.resize(size,left,mode)),
  }
}

export type ClipSwitch='on'|'off'|'flip'
export type ClipSourceSettings={
  increment?:boolean; tune?:number; pan?:number; reverse?:ClipSwitch
  resize?:{mode:'stretch'|'resample';length:number}
}
export const switchValue=(value:boolean|undefined,setting:ClipSwitch)=>setting==='flip'?!value:setting==='on'

// Selected clip properties must not change other instances, including those
// in other arrangements. Reuse one source per selected group and fork only
// where there is still another consumer of the previous settings.
export function selectedAudio(p:Project,selected:Set<string>,audio:Map<string,Channel>,clock:TempoMap,
  action:'lower'|'raise'|'reverse'|ClipSourceSettings,current:string) {
  const values:ClipSourceSettings=typeof action!=='string'?action:action==='reverse'?{reverse:'flip'}:
    {increment:true,tune:action==='raise'?1:-1}
  const groups=new Map<string,Clip[]>()
  for(const item of p.clips)if(selected.has(item.id)&&audio.has(item.pattern)) {
    if(!groups.has(item.pattern))groups.set(item.pattern,[])
    groups.get(item.pattern)!.push(item)
  }
  if(!groups.size)return 'Select at least one audio clip.'
  const patterns=new Map(p.patterns.map(a=>[a.id,a]))
  if(values.resize&&[...groups.values()].reduce((n,items)=>n+items.length,0)!==1)
    return 'Choose one audio clip to change its duration.'
  const edits:((d:Project)=>void)[]=[],copies:Channel[]=[]
  let id:string|undefined
  for(const [key,clips] of groups) {
    const c=audio.get(key)!,a=patterns.get(key)!
    const tune=values.tune===undefined?c.tune:clamp(values.tune+(values.increment?c.tune:0),-120,120)
    const next:Partial<Channel>={}
    if(values.pan!==undefined) {
      const pan=clamp(values.pan+(values.increment?c.pan:0),-1,1)
      if(pan!==c.pan)next.pan=pan
    }
    if(values.reverse&&switchValue(c.reverse,values.reverse)!==!!c.reverse)next.reverse=!c.reverse
    const patch=Object.keys(next).length>0
    const stretch=values.resize||tune!==c.tune
    if(!stretch&&!patch)continue
    const linked=audioPlan(p,a,c,clips[0],clock)
    const unique=linked.count>clips.length||linked.shared
    if(unique)copies.push(c)
    const plan=unique?variantStretch(p,a,c,clips[0]!,clock,selected):linked
    if(typeof plan==='string')return plan
    if('id' in plan&&(key===current||groups.size===1))id=plan.id
    if(stretch){
      const length=values.resize?linked.length*values.resize.length/clips[0]!.length:linked.length
      const op=plan.fit(length,{tune,mode:values.resize?.mode})
      if(typeof op==='string')return op
      edits.push(op)
    }
    if(patch){
      const op=plan.change(next)
      if(typeof op==='string')return op
      edits.push(op)
    }
  }
  const issue=canCopyAudio(p,copies)
  if(issue)return issue
  return {id,apply:(d:Project)=>{for(const op of edits)op(d)}}
}

// A grouped stretch applies one ratio per gesture and one transform per
// source. In copy mode only the selected instances share the new source.
export function stretchSelection(p:Project,focus:Clip,selected:Set<string>,patterns:Map<string,Pattern>,
  audio:Map<string,Channel>,copy:boolean,clock:TempoMap) {
  const groups=new Map<string,Clip[]>([[focus.pattern,[focus]]])
  if(selected.has(focus.id))for(const item of p.clips) {
    if(item.id===focus.id||!selected.has(item.id)||!audio.has(item.pattern))continue
    if(!groups.has(item.pattern))groups.set(item.pattern,[])
    groups.get(item.pattern)!.push(item)
  }
  const ids=new Set<string>()
  const indices=new Map(p.clips.map((c,i)=>[c.id,i]))
  const plans:Array<{clips:Clip[];resize:AudioPlan['resize']}>=[]
  const copies:Channel[]=[]
  let id:string|undefined
  for(const [pattern,clips] of groups) {
    const a=patterns.get(pattern),c=audio.get(pattern)
    if(!a||!c)return 'The selected sample is no longer available.'
    const clip=clips[0]!
    for(const x of clips)ids.add(x.id)
    const linked=audioPlan(p,a,c,clip,clock)
    const unique=copy&&(linked.shared||linked.count>clips.length)
    if(unique)copies.push(c)
    const plan=unique?variantStretch(p,a,c,clip,clock,ids):linked
    if(typeof plan==='string')return plan
    if('id' in plan&&clip.id===focus.id)id=plan.id
    plans.push({clips,resize:plan.resize})
  }
  const issue=canCopyAudio(p,copies)
  if(issue)return issue
  return {id,ids,resize(size:number,left:boolean,mode:Exclude<ResizeAudio,'trim'>):AudioChange {
    const ratio=size/focus.length
    const edits:Array<(d:Project)=>void>=[]
    for(const plan of plans) {
      if(left&&plan.clips.some(item=>item.start+item.length*(1-ratio)<-1e-7))
        return 'One of the selected clips would start before the Playlist.'
      const op=plan.resize(plan.clips[0]!.length*ratio,left,mode)
      if(typeof op==='string')return op
      edits.push(op)
    }
    return d=>{
      for(const change of edits)change(d)
      if(left)for(const {clips} of plans)for(const item of clips) {
        const row=d.clips[indices.get(item.id)!]
        if(row?.id===item.id)row.start=Math.max(0,item.start+item.length*(1-ratio))
      }
    }
  }}
}
