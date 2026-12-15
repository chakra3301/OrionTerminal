import { clipPeriods } from './editorsSources'
import { makeInsert, makePattern, uid, type Clip, type Project } from './model'
import { decodeTarget } from './automation'
import { renderAudio, renderDefaults, renderSize, type RenderSettings } from './bounce'
import { type TimeRange } from './audioPlan'
import { embeddedBytes, placeAudio, prepareAudio, type Sample } from './media'
import { endOf, split } from './editorsTimeline'
import { setTrack } from './editorsTracks'
import { stepNote } from './project'
import { tempoMap } from './tempo'

export type BounceSettings={
  from:'track'|'song'|'range'
  separate:boolean
  mute:boolean
  format:RenderSettings
}
export function bounceDefaults():BounceSettings {
  return {from:'track',separate:true,mute:true,format:{...renderDefaults,bits:32}}
}
export type BounceTarget={ids:Set<string>;from:BounceSettings['from'];separate:boolean;patterns?:boolean}
export type Print={
  name:string;color:string;clips:Clip[];area:TimeRange;seconds:number;length:number;track:number
  channelId:string;patternId:string;id:string
}
export type BouncePlan={jobs:Print[];format:RenderSettings;mute:boolean;size:number;patterns:boolean}
const mib=1024*1024
const placementCount=(p:Pick<Project,'clips'|'automation'>)=>p.automation.reduce((n,a)=>n+(a.clips?.length??0),p.clips.length)

export function planBounce(p:Project,ids:Set<string>,s:BounceSettings,range?:TimeRange):BouncePlan|string {
  const muted=new Set(p.mutedTracks)
  const groups=new Map<number,Clip[]>()
  const area=s.from==='range'?range:undefined
  if(s.from==='range'&&!area)return 'Select a time range on the ruler first.'
  const occupied=new Set([...muted,...Object.keys(p.tracks??{}).map(Number)])
  for(const a of p.automation)for(const c of a.clips??[])occupied.add(c.track)
  for(const c of p.clips) {
    occupied.add(c.track)
    if(!ids.has(c.id)||c.muted||muted.has(c.track))continue
    if(area&&(endOf(c)<=area.start+1e-7||c.start>=area.end-1e-7))continue
    const row=s.separate?c.track:0
    const group=groups.get(row)
    if(group)group.push(c)
    else groups.set(row,[c])
  }
  if(!groups.size)return 'Select audible audio or pattern clips, or a track containing them.'
  const jobs:Print[]=[]
  const patterns=new Map(p.patterns.map(a=>[a.id,a]))
  const clock=tempoMap(p)
  const format={...s.format,format:'wav',split:false,channels:2} as const
  let extra=groups.size
  for(const [,clips] of [...groups].sort(([a],[b])=>a-b)) {
    clips.sort((a,b)=>a.start-b.start||a.track-b.track)
    const first=clips[0]!,span=area??{start:s.from==='song'?0:first.start,end:clips.reduce((v,c)=>Math.max(v,endOf(c)),0)}
    if(span.end-span.start<1/24-1e-8)return 'Select at least 1/24 step to consolidate.'
    if(area&&s.mute)for(const c of clips) {
      if(c.start<span.start-1e-7)extra++
      if(endOf(c)>span.end+1e-7)extra++
      if((c.start<span.start&&span.start>1e6)||(endOf(c)>span.end&&span.end>1e6))
        return 'A split would exceed the Playlist timeline.'
    }
    const tail=format.tail==='leave'?5:0
    const seconds=clock.time(span.end)-clock.time(span.start)+tail
    const length=tail?clock.step(clock.time(span.end)+tail)-span.start:span.end-span.start
    const mixed=clips.some(c=>c.track!==first.track)
    const source=p.tracks?.[first.track]
    const label=mixed?'Selection':source?.name||'Track '+(first.track+1)
    const color=source?.color??patterns.get(first.pattern)?.color??'#93b8cf'
    const name=label.slice(0,136).replace(/[/\\:*?"<>|]/g,'-')+' (consolidated)'
    let track=-1
    for(let i=1;i<500;i++) {
      const row=(first.track+i)%500
      if(!occupied.has(row)&&!p.tracks?.[row+1]?.grouped){track=row;break}
    }
    if(track<0)return 'No free Playlist tracks. Free a track or combine the selected tracks.'
    occupied.add(track)
    jobs.push({name,color,area:span,clips,track,length,seconds,channelId:uid(),patternId:uid(),id:uid()})
  }
  const local=placementCount(p)+extra
  if(local>100000||local+(p.alternates??[]).reduce((v,a)=>v+placementCount(a),0)>500000)
    return 'There are too many clips to create these audio tracks.'
  return verify(p,jobs,format,s.mute,false)
}

export function planPatternPrint(p:Project,ids:Set<string>,options:RenderSettings):BouncePlan|string {
  const format={...options,format:'wav',split:false,channels:2} as const
  const jobs:Print[]=[]
  const tail=format.tail==='leave'?5:0
  for(const a of p.patterns)if(ids.has(a.id)) {
    const clock=tempoMap(p,'pattern',a.id)
    if(!a.notes.some(n=>!n.muted&&!n.slide&&n.velocity&&n.start<a.length))return 'The pattern “'+a.name+'” is empty.'
    const name=a.name.slice(0,136).replace(/[/\\:*?"<>|]/g,'-')+' (rendered)'
    const seconds=clock.time(a.length)+tail
    const length=tail?clock.step(seconds):a.length
    const clip={id:uid(),pattern:a.id,start:0,length:a.length,track:0}
    jobs.push({name,color:a.color,track:-1,clips:[clip],area:{start:0,end:a.length},seconds,length,
      channelId:uid(),patternId:uid(),id:uid()})
  }
  if(!jobs.length)return 'Select a pattern to render.'
  return verify(p,jobs,format,false,true)
}

function verify(p:Project,jobs:Print[],format:RenderSettings,mute:boolean,patterns:boolean):BouncePlan|string {
  if(jobs.length+p.channels.length>512||jobs.length+p.patterns.length>1024||
    p.patterns.reduce((total,a)=>total+a.notes.length,jobs.length)>250000)
    return 'This project needs more space for the rendered samples. Try rendering fewer clips.'
  let size=0
  for(const {seconds,length} of jobs) {
    if(length>1e6||seconds>1195)return 'Choose a shorter time selection for consolidation.'
    const bytes=renderSize(seconds,format)
    if(bytes>96*mib)return 'A sample would exceed 96 MiB. Choose a shorter range or lower resolution.'
    size+=bytes
  }
  const states=p.channels.reduce((n,c)=>n+(c.native?.state?.length??0),0)+
    p.inserts.reduce((n,b)=>n+b.effects.reduce((v,e)=>v+(e?.native?.state?.length??0)+(e?.nativeState?.length??0)+(e?.impulse?.pcm.length??0),0),0)
  if(states+embeddedBytes(p.channels)+size*4/3+jobs.length*60>=235*mib)
    return 'Embedded audio would exceed the portable project limit. Try fewer tracks or a shorter range.'
  return {jobs,format,mute,size,patterns}
}

// Print the signal immediately before the master strip. Its effects, level,
// pan and EQ will be applied once by the live mixer on playback.
export function printProject(project:Project,job:Print):Project {
  const clips=[...job.clips]
  if(!clips.some(c=>endOf(c)>=job.area.end)) {
    // A ruler selection can intentionally include trailing silence. Keep the
    // requested range inside songLength after isolating this track.
    clips.push({...clips[0]!,id:uid(),muted:true,start:job.area.start,length:job.area.end-job.area.start})
  }
  const ids=new Set(clips.map(c=>c.pattern))
  return {...project,clips,patterns:project.patterns.filter(a=>ids.has(a.id)),alternates:[],
    inserts:[{...makeInsert(0),volume:1},...project.inserts.slice(1)],
    automation:project.automation.filter(a=>{
      if(a.insert!==0)return true
      const dest=decodeTarget(a.target)
      return dest?.kind==='channel'||dest?.kind==='global'
    }),
  }
}

// A left-channel thumbnail cannot distinguish silence from a hard-right
// signal. Read the interleaved stereo WAV in bounded chunks before muting
// any source, especially when a solo or an external MIDI device is active.
export async function hasSignal(data:Blob,bits:16|24|32,signal:AbortSignal) {
  const block=1024*1024
  for(let pos=44;pos<data.size;pos+=block) {
    signal.throwIfAborted()
    const bytes=await data.slice(pos,pos+block).arrayBuffer()
    if(bits===32?new Float32Array(bytes).some(n=>n!==0):new Uint8Array(bytes).some(n=>n!==0))return true
  }
  return false
}

export async function renderPrints(p:Project,plan:BouncePlan,signal:AbortSignal,status:(s:string)=>void) {
  const samples:Sample[]=[]
  for(const job of plan.jobs) {
    signal.throwIfAborted()
    const update=(text:string)=>status((samples.length+1)+' / '+plan.jobs.length+' · '+job.name+' · '+text)
    const data=await renderAudio(printProject(p,job),plan.patterns?'pattern':'song',job.clips[0]!.pattern,
      plan.patterns?undefined:job.area,plan.format,signal,update)
    signal.throwIfAborted()
    update('Preparing waveform…')
    if(!await hasSignal(data,plan.format.bits,signal))
      throw new Error(job.name+' rendered silence. Check solo, mute, instrument routing and the selected time range.')
    samples.push(await prepareAudio(new File([data],job.name+'.wav',{type:'audio/wav'})))
  }
  signal.throwIfAborted()
  return samples
}

// A fresh audio clip has +1.25 gain followed by equal-power sample scaling.
// Solve the exponential note-velocity law for a unity insert return.
export const unityPrintVelocity=Math.log1p(10/(Math.SQRT1_2*1.25))/Math.log(11)/1.28

export function placePrints(d:Project,plan:BouncePlan,samples:Sample[]) {
  if(samples.length!==plan.jobs.length)return
  if(plan.mute) {
    const windows=new Map<string,TimeRange>()
    for(const j of plan.jobs)for(const c of j.clips)windows.set(c.id,j.area)
    const durations=clipPeriods(d)
    const out:Clip[]=[]
    for(let c of d.clips) {
      const area=windows.get(c.id)
      if(!area){out.push(c);continue}
      const cycle=durations.get(c.pattern)!
      if(c.start<area.start-1e-7) {
        const [left,right]=split(c,area.start,cycle) as [Clip,Clip]
        out.push(left)
        c=right
      }
      if(endOf(c)>area.end+1e-7) {
        const [left,right]=split(c,area.end,cycle) as [Clip,Clip]
        out.push({...left,muted:true},right)
      } else out.push({...c,muted:true})
    }
    d.clips=out
  }
  for(const [i,j] of plan.jobs.entries()) {
    const location=plan.patterns?undefined:{step:j.area.start,track:j.track}
    const c=placeAudio(d,samples[i]!,location,j.channelId,j.patternId)
    Object.assign(c,{audioClip:true,name:j.name,color:j.color,insert:0,volume:1,attack:0,ignoreMasterPitch:true,
      icon:75,sampler:{mode:'resample',declick:.0001}})
    if(plan.patterns) {
      const a=makePattern(d.patterns.length+1,Math.ceil(j.length))
      a.id=j.patternId
      a.name=j.name
      a.color=j.color
      a.notes=[stepNote(c.id,0,60,j.length,unityPrintVelocity)]
      d.patterns.push(a)
      continue
    }
    const a=d.patterns.at(-1)!
    a.color=c.color
    a.length=Math.ceil(j.length)
    Object.assign(a.notes[0]!,{velocity:unityPrintVelocity,length:j.length})
    Object.assign(d.clips.at(-1)!,{id:j.id,length:j.length})
    setTrack(d,j.track,{name:j.name,color:j.color,icon:75})
  }
}
