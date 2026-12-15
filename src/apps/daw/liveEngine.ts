import { prepareGranular } from './granularAudio'
import { prepareMini } from './miniWorklet'
import { prepareShaping } from './fxShaping'
import { schedule } from './audio'
import { midiOutCut, midiOutStop, midiOutUpdate, midiOutWindow } from './midiOut'
import { Mixer, protectedOutput } from './audioMixer'
import { SampleBank, type PlayingVoice } from './audioVoices'
import { prepareStrip } from './insertProcessor'
import { prepareMotion } from './noteFilter'
import { LiveEvents } from './liveEvents'
import { baseScore, LiveSequence, windowScore } from './liveSequence'
import type { Surface } from './liveGrid'
import type { Project } from './model'
import type { Score } from './audioPlan'

// AudioContext.currentTime is authoritative. The interval only refills the
// scheduler's lookahead and animation frames never trigger notes.
export class LiveEngine {
  readonly sequence:LiveSequence
  private ctx:AudioContext
  private bank:SampleBank
  private mixer:Mixer
  private voices=new Set<PlayingVoice>()
  private timer?:number
  private stopped=false
  private anchorTime?:number
  private anchorStep=0
  private next=0
  private project:Project
  private events:LiveEvents
  private base:Score
  private muted:Set<number>
  private fail:(error:unknown)=>void
  click=false

  constructor(p:Project,grid:Surface,fail:(error:unknown)=>void) {
    this.fail=fail
    this.project=p
    this.muted=new Set(p.mutedTracks)
    this.sequence=new LiveSequence(p,grid)
    this.events=new LiveEvents(p)
    this.base=baseScore(this.events.project)
    this.ctx=new AudioContext({latencyHint:'interactive'})
    this.bank=new SampleBank(this.ctx)
    this.mixer=new Mixer(this.ctx,protectedOutput(this.ctx))
  }

  get ready(){return this.anchorTime!==undefined}
  level(){return this.ready?this.mixer.level(0):0}
  position() {
    return this.anchorTime===undefined?0:Math.max(0,this.base.clock.step(this.base.clock.time(this.anchorStep)+(this.ctx.currentTime-this.anchorTime)))
  }

  async start() {
    try {
      await this.ctx.resume()
      while(!this.stopped) {
        const p=this.project
        await Promise.all([this.bank.prepare(p.channels,true,p.bpm), prepareMotion(this.ctx),prepareStrip(this.ctx),prepareShaping(this.ctx),prepareMini(this.ctx),prepareGranular(this.ctx)])
        if(this.stopped)return
        if(p!==this.project)continue
        this.mixer.update(this.events.project,'song')
        midiOutUpdate(p)
        this.anchorTime=this.ctx.currentTime+.018
        this.pump()
        if(!this.stopped)this.timer=window.setInterval(()=>this.pump(),16)
        break
      }
    } catch(e) { if(!this.stopped)this.fail(e) }
  }

  update(p:Project,grid:Surface) {
    if(this.stopped)return
    this.sequence.update(p,grid)
    if(this.project===p)return
    this.project=p
    midiOutUpdate(p)
    try {
      this.events=new LiveEvents(p)
      const score=baseScore(this.events.project)
      const muted=new Set(p.mutedTracks)
      if(this.ready) {
        if(this.base.seconds!==score.seconds||this.base.clock.dynamic||score.clock.dynamic) {
          // Keep already dispatched notes in place. Change tempo at the
          // first beat fraction that hasn't entered Web Audio's queue yet.
          this.anchorTime=this.anchorTime!+(this.base.clock.time(this.next)-this.base.clock.time(this.anchorStep))
          this.anchorStep=this.next
        }
        for(const voice of this.voices) {
          if(voice.clipId&&muted.has(Number(voice.clipId.split(':')[1])))voice.release(this.ctx.currentTime)
        }
        this.mixer.update(this.events.project,'song')
        void this.bank.prepare(p.channels,true,p.bpm).catch(e=>{
          if(!this.stopped&&this.project===p)this.fail(e)
        })
      }
      this.base=score
      this.muted=muted
    } catch(e) {this.fail(e)}
  }

  private pump() {
    if(this.stopped||this.anchorTime===undefined)return
    try {
      const now=this.ctx.currentTime
      const step=this.position()
      const clock=this.base.clock
      const timeAt=(s:number)=>this.anchorTime!+(clock.time(s)-clock.time(this.anchorStep))
      const from=Math.max(step,this.next)
      const to=clock.step(clock.time(step)+.072)
      if(to<=this.next)return
      for(const v of this.voices)if(v.end<=now)this.voices.delete(v)
      const {clips,cuts}=this.sequence.advance(to)
      this.events.window(clips,from)
      const score=windowScore(this.base,clips,this.muted)
      midiOutWindow(this.ctx,score,from,to,timeAt(from)+this.mixer.nativeDelay,from>this.next,this.project)
      schedule(this.bank,this.mixer,score,from,to,timeAt(from),from>this.next,this.voices,this.click)
      if(cuts.length) {
        const end=new Map(cuts.map(c=>[c.id,timeAt(c.at)]))
        for(const [id,t] of end)midiOutCut(this.ctx,id,t+this.mixer.nativeDelay)
        this.mixer.keys.cut(end)
        for(const voice of this.voices) {
          const t=voice.clipId?end.get(voice.clipId):undefined
          if(t!==undefined)voice.release(Math.max(t,now),.005)
        }
      }
      this.next=to
    } catch(e){this.fail(e)}
  }

  stop() {
    if(this.stopped)return
    this.stopped=true
    midiOutStop()
    window.clearInterval(this.timer)
    const now=this.ctx.currentTime
    for(const voice of this.voices)voice.release(now)
    this.voices.clear()
    this.mixer.output.gain.setTargetAtTime(0,now,.004)
    window.setTimeout(()=>{
      this.mixer.destroy()
      void this.ctx.close()
    },36)
  }
}
