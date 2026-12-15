import type { Clip, Project } from './model'
import { clamp } from './model'
import { zeroCrossing, type Wave } from './waveData'
import { onsetCuts } from './waveSlices'
import { audioSeconds, type AudioPlan } from './editorsAudio'
import type { TempoMap } from './tempo'
import { split, updateItems } from './editorsTimeline'

export type SliceSource=AudioPlan&{clip:Clip}
export const cutLimit=127
const epsilon=1e-6

// Use source PCM for attack and zero-crossing detection, never a downsampled
// screen thumbnail. Reverse and trim first so attacks follow the audible hit.
export function sourceWave(plan:Pick<SliceSource,'c'>,raw:Wave):Wave {
  const {c}=plan,total=raw.left.length
  const first=clamp(Math.round(total*(c.sampleStart??0)),0,total-1)
  const last=clamp(Math.round(total*(c.sampleEnd??1)),first+1,total)
  const trim=(a:Wave['left'])=>c.reverse?a.slice(first,last).reverse():a.subarray(first,last)
  const left=trim(raw.left)
  return {left,right:raw.left===raw.right?left:trim(raw.right),rate:raw.rate}
}

export function clipCuts(clip:Clip,steps:number[]) {
  const out:number[]=[]
  // A single clip can only hold a fade at its outer edge. Avoid dividing
  // through either envelope and changing its shape on playback.
  const start=clip.start+(clip.fadeIn??0),end=clip.start+clip.length-(clip.fadeOut??0)
  for(const t of [...steps].sort((a,b)=>a-b)) {
    if(t>(out.at(-1)??start)+epsilon&&t<end-epsilon)out.push(t)
    if(out.length===cutLimit)break
  }
  return out
}

export function projectCuts(plan:SliceSource,bpm:number,clock:TempoMap,wave:Wave) {
  const {clip,c,length,a}=plan
  const note=a.notes[0]!
  const total=wave.left.length
  const offset=(clip.offset??0)%length
  const origin=clip.start-offset
  const end=clip.start+clip.length
  function windowAt(base:number) {
    const onset=base+note.start
    const time=clock.time(onset)
    const duration=audioSeconds(c,note.pitch,c.sampler?.mode==='stretch'?bpm:clock.bpm(Math.max(onset,clip.start)))
    const finish=Math.min(base+length,onset+note.length,end)
    return {onset,time,duration,finish}
  }
  function zero(step:number) {
    const base=origin+Math.floor((step-origin)/length)*length
    const {onset,time,duration,finish}=windowAt(base)
    if(step<onset||step>finish||duration<=0)return step
    const phase=(clock.time(step)-time)/duration
    if(phase>=1&&!c.loopSample)return step
    const frame=Math.round(total*(phase%1))
    const nearest=zeroCrossing(wave,frame)
    if(nearest===frame)return step
    return clamp(clock.step(time+duration*(Math.floor(phase)+nearest/total)),Math.max(onset,clip.start),finish)
  }
  function attacks(sensitivity:number) {
    const frames=[0,...onsetCuts(wave,sensitivity,cutLimit)]
    const steps:number[]=[]
    // Bound projection even for a very short sampler loop stretched across
    // a large project. No source PCM or Playlist objects are duplicated.
    let budget=4096
    for(let base=origin;base<end&&budget-->0;base+=length) {
      const {time,duration,finish}=windowAt(base)
      if(duration<=0)continue
      const low=clock.time(clip.start),high=clock.time(finish)
      for(let loop=c.loopSample?Math.max(0,Math.floor((low-time)/duration)):0;
          time+loop*duration<high&&budget-->0;loop++) {
        for(const frame of frames) {
          const t=time+(loop+frame/total)*duration
          if(t>=high)break
          if(t<=low)continue
          const step=clock.step(t)
          if(step>clip.start+(clip.fadeIn??0)+epsilon&&step<end-(clip.fadeOut??0)-epsilon)steps.push(step)
          if(steps.length>=cutLimit)return clipCuts(clip,steps)
        }
        if(!c.loopSample)break
      }
    }
    return clipCuts(clip,steps)
  }
  return {zero,attacks}
}

export function slicedClips(plan:SliceSource,steps:number[]):Clip[] {
  const result:Clip[]=[]
  let rest=plan.clip
  for(const at of clipCuts(plan.clip,steps)) {
    const [first,second]=split(rest,at,plan.length) as Clip[]
    if(!first||!second)continue
    result.push(first)
    rest=second
  }
  return [...result,rest]
}

export function sliceChange(project:Project,plan:SliceSource,clips:Clip[]) {
  if(plan.clip.takeLane)return 'Promote the take or release its take group before slicing.'
  if(clips.length<2)return 'Choose an attack or double-click to add a cut outside the fades.'
  if(clips.some(c=>c.start>1e6))return 'Move the clip earlier before adding more cuts.'
  const count=project.automation.reduce((n,a)=>n+(a.clips?.length??0),project.clips.length)
  if(count+clips.length-1>100000)return 'The Playlist can contain at most 100,000 clips.'
  return (draft:Project)=>updateItems(draft,null,clips)
}
