import { afterStep, insertDialPoint, valueAt, type Curve } from './curve'
import { clamp, uid, type Automation, type Clip, type Pattern, type Project } from './model'
import { activePlacement } from './automationClips'

export type RecordingOptions={
  filter:'both'|'notes'|'automation'
  events:boolean
  replace:boolean
  stepped:boolean
  protect:boolean
  quantize:boolean
}
export const defaultRecording:RecordingOptions={
  filter:'both',events:false,replace:true,stepped:false,protect:true,quantize:false,
}
export function loadRecording():RecordingOptions{
  try{
    const value=JSON.parse(localStorage.getItem('orion.daw.record.options')??'null')
    if(value&&['both','notes','automation'].includes(value.filter)
       &&['events','replace','stepped','protect','quantize'].every(k=>typeof value[k]==='boolean'))
      return {filter:value.filter,events:value.events,replace:value.replace,
        stepped:value.stepped,protect:value.protect,quantize:value.quantize}
  }catch{/* Use the factory settings on a fresh profile. */}
  return defaultRecording
}
export const recordingLabels={both:'Notes and automation',notes:'Notes only',automation:'Automation only'}

// Match the newest audible occurrence. A cropped pattern can start partway
// through its source. Older repeating arrangements wrap, one-shot clips do not.
export function patternPunch(p:Project,pattern:Pattern,step:number){
  if(!Number.isFinite(step)||step<0||step>1e6||!(pattern.length>0))return
  const muted=new Set(p.mutedTracks)
  let winner:Clip|undefined
  for(const item of p.clips){
    if(item.pattern!==pattern.id||item.muted||muted.has(item.track)||item.start>step||
      item.start+item.length<=step||winner&&winner.start>item.start)continue
    if(p.triggerPatterns&&step-item.start+(item.offset??0)>=pattern.length)continue
    winner=item
  }
  if(winner){
    const local=(step-winner.start+(winner.offset??0))%pattern.length
    return {step:local,offset:local-step,clip:winner}
  }
  if(p.clips.length+p.automation.reduce((sum,lane)=>sum+(lane.clips?.length??0),0)>=100000)return
  const start=Math.floor(step/pattern.length)*pattern.length
  const busy=new Set(muted)
  for(const item of p.clips)if(item.start<start+pattern.length&&item.start+item.length>start)busy.add(item.track)
  for(const lane of p.automation)for(const item of lane.clips??[])
    if(item.start<start+pattern.length&&item.start+item.length>start)busy.add(item.track)
  let track=0
  while(track<500&&(busy.has(track)||p.tracks?.[track]?.pattern&&p.tracks[track]!.pattern!==pattern.id))track++
  if(track>=500)return
  const create:Clip={id:uid(),pattern:pattern.id,track,start,length:pattern.length}
  return {step:step-start,offset:-start,create,clip:create}
}
export function ensurePunch(p:Project,clip:Clip){
  if(!p.clips.some(c=>c.id===clip.id||c.pattern===clip.pattern&&c.start===clip.start&&c.track===clip.track&&!c.muted))
    p.clips.push(clip)
}
// Keep a late input inside the punch and the current pattern pass. Rounding
// onto its exclusive right edge would wrap a note to the start of the loop.
export function recordedStart(position:number,snap:number,range:{start:number;end:number}|undefined,period:number,offset:number,clip?:Pick<Clip,'start'|'length'>) {
  const step=snap||1/24
  const from=Math.max(0,range?.start??0,clip?.start??0,-offset)
  const to=Math.min(range?.end??Infinity,clip?clip.start+clip.length:Infinity,period-offset)
  const nearest=Math.round(position/step)*step
  const last=(Math.ceil(to/step-1e-9)-1)*step
  return Math.max(from,Math.min(nearest,last))
}
export function eventTime(p:Project,step:number,quantize:boolean,snap:number){
  const tick=quantize&&snap>0?snap:4/(p.ppq??96)
  return clamp(Math.round(step/tick)*tick,0,1e6)
}
export type Punch={options:RecordingOptions;previous?:number}
export function continuousSource(p:Project,lane:Automation,time:number,punch:Punch){
  const last=punch.previous
  if(last===undefined||last>time)return
  if(!lane.clips)return last
  const source=activePlacement(p,lane,time)
  if(!source||source!==activePlacement(p,lane,last))return
  return last-source.start+(source.offset??0)
}

// Keep a held baseline before the first movement. Equal-time events form
// an instantaneous edge. A second sample on that tick updates the last one.
// Only points crossed by this gesture can be replaced, even after a seek.
export function punchPoint(points:Curve,step:number,value:number,options:RecordingOptions,previous?:number){
  let index=afterStep(points,step)
  const moving=previous!==undefined&&previous<=step
  if(moving&&options.replace&&previous<step){
    const first=afterStep(points,previous)
    if(index>first){
      points.splice(first,index-first)
      index=first
    }
  }
  const old=points[index-1]
  const matching=old?.step===step
  if(!matching&&points.length>=50000)return
  if(!moving&&options.protect&&step>0&&points.length&&points.length+(matching?1:2)<=50000){
    const before=valueAt(points,step)
    if(before!==value&&(!matching||points[index-2]?.step!==step)){
      // Interpolate the left part of exponential segments in their own
      // knob domain. Never flatten the untouched section of a fade.
      const left=points[index-1],right=points[index]
      if(!matching&&left&&right&&left.shape==='curve'&&left.tension){
        points[index-1]={...left,tension:left.tension*(step-left.step)/(right.step-left.step)}
      }
      const guard={step,value:before}
      if(left?.dial)Object.assign(guard,{dial:left.dial})
      points.splice(index-(matching?1:0),0,guard)
      index++
    }
  }
  const point={step,value,...options.stepped?{shape:'hold' as const}:{}}
  if(matching){
    const prior=points[index-1]!
    points[index-1]=prior.dial?{...point,dial:prior.dial}:point
  }else points.splice(index,0,insertDialPoint(points,index,point))
}
