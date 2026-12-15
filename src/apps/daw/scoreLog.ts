import { clamp, stepsPerBar, uid, type Note, type Project } from './model'
import { quantize } from './editorsTimeline'
import { resizePattern, stepNote, type Edit } from './project'

export type PlayedNote={channel:string;pitch:number;velocity:number;time:number;end?:number;color?:number}
export const durations=[2,5,10,20,30] as const
export class ScoreLog {
  private history:PlayedNote[]=[]
  private first=0
  private trim(now:number) {
    while(this.first<this.history.length&&
      (this.history[this.first]!.time<now-1800000||this.history.length-this.first>250000))this.first++
    if(this.first>=2048||this.first===this.history.length&&this.first){
      this.history=this.history.slice(this.first)
      this.first=0
    }
  }
  play(channel:string,pitches:number[],velocity:number,now=performance.now(),color?:number) {
    const hits:PlayedNote[]=pitches.map(pitch=>({channel,pitch,velocity,time:now,color}))
    this.history.push(...hits)
    this.trim(now)
    return hits
  }
  expire(now=performance.now()){this.trim(now)}
  clear() {
    this.history=[]
    this.first=0
  }
  snapshot(now=performance.now()){
    this.trim(now)
    return this.history.slice(this.first).map(n=>({...n,end:n.end??now}))
  }
}

export function recall(history:PlayedNote[],p:Project,minutes:number,now:number,snap?:number) {
  const eligible=new Set(p.channels.map(ch=>ch.id))
  const notes:Note[]=[]
  const count=new Map<string,number>()
  const first=now-Math.min(minutes,30)*60000,scale=p.bpm/15000
  let origin:number|undefined
  let end=0
  for(const event of history) {
    if(event.time<first||event.time>now||!eligible.has(event.channel))continue
    origin??=event.time
    const start=(event.time-origin)*scale
    const finish=(Math.min(event.end??now,now)-origin)*scale
    const at=snap?quantize(start,snap):start
    const length=snap?Math.max(snap,quantize(finish,snap)-at):Math.max(1/24,finish-start)
    notes.push({...stepNote(event.channel,at,event.pitch,length,event.velocity),color:event.color})
    count.set(event.channel,(count.get(event.channel)??0)+1)
    end=Math.max(end,at+length)
  }
  return {notes,count,end}
}

export function writeScore(p:Project,id:string,notes:Note[],offset=0) {
  const pattern=p.patterns.find(a=>a.id===id)
  if(!pattern||!notes.length)return
  let end=pattern.length
  for(const n of notes){
    pattern.notes.push({...n,start:offset+n.start})
    end=Math.max(end,offset+n.start+n.length)
  }
  const bar=stepsPerBar(p)
  if(end>pattern.length)resizePattern(p,id,Math.ceil(end/bar-1e-9)*bar)
}

// A step group has one origin, even when a chord arrives in several MIDI
// messages or the sustain pedal advances the cursor under held notes.
export type StepGroup={id:string;pattern:string;channel:string;start:number;end:number;ids:string[];gap?:number}
export function writeStep(edit:Edit,pattern:string,channel:string,pitches:number[],velocity:number,
  position:number,snap:number,previous?:StepGroup,color?:number,cell?:import('./editorsStep').StepCell) {
  const size=snap||1
  const at=cell?.start??clamp(quantize(position,size),0,1000000-size)
  const same=previous&&previous.pattern===pattern&&previous.channel===channel&&Math.abs(previous.end-at)<1e-6
  const start=same?previous.start:at
  const end=same?previous.end:cell?.end??at+size
  const gap=(same?previous.gap:cell?.gap)??0
  const notes=pitches.map(n=>({...stepNote(channel,start,n,Math.max(1/1024,end-start-gap),velocity),color}))
  const row:StepGroup={id:same?previous.id:uid(),pattern,channel,start,end,
    gap,ids:[...(same?previous.ids:[]),...notes.map(n=>n.id)]}
  edit(d=>{
    const a=d.patterns.find(p=>p.id===pattern)
    if(!a)return
    const keep=new Set(same?previous.ids:[])
    const family=new Set(a.notes.filter(n=>n.rackStep&&n.channel===channel&&Math.abs(n.start-start)<1e-6).map(n=>n.rackStep))
    a.notes=a.notes.filter(n=>n.channel!==channel||cell?.overdub&&!pitches.includes(n.pitch)||color!==undefined&&(n.color??0)!==color||(
      !(n.rackStep&&family.has(n.rackStep))&&(Math.abs(n.start-start)>=1e-6||keep.has(n.id)&&!pitches.includes(n.pitch))))
    writeScore(d,pattern,notes)
  },'step:'+row.id)
  return row
}
export function extendStep(edit:Edit,group:StepGroup,end:number) {
  if(end<=group.end)return group
  const ids=new Set(group.ids)
  edit(d=>{
    const a=d.patterns.find(p=>p.id===group.pattern)
    if(!a)return
    for(const n of a.notes)if(ids.has(n.id))n.length=Math.max(1/1024,end-group.start-(group.gap??0))
    const bar=stepsPerBar(d)
    if(end>a.length)resizePattern(d,group.pattern,Math.ceil(end/bar-1e-9)*bar)
  },'step:'+group.id)
  return {...group,end}
}
