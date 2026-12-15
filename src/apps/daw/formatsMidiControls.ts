import { usesAutomation } from './patternEvents'
import { chTarget, projectedPoints } from './automation'
import { valueAt } from './curve'
import { clamp, uid, type AutomationPoint, type Channel, type Mode, type Parameter, type Project } from './model'
import type { TempoMap } from './tempo'

// One MIDI wheel controls all voices on a part, including sustained notes
// from an earlier program. Keep the sensitivity RPN with the part and
// convert its 14-bit wheel stream to absolute semitones at each change.
export class MidiTrackBends {
  private parts=Array.from({length:16},()=>({
    msb:127,lsb:127,range:2,cents:0,wheel:0,points:[] as AutomationPoint[],channels:[] as Channel[],
  }))

  attach(ch:number,channel:Channel){this.parts[ch]!.channels.push(channel)}

  read(ch:number,status:number,key:number,value:number,step:number){
    const part=this.parts[ch]!
    if(status===14){
      const raw=(value<<7|key)-8192
      part.wheel=raw/(raw>0?8191:8192)
    }else if(status===11){
      if(key===101){part.msb=value;return true}
      if(key===100){part.lsb=value;return true}
      if(key===98||key===99){part.msb=part.lsb=127;return false}
      if(part.msb||part.lsb)return false
      if(key===6)part.range=value
      else if(key===38)part.cents=value
      else return false
      if(!part.wheel)return true
    }else return false
    const normalized=clamp(.5+part.wheel*(part.range+part.cents/100)/96,0,1)
    const last=part.points.at(-1)
    if(last?.step===step)last.value=normalized
    else if((last?.value??.5)!==normalized){
      if(!last&&step)part.points.push({step:0,value:.5,shape:'hold'})
      if(part.points.length>=50_000)throw new Error('Too many MIDI pitch changes on one channel.')
      part.points.push({step,value:normalized,shape:'hold'})
    }
    return true
  }

  apply(project:Project,budget:number){
    for(const {channels,points,range} of this.parts)for(const channel of channels){
      if(range!==2)channel.bendRange=clamp(range,1,48)
      const first=points[0]
      if(!first)continue
      channel.bend=(first.value-.5)*96
      if(points.length===1)continue
      budget-=points.length
      if(budget<0)throw new Error('Too many linked MIDI pitch changes.')
      project.automation.push({
        id:uid(),insert:channel.insert,target:chTarget(channel.id,'bend'),points:points.map(p=>({...p})),
      })
    }
    return budget
  }
}

export const ticks = (step:number)=>Math.round(step*240) // 960 PPQ
type Window={start:number;end:number}

function positions(p:Project,mode:Mode,target:Parameter){
  const lane=usesAutomation(p,mode)&&p.automation.find(a=>a.target===target)
  return lane?projectedPoints(p,lane):[]
}

// Preserve jumps at their original ticks. Subdivide only moving spans,
// sharing a fixed event budget to avoid expanding a long ramp per tick.
function sampleTicks(curves:AutomationPoint[][],{start,end}:Window){
  const times=new Set([0])
  const spans=[]
  let total=0
  const limit=Math.max(1,ticks(end-start))
  for(const points of curves){
    for(let i=0;i<points.length;i++){
      const a=points[i]!,b=points[i+1]
      const tick=ticks(a.step-start)
      if(tick>=limit)break
      if(tick>0)times.add(tick)
      if(!b||b.step<=start||a.shape==='hold'||a.value===b.value)continue
      const from=Math.max(0,tick),to=Math.min(limit,ticks(b.step-start))
      if(to>from){spans.push({from,to});total+=to-from}
    }
  }
  if(times.size>50_000)throw new Error('Reduce dense MIDI automation before exporting.')
  const stride=Math.max(15,Math.ceil(total/Math.max(1,50_000-times.size)))
  for(const {from,to} of spans)for(let n=from+stride;n<to;n+=stride)times.add(n)
  return [...times].sort((a,b)=>a-b)
}

export function tempoEvents(p:Project,mode:Mode,span:Window,clock:TempoMap){
  const times=sampleTicks([positions(p,mode,'tempo')],span)
  const events:{tick:number;data:number[]}[]=[]
  let last=0
  for(const [i,tick] of times.entries()) {
    const step=span.start+tick/240
    const following=times[i+1]
    const end=following===undefined?span.end:span.start+following/240
    // Match the exact clock integral over each quantized interval. This
    // keeps note attacks synchronized even through long curved ramps.
    const us=Math.round(end-step<1e-7?60_000_000/clock.bpm(step):4_000_000*(clock.time(end)-clock.time(step))/(end-step))
    if(us===last)continue
    events.push({tick,data:[255,81,3,us>>>16,(us>>>8)&255,us&255]})
    last=us
  }
  return events
}

export function pitchEvents(p:Project,mode:Mode,span:Window) {
  const global=positions(p,mode,'masterPitch')
  let remaining=300_000
  return (channel:Channel)=>{
    const local=positions(p,mode,chTarget(channel.id,'bend'))
    const shared=channel.ignoreMasterPitch?[]:global
    if(!local.length&&!shared.length&&!channel.bend&&(!p.masterPitch||channel.ignoreMasterPitch))return
    const times=sampleTicks([shared,local],span)
    remaining-=times.length
    if(remaining<0)throw new Error('Too many MIDI pitch changes. Select a smaller range.')
    const values=times.map(tick=>{
      const step=span.start+tick/240
      const master=channel.ignoreMasterPitch?0:shared.length?(valueAt(shared,step)-.5)*24:p.masterPitch??0
      const bend=local.length?(valueAt(local,step)-.5)*96:channel.bend??0
      return master+bend
    })
    const range=clamp(values.reduce((n,v)=>Math.max(n,Math.ceil(Math.abs(v)-1e-7)),channel.bendRange??2),1,48)
    const events=[]
    let previous=-1
    for(const [i,tick] of times.entries()){
      const semitones=values[i]!
      const raw=clamp(8192+Math.round((semitones>0?8191:8192)*semitones/range),0,16383)
      if(raw===previous)continue
      events.push({tick,status:0xe0,pitch:raw&127,velocity:raw>>7,pan:64})
      previous=raw
    }
    return {range,events}
  }
}
