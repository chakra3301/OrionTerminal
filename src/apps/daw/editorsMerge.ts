import { projectAutomation } from './automationClips'
import { projectedPoints } from './automation'
import { performanceProject } from './patternEvents'
import { makePattern, uid, type Clip, type Note, type Pattern, type Project } from './model'
import { pointCount } from './editorsPlacement'
import { audioSources } from './editorsSources'
import { expandedPatterns } from './editorsRack'
import { copyPattern } from './project'

type EditPlan={pattern?:string;ids:Set<string>;apply:(draft:Project)=>void}
const byPosition=(a:Clip,b:Clip)=>a.start-b.start||a.track-b.track
const minimum=1e-7
const endOf=(item:{start:number;length:number})=>item.start+item.length
const plain=(c:Clip)=>!c.take&&(!c.fadeIn&&!c.fadeOut)&&(c.gain??1)===1

// Keep the original notes, slide markers and instrument triggers editable.
// A native pattern only gates note-ons at the right trim. A looping
// pattern also gates note-offs there and may contribute several cycles.
function printNotes(p:Project,clips:Clip[],start:number,allMuted:boolean):Note[]|string {
  let patterns:Map<string,Pattern>
  try {patterns=expandedPatterns(p,new Set(clips.map(c=>c.pattern)))}
  catch(e){return e instanceof Error?e.message:'Reduce the number of loop repetitions to merge.'}
  const channels=new Map(p.channels.map(c=>[c.id,c]))
  const notes:Note[]=[]
  const size=p.patterns.reduce((n,a)=>n+a.notes.length,0)
  let budget=1_500_000
  for(const clip of clips) {
    const pattern=patterns.get(clip.pattern)!
    const from=clip.offset??0
    const stop=from+clip.length
    const groups=new Map<string,string>()
    for(const n of pattern.notes) {
      if(--budget<0)return 'Choose fewer repetitions or merge the part as audio.'
      if(n.start>=pattern.length)continue
      if(p.triggerPatterns&&n.start>=stop)continue
      const first=p.triggerPatterns?0:Math.max(0,Math.floor((from-endOf(n))/pattern.length)+1)
      const last=p.triggerPatterns?1:Math.ceil((stop-n.start)/pattern.length)
      if(last-first>250000)return 'Too many repeated notes. Consolidate this selection to audio.'
      for(let cycle=first;cycle<last;cycle++) {
        if(--budget<0)return 'Choose fewer repetitions or merge the part as audio.'
        const at=cycle*pattern.length+n.start
        if(at<from-1e-9&&(p.playTruncated??p.chaseNotes)===false&&!channels.get(n.channel)?.audioClip)continue
        const left=Math.max(at,from)
        const length=(p.triggerPatterns?at+n.length:Math.min(at+n.length,stop))-left
        if(length<minimum)continue
        if(size+notes.length>=250000)return 'The merged pattern exceeds the 250,000-note limit.'
        const local=n.group&&cycle+':'+n.group
        if(local&&!groups.has(local))groups.set(local,uid())
        const next:Note={...n,id:uid(),start:clip.start-start+(left-from),length}
        if(local)next.group=groups.get(local)
        if(!allMuted&&clip.muted)next.muted=true
        // Rack-step links are unique to the originating step, not copied
        // notes. Retaining them would delete sibling hits on later edits.
        delete next.rackStep
        notes.push(next)
      }
    }
  }
  return notes.sort((a,b)=>a.start-b.start||a.pitch-b.pitch)
}

// Index candidate occurrences by the relative layout of the selected
// clips. Unrelated parts between or above them remain exactly in place.
function similarRuns(p:Project,selected:Clip[]):Clip[][]|string {
  const runs=[selected]
  const muted=new Set(p.mutedTracks)
  const key=(clip:Clip,dt=0,dy=0)=>JSON.stringify([
    clip.pattern,clip.track+dy,Math.round((clip.start+dt)*1e7),Math.round(clip.length*1e7),
    Math.round((clip.offset??0)*1e7),!!clip.muted,muted.has(clip.track+dy),
  ])
  const used=new Set(selected.map(c=>c.id))
  const index=new Map<string,Clip[]>()
  const source=selected[0]!
  const candidates:Clip[]=[]
  for(const c of p.clips) {
    if(used.has(c.id)||!plain(c))continue
    const k=key(c),arr=index.get(k)
    if(arr)arr.push(c)
    else index.set(k,[c])
    if(c.pattern===source.pattern)candidates.push(c)
  }
  let budget=1500000
  for(const anchor of candidates.sort(byPosition)) {
    if(used.has(anchor.id))continue
    const dt=anchor.start-source.start,dy=anchor.track-source.track
    const counts=new Map<string,number>()
    const next:Clip[]=[]
    for(const c of selected) {
      if(--budget<0)return 'Choose a shorter phrase to find matching repetitions.'
      const k=key(c,dt,dy)
      const bucket=index.get(k)
      if(!bucket)break
      while(bucket.length&&used.has(bucket.at(-1)!.id))bucket.pop()
      const offset=counts.get(k)??0
      const candidate=bucket[bucket.length-1-offset]
      if(!candidate)break
      counts.set(k,offset+1)
      next.push(candidate)
    }
    if(next.length!==selected.length)continue
    for(const c of next)used.add(c.id)
    runs.push(next)
  }
  return runs
}

export function mergePatterns(p:Project,ids:Set<string>,similar=false):EditPlan|string {
  const selected=p.clips.filter(c=>ids.has(c.id)).sort(byPosition)
  if(selected.length<2)return 'Select at least two pattern clips.'
  if(selected.length!==ids.size)return 'Merge pattern clips separately from automation.'
  const audio=audioSources(p)
  if(selected.some(c=>audio.has(c.pattern)||!plain(c)))return 'audio'
  if(p.patterns.length>=1024)return 'A project can hold 1,024 patterns.'
  const first=selected[0]!,start=first.start
  const muted=p.mutedTracks.includes(first.track)
  if(selected.some(c=>p.mutedTracks.includes(c.track)!==muted))return 'The selected tracks have different mute states. Unmute them before merging.'
  const length=selected.reduce((v,c)=>Math.max(v,endOf(c)),0)-start
  if(length<1/1024||length>1e6)return 'The resulting pattern must be between 1/1024 and 1,000,000 steps.'
  const allMuted=selected.every(c=>c.muted)
  const notes=printNotes(p,selected,start,allMuted)
  if(typeof notes==='string')return notes
  const runs=similar?similarRuns(p,selected):[selected]
  if(typeof runs==='string')return runs
  const a=makePattern(p.patterns.length+1,length)
  const source=p.patterns.find(a=>a.id===first.pattern)!
  a.name=source.name.slice(0,147)+' (merged)'
  a.color=source.color
  a.notes=notes
  if(p.patterns.some(row=>row.events?.length)) {
    // Use the playback resolver to trim repeats and decide the winner of
    // overlaps. Shift first so event times are local to the merged pattern.
    const clips=selected.map(c=>({...c,start:c.start-start,muted:allMuted?false:c.muted}))
    let lanes=0,points=0
    for(const row of p.patterns)for(const lane of row.events??[]){lanes++;points+=lane.points.length}
    try {
      const view=performanceProject({...p,clips,mutedTracks:[],automation:[]},'song')
      for(const lane of view.automation) {
        const events=projectedPoints(view,lane)
        if(!events.length)continue
        points+=events.length
        if(++lanes>4096||events.length>50000||points>1000000||(a.events?.length??0)>=1024)
          return 'The resulting pattern would exceed the event limit. Merge a shorter section.'
        ;(a.events??=[]).push({id:uid(),target:lane.target,insert:lane.insert,points:events.map(n=>({...n,step:Math.min(length,n.step)}))})
      }
    } catch(error) {return error instanceof Error?error.message:'Too many events to merge at once.'}
  }
  const remove=new Set<string>()
  const merged=runs.map(group=>{
    const head=group[0]!
    for(const c of group)remove.add(c.id)
    return {id:uid(),pattern:a.id,track:head.track,start:head.start,length,muted:allMuted,
      group:head.group&&group.every(c=>c.group===head.group)?head.group:undefined}
  })
  return {pattern:a.id,ids:new Set(merged.map(c=>c.id)),apply:d=>{
    d.patterns.push(a)
    d.clips=d.clips.filter(c=>!remove.has(c.id)).concat(merged)
  }}
}

// Merge one automation target without rewriting the shared source. Across
// gaps retain the preceding endpoint, just as projection does in playback.
export function mergeAutomation(p:Project,ids:Set<string>):EditPlan|string {
  const source=p.automation.find(a=>a.clips?.some(c=>ids.has(c.id)))
  if(ids.size<2||!source?.clips)return 'Select at least two automation clips.'
  const clips=source.clips.filter(c=>ids.has(c.id))
  if(ids.size!==clips.length)return 'Choose clips for a single automation control.'
  if(clips.some(c=>c.muted||p.mutedTracks.includes(c.track)))return 'Unmute all selected automation clips before merging.'
  const first=clips.reduce((a,c)=>a.start<=c.start?a:c)
  const start=first.start
  const end=clips.reduce((v,c)=>Math.max(v,endOf(c)),0)
  if(end-start>1e6)return 'Choose a shorter region to merge.'
  if(source.clips.some(c=>!ids.has(c.id)&&c.start<end&&endOf(c)>start))
    return 'Include the overlapping automation clips on this control.'
  try {
    const points=projectAutomation(p,{...source,clips},0).filter(q=>q.step>=start).map(q=>({...q,step:q.step-start}))
    if(!points.length)return 'The automation clips have no active points.'
    if(points.length>50000||pointCount(p)+points.length-clips.reduce((v,c)=>v+(c.points?.length??0),0)>1e6)
      return 'This curve is too dense to merge into one clip.'
    const clip={id:uid(),track:first.track,start,length:end-start,points}
    return {ids:new Set([clip.id]),apply:d=>{
      const a=d.automation.find(v=>v.id===source.id)!
      a.clips=a.clips!.filter(c=>!ids.has(c.id)).concat(clip)
    }}
  } catch(e) {return e instanceof Error?e.message:'Unable to merge these curves.'}
}

export function linkPattern(p:Project,ids:Set<string>,source:Pattern,clone:boolean):EditPlan|string {
  const audio=audioSources(p)
  const clips=p.clips.filter(c=>ids.has(c.id))
  if(!clips.length||clips.length!==ids.size||audio.has(source.id)||clips.some(c=>c.take||audio.has(c.pattern)))
    return 'Select pattern clips only.'
  if(clone&&(p.patterns.length>=1024||p.patterns.reduce((n,a)=>n+a.notes.length,source.notes.length)>250000))
    return 'There is no space for another pattern.'
  const pattern=clone?uid():source.id
  return {pattern,ids,apply:d=>{
    if(clone)copyPattern(d,source,undefined,pattern)
    for(const c of d.clips)if(ids.has(c.id)) {
      if(!d.triggerPatterns&&c.pattern!==source.id&&c.offset)c.offset%=source.length
      c.pattern=pattern
    }
  }}
}
