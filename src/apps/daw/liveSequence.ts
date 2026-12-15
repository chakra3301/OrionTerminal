import { stepsPerBeat, type Clip, type Project } from './model'
import { catalog, lookup, syncDuration, type Catalog, type Lane, type Surface } from './liveGrid'
import { clipPeriods } from './editorsSources'
import { compileScore, type Score } from './audioPlan'

export type Cue={at:number;col:number;velocity:number;phase?:number}
export type Run={col:number;clip:Clip;velocity:number}
export type Cut={id:string;at:number}
type LaneState={active?:Run;pending?:Cue;recent:Run[];queue:Cue[];held?:number}
export const syncStep=(next:number,sync:number)=>sync?Math.ceil(next/sync)*sync:next
const finish=(run:Run)=>run.clip.start+run.clip.length
const maxClips=100_000
const minCycle=1/24

// An independent clock for each lane shares a common beat grid. The sequence
// also owns the take, so capture never samples time from the screen refresh.
export class LiveSequence {
  private state=new Map<number,LaneState>()
  private catalog:Catalog
  private surface:Surface
  private meter:Project
  private periods:Map<string,number>
  private through=0
  readonly take:Clip[]=[]

  constructor(p:Project,surface:Surface) {
    this.meter=p
    this.periods=clipPeriods(p)
    this.catalog=catalog(p)
    this.surface=surface
  }

  update(p:Project,surface:Surface) {
    if(this.meter!==p)this.periods=clipPeriods(p)
    this.meter=p
    this.catalog=catalog(p)
    this.surface=surface
  }

  private length(row:Lane,col:number) {
    const source=lookup(this.catalog,row.cells[col])
    return source?.clip?.length??source?.pattern.length??0
  }

  cue(index:number,col:number,velocity=1,sync?:number,toggle=false,held=false) {
    const row=this.surface.rows[index]
    if(!row)return
    const state:LaneState=this.state.get(row.track)??{recent:[],queue:[]}
    this.state.set(row.track,state)
    const chain=row.queue&&col>=0&&!held
    if(!chain)state.queue=[]
    if(!chain&&toggle&&state.pending?.col===col) {
      state.pending=undefined
      return
    }
    if(!chain&&toggle&&row.press==='latch'&&state.active?.col===col)col=-1
    state.held=held?col:undefined
    const id=sync??row.sync??this.surface.sync
    const beat=stepsPerBeat(this.meter)
    const length=this.length(row,col)
    const interval=id===-1?Math.min(length,beat*4):syncDuration(this.meter,id)
    let at=syncStep(this.through,interval),phase=0
    const previous=chain&&(state.queue.at(-1)??state.pending)
    if(previous&&previous.col>=0) {
      const end=previous.at+this.length(row,previous.col)-(previous.phase??0)
      at=Math.max(at,end)
    } else if(row.tolerant&&interval&&sync===undefined) {
      // Late launches may chase the missed edge without moving the clock
      // backwards into audio already submitted to the device.
      const late=this.through%interval
      if(late<Math.min(interval*.45,beat*.25)) {
        at=this.through
        phase=late
      }
    }
    if(row.position&&length) {
      const unit=syncDuration(this.meter,row.position)
      phase=(row.position===-1?at:Math.floor(at/unit)*unit)%length
    }
    const cue:Cue={at,col,velocity}
    if(phase>=1e-7&&phase<length-minCycle)cue.phase=phase
    if(previous&&previous.col>=0) {
      if(state.queue.length<127)state.queue.push(cue)
    } else if(col<0&&!state.active)state.pending=undefined
    else state.pending=cue
  }

  release(index:number,col:number) {
    const row=this.surface.rows[index]
    if(!row)return
    const s=this.state.get(row.track)
    if(!s||(s.pending?.col??s.active?.col)!==col)return
    s.held=undefined
    if(row.press==='motion'&&s.active?.col===col) {
      this.cue(index,this.follow(row,s.active),s.active.velocity,0)
    } else this.cue(index,-1,1,0)
  }

  scene(col:number,layer=false) {
    this.surface.rows.forEach((row,index)=>{
      const valid=lookup(this.catalog,row.cells[col])
      if(!valid||valid.clip?.muted) {
        if(!layer)this.cue(index,-1,1,this.surface.sync)
      } else this.cue(index,col,1,this.surface.sync)
    })
  }

  cancel() {
    for(const s of this.state.values()){s.pending=undefined;s.queue=[]}
  }

  status(track:number,step:number) {
    const s=this.state.get(track)
    if(!s)return {}
    const active=s.recent.find(r=>r.clip.start<=step&&finish(r)>step)
    const pending=s.pending
    return {active,pending,queue:s.queue}
  }

  private start(row:Lane,cue:Cue):Run|undefined {
    const {at,col,velocity}=cue
    const source=lookup(this.catalog,row.cells[col])
    if(!source||source.clip?.muted)return
    if(this.take.length>=maxClips)throw new Error('This take reached 100,000 clips. Capture it before starting a new take.')
    const c=source.clip
    const length=c?.length??source.pattern.length
    if(length<minCycle)throw new Error('A performance clip must be at least 1/24 of a step long.')
    const clip:Clip={...c,id:'live:'+row.track+':'+this.take.length,track:row.track,pattern:source.pattern.id,start:at,length}
    if(cue.phase&&cue.phase<length-minCycle) {
      const cycle=this.periods.get(source.pattern.id)
      const offset=(c?.offset??0)+cue.phase
      clip.offset=cycle?offset%cycle:Math.min(offset,1e6)
      clip.length-=cue.phase
      if(clip.fadeIn)clip.fadeIn=Math.max(0,clip.fadeIn-cue.phase)
    }
    if(velocity!==1)clip.gain=(clip.gain??1)*velocity
    this.take.push(clip)
    return {col,clip,velocity}
  }

  private follow(row:Lane,active:Run):number {
    if(row.motion==='once')return -1
    if(row.motion==='loop')return active.col
    const choices:number[]=[]
    row.cells.forEach((ref,i)=>{
      const s=lookup(this.catalog,ref)
      if(s&&!s.clip?.muted)choices.push(i)
    })
    if(row.motion==='next'||row.motion==='stay'||row.motion==='stop') {
      const next=choices.find(c=>c>active.col)
      if(next!==undefined)return next
      if(row.motion==='stop')return -1
      if(row.motion==='stay')return choices.at(-1)??-1
      return choices[0]??-1
    }
    const pool=row.motion==='exclusive'&&choices.length>1?choices.filter(c=>c!==active.col):choices
    return pool[Math.floor(Math.random()*pool.length)]??-1
  }

  // Return a half-open window. A cue exactly on the end belongs to the
  // following pump, so clicks between pumps can still replace that cue.
  advance(to:number) {
    const clips:Clip[]=[]
    const cuts:Cut[]=[]
    const from=this.through
    if(to<from)throw new Error('The performance clock cannot run backwards.')
    for(const row of this.surface.rows) {
      const s=this.state.get(row.track)
      if(!s)continue
      s.recent=s.recent.filter(r=>finish(r)>=from-4)
      if(s.active&&finish(s.active)>from)clips.push(s.active.clip)
      for(;;) {
        const end=s.active?finish(s.active):Infinity
        const queued=s.pending && s.pending.at<=end ? s.pending : undefined
        const at=queued?.at??end
        if(at>=to)break
        const prev=s.active
        const col=queued?.col??(s.held===prev!.col?prev!.col:this.follow(row,prev!))
        if(queued)s.pending=s.queue.shift()
        if(prev&&(queued||col<0)) {
          prev.clip.length=Math.min(prev.clip.length,at-prev.clip.start)
          cuts.push({id:prev.clip.id,at})
        }
        s.active=col<0?undefined:this.start(row,queued??{at,col,velocity:prev?.velocity??1})
        if(s.active) {
          clips.push(s.active.clip)
          s.recent.push(s.active)
        }
      }
    }
    this.through=to
    return {clips,cuts}
  }
}

export function baseScore(p:Project) {
  const score=compileScore({...p,clips:[]},'song','')
  score.length=score.span.end=Number.MAX_SAFE_INTEGER
  return score
}

export function windowScore(base:Score,parts:Clip[],muted:Set<number>):Score {
  const clips=parts.filter(c=>!muted.has(c.track)).sort((a,b)=>a.start-b.start)
  const through=new Float64Array(clips.length)
  const byId=new Map<string,Clip>()
  clips.forEach((c,i)=>{
    through[i]=Math.max(through[i-1]??0,c.start+c.length)
    byId.set(c.id,c)
  })
  return {...base,clips,through,byId}
}
