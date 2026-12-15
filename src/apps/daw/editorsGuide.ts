import { compileScore, visitWindow, type TimeRange } from './audioPlan'
import { endOf, quantize } from './editorsTimeline'
import { clamp, makePattern, uid, type Note, type Pattern, type Project } from './model'
import type { Settings } from './editorsCompose'
import { repeatingGrid, transfer } from './editorsTemplate'
import { clipPeriods } from './editorsSources'
import { expandedPatterns } from './editorsRack'
import { meterMap } from './editorsMeter'
import { layerOrigin, layerRouter } from './routingLayers'

export const grooves=['Straight','Shuffle','Laid back','Push','Reference'] as const
export const pulses=['Even','Offbeats','Tresillo','Gallop','Reference'] as const

export function playlistGuide(p:Project,pattern:Pattern,step:number) {
  const candidates=p.clips.filter(c=>c.pattern===pattern.id&&!p.mutedTracks.includes(c.track)&&!c.muted)
  const main=candidates.find(c=>c.start<=step&&step<endOf(c))??candidates[0]
  if(!main)return 'Place this pattern in the Playlist to see overlapping parts.'
  const origin=main.start-(main.offset??0)
  const at=clamp(step,main.start,endOf(main)-1e-7)
  const cycle=clipPeriods(p).get(pattern.id)
  const from=cycle?origin+Math.floor((at-origin)/cycle)*cycle:origin
  const start=Math.max(main.start,from),end=Math.min(endOf(main),from+(cycle||pattern.length))
  if(end<=start)return 'The clip starts beyond the end of the pattern.'
  const guide={...makePattern(1,pattern.length),name:'Playlist · bar '+(1+meterMap(p).at(start).index)}
  try {
    const score=compileScore({...p,swing:0,clips:p.clips.filter(c=>c.pattern!==pattern.id)},'song',pattern.id)
    visitWindow(score,start,end,true,(c,n,time,_offset,duration)=>{
      if(c.muted||guide.notes.length>250000)return
      const stop=score.clock.step(score.clock.time(time)+duration)
      guide.notes.push({...n,id:uid(),start:time-from,length:Math.min(end,stop)-time})
    })
  } catch(e){return e instanceof Error?e.message:'Unable to read the Playlist section.'}
  if(guide.notes.length>250000)return 'Zoom in on a shorter pattern with fewer overlapping clips.'
  return guide.notes.length?guide:'No other patterns overlap this Playlist clip.'
}

export type ScoreReference=Pattern&{routed?:boolean}
export function layerGuide(p:Project,pattern:Pattern,id:string,limit=250000):ScoreReference|undefined {
  const rack=p.layers?.find(r=>r.source===id&&r.enabled)
  if(!rack)return
  const guide:ScoreReference={...makePattern(1,pattern.length),name:'Layer output · '+pattern.name,routed:true}
  let notes=pattern.notes
  if(pattern.rackLoop?.enabled) {
    try {notes=expandedPatterns(p,new Set([pattern.id])).get(pattern.id)?.notes??notes}
    catch {return}
  }
  // Resolve switch latches against the actual repeated notes. A switch in
  // the previous loop continues to affect notes early in the next one.
  const route=layerRouter({...p,patterns:[{...pattern,notes}]})
  for(const input of notes) {
    if(input.channel!==id)continue
    for(const note of route(input))if(layerOrigin(note)) {
      if(guide.notes.length>=limit)return
      guide.notes.push(note)
    }
  }
  if(!guide.notes.length)return
  // Standalone scores no longer have the runtime origin tag. Keep only
  // slides that affect a sounding routed note of the same color.
  if(guide.notes.some(n=>n.slide)) {
    const sounding=new Map<string,number>()
    guide.notes.sort((a,b)=>a.start-b.start||Number(!!a.slide)-Number(!!b.slide))
    guide.notes=guide.notes.filter(n=>{
      const key=n.channel+':'+(n.color??0)
      const end=sounding.get(key)??0
      if(n.slide)return end>n.start
      if(!n.muted&&n.velocity>0)sounding.set(key,Math.max(end,endOf(n)))
      return true
    })
  }
  if(guide.notes.length)return guide
}

export function grooveMap(guide:Pattern|undefined,step:number) {
  const slots=new Map<number,Note>()
  const span=guide?Math.max(1,Math.round(guide.length/step)):1
  for(const n of guide?.notes??[]) {
    if(n.muted||n.slide)continue
    const index=Math.round(n.start/step)
    const key=index%span
    const old=slots.get(key)
    if(!old||old.velocity<n.velocity)slots.set(key,{...n,start:n.start-index*step})
  }
  return (i:number)=>slots.get(i%span)
}

export function quantizeGroove(notes:Note[],s:Settings,guide?:Pattern) {
  const step=s.interval
  const score=s.groove==='Reference'?guide:undefined
  const starts=score&&repeatingGrid(score)
  const ends=score&&s.timeMode==='Quantize end time'&&repeatingGrid(score,true)
  function snap(time:number,end=false) {
    const feel=end?ends&&ends(time):starts?.(time)
    const slot=Math.round((feel?feel.time:time)/step)
    const pos=slot*step
    const offset=step*(s.groove==='Shuffle'?slot%2/3:s.groove==='Laid back'?[0,.1,.04,.16][slot%4]!:
      s.groove==='Push'?[0,-.1,.07,-.13][slot%4]!:0)
    const swing=step*(slot%2)*s.swing/100
    const target=feel?feel.time+swing:pos+clamp(offset+swing,-step*.49,step*.85)
    // Sensitivity gates the unshifted slot. At full strength even sparse
    // templates pull notes to the nearest reference, across loop edges.
    const hit=s.sensitivity>=100||Math.abs(pos-time)<=step*.5*s.sensitivity/100+1e-8
    return {hit,target,pos,slot,note:feel?feel.note:undefined}
  }
  const out:Note[]=[]
  for(const n of notes) {
    const a=snap(n.start)
    const start=a.hit?Math.max(0,n.start+(a.target-n.start)*s.strength/100):n.start
    let length=n.length
    if(s.keepEnd||s.timeMode==='Leave end time')length=endOf(n)-start
    else if(s.timeMode==='Quantize end time') {
      const b=snap(endOf(n),true)
      length=endOf(n)-start+(b.hit?(b.target-endOf(n))*s.duration/100:0)
    } else if(a.hit&&s.timeMode==='Quantize duration') {
      const duration=a.note?.length??Math.max(step,quantize(n.length,step))
      length+=(duration-length)*s.duration/100
    }
    const result={...n,start,length:Math.max(1e-7,length)}
    if(a.hit&&a.note) {
      if(!a.note.velocity&&s.accent===100)continue
      transfer(result,a.note,s)
    } else if(a.hit&&n.velocity) {
      const accent=a.pos%s.beat===0?.9:a.slot%2===0?.76:.6
      result.velocity+=(accent-n.velocity)*s.accent/100
    }
    out.push(result)
  }
  return out
}

export function burnGuide(guide:ScoreReference,channel:string,span:TimeRange,fit:boolean,transpose:number,keepColors:boolean) {
  const scale=fit?(span.end-span.start)/guide.length:1
  const groups=new Map<string,string>()
  return guide.notes.map(n=>{
    if(n.group&&!groups.has(n.group))groups.set(n.group,uid())
    return {...n,id:uid(),channel:guide.routed?n.channel:channel,pitch:clamp(n.pitch+transpose,0,127),
      group:n.group?groups.get(n.group):undefined,color:keepColors?n.color:0,
      start:span.start+n.start*scale,length:n.length*scale}
  })
}
