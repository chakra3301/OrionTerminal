import { normalized, projectedPoints, targetValue, type Target } from './automation'
import { valueAt } from './curve'
import type { Automation, Clip, Pattern, Project } from './model'
import { performanceProject } from './patternEvents'

const identity=(lane:Target)=>lane.insert+'|'+lane.target
type Slot={base:Automation;play:Automation}

// The mixer, synth controllers and swing scheduler hold references to curves.
// Bind each possible target once. On a pad transition, project only the lanes
// in the old/new pads into our own buffers, never the entire recorded take.
export class LiveEvents {
  readonly project:Project
  private readonly slots=new Map<string,Slot>()
  private readonly patterns=new Map<string,Pattern>()
  private readonly muted:Set<number>
  private previous:{clip:Clip;length:number}[]=[]
  private size=0

  constructor(p:Project){
    this.muted=new Set(p.mutedTracks)
    this.project={...p,clips:[]}
    if(!p.patterns.some(pattern=>pattern.events?.length))return
    const order=p.automation.slice()
    const playlist=new Map(order.map((lane,index)=>[identity(lane),index]))
    for(const pattern of p.patterns) {
      const events=pattern.events?.filter(lane=>{
        // Live launch quantization stays locked to the arrangement clock.
        // Tempo events remain in the captured patterns for Song playback.
        if(!lane.points.length||lane.target==='tempo')return false
        const id=identity(lane)
        if(this.slots.has(id))return true
        const i=playlist.get(id)
        const current=i===undefined?undefined:order[i]
        if(current&&!current.clips&&current.points.length)return false
        const base=current??{...lane,clips:[],points:[]}
        const points=projectedPoints(p,base).slice()
        if(!points.length)points.push({step:0,value:normalized(lane.target,targetValue(p,lane)),shape:'hold'})
        const play={...base,clips:undefined,points}
        this.size+=points.length
        if(this.size>1_000_000)throw new Error('Thin this set of automation clips before performing.')
        this.slots.set(id,{base,play})
        if(i===undefined)order.push(play)
        else order[i]=play
        return true
      })
      if(events?.length)this.patterns.set(pattern.id,{...pattern,events})
    }
    if(this.slots.size)this.project.automation=order
  }

  window(part:Clip[],from:number){
    if(!this.slots.size)return
    const clips=part.filter(c=>!c.muted&&!this.muted.has(c.track)&&this.patterns.has(c.pattern))
    if(clips.length===this.previous.length&&clips.every((c,i)=>{
      const prev=this.previous[i]!
      // LiveSequence shortens a clip in place when another pad interrupts it.
      return prev.clip===c&&prev.length===c.length
    }))return
    const touched=new Map<string,Slot>()
    const patterns=new Set<Pattern>()
    const include=(c:Clip)=>{
      const pattern=this.patterns.get(c.pattern)!
      patterns.add(pattern)
      for(const lane of pattern.events!) {
        const id=identity(lane)
        touched.set(id,this.slots.get(id)!)
      }
    }
    for(const {clip} of this.previous)include(clip)
    for(const clip of clips)include(clip)
    this.previous=clips.map(clip=>({clip,length:clip.length}))
    const automation:Automation[]=[]
    for(const {base,play} of touched.values()) {
      if(!from){automation.push(base);continue}
      // Anchor the held value from the preceding window. A newly started
      // pattern can contain a delayed first event. Its silent lead must not
      // reset a knob, even when the last pad has already left the scheduler.
      const length=Math.min(from,1/96)
      const guard={id:'held',track:-1,start:from-length,length,
        points:[{step:0,value:valueAt(play.points,from)}]}
      automation.push({...base,clips:[...base.clips??[],guard]})
    }
    const view=performanceProject({...this.project,automation,patterns:Array.from(patterns),clips},'song')
    for(const lane of view.automation) {
      const points=projectedPoints(view,lane)
      if(!points.length)continue
      const buffer=touched.get(identity(lane))!.play.points
      this.size+=points.length-buffer.length
      if(this.size>1_000_000)throw new Error('Thin the pattern events in this performance.')
      buffer.length=0
      for(const point of points)buffer.push(point)
    }
  }
}
