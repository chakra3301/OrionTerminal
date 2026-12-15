import { loopClock, mapTempo, tempoMap } from './tempo'
import type { ClockFrame } from './midiClock'
import { midiOutWindow, midiOutStop, midiOutUpdate, midiOutClose, previewMidiOut } from './midiOut'
import { hitInfo, trackNote } from './channelSequence'
import { LiveNotes, type LiveHit } from './liveNotes'
import { keyAllowed } from './channelFunctions'
import { prepareGranular } from './granularAudio'
import { prepareMini } from './miniWorklet'
import type { ControllerOutput } from './model'
import { controllerScore } from './noteControlAudio'
import { prepareShaping, waitForProcessors } from './fxShaping'
import { slotProject } from './fxSwitch'
import { channelGates, triggerEnabled } from './mixerPlayback'
import { heldSampleStep, sampleTrigger } from './samplerSettings'
import { performanceProject } from './patternEvents'
import { clamp, type Channel, type Mode, type Note, type Project } from './model'
import { cycleOffset, visitBeats, clipGainAt, clipRamps, compileScore, loopStep, pcm16, retargetScore, sameRange, timedExpression, visitWindow, type TimeRange, type Score } from './audioPlan'
import { prepareStrip } from './insertProcessor'
import { prepareMotion } from './noteFilter'
import { expressions, type Expression } from './expression'
import { ChannelBus, Mixer, protectedOutput, type RenderTap } from './audioMixer'
import { constrainVoices, SampleBank, sound, tick, type PlayingVoice } from './audioVoices'
import { NativeStreams, previewNative, updateNativePreviews } from './unitStream'
import { layerMix, layerPreview, layerSolo } from './routingLayers'
import { nativeDestination, renderNativeEffects } from './unitEffects'

type Settings = {
  project: Project
  mode: Mode
  patternId: string
  loop: boolean
  metronome: boolean
  range?: TimeRange
}

type Playback = {
  settings: Settings
  score: Score
  mixer: Mixer
  streams: NativeStreams
  voices: Set<PlayingVoice>
  anchorTime: number
  anchorStep: number
  nextStep: number
  chase: boolean
  refresh?: Set<string>
  reclip?: Set<string>
}

export function schedule(
  bank: SampleBank, mixer: Mixer, score: Score,
  start: number, end: number, time: number, chase: boolean,
  voices: Set<PlayingVoice>, metronome = false, cap = 512, refresh?: Set<string>, reclip?: Set<string>,
) {
  const {clock}=score
  const origin=clock.time(start)
  const at = (step: number) => time + (clock.time(step)-origin)
  mixer.automate(start, end, time, score.seconds,clock)
  const checkCapacity = () => {
    if (voices.size >= cap) throw new Error('Too many simultaneous notes for the audio engine. Reduce overlapping notes or shorten release times.')
  }
  type Hit = [Channel, Note, number, number, number, string]
  const hits:Hit[]=[]
  visitWindow(score, start, end, chase || !!refresh?.size || !!reclip?.size, (...hit:Hit) => {
    const [channel,,step,elapsed,,clipId] = hit
    if(channel.voice==='native'||channel.voice==='midiout'&&!mixer.keys.has(channel.midiOut?.port??0))return
    if (elapsed > 0 && !chase && step === start && !refresh?.has(channel.id) &&
        !reclip?.has(clipId) && score.byId.get(clipId)?.start!==step) return
    if (hits.length >= cap) throw new Error('Too many notes in a single playback window.')
    hits.push(hit)
  })
  // Playlist traversal is by clip. Chronological order matters for group cuts
  // across channels and for stealing the oldest voice of a polyphonic part.
  hits.sort((a,b)=>a[2]-b[2])
  // Notes to mixer effects stay on the sample clock, including offline
  // renders. Hardware delivery remains separate and explicitly armed.
  for(const [channel,note,step,,duration,clipId] of hits)if(channel.voice==='midiout'){
    const clip=score.byId.get(clipId)
    mixer.keys.note(channel,note.pitch,note.velocity*(clip?clipGainAt(clip,step):1),at(step),duration,clipId)
  }
  mixer.keys.flush()
  // Queue the note controllers first. Layer branches can share an onset
  // with the pad they modulate, independent of the Channel Rack order.
  if(mixer.attacks)for(const [channel,note,step,elapsed,duration,clipId] of hits) {
    if(channel.controller&&mixer.generators.has(channel.id)&&score.byId.get(clipId)?.gain!==0)
      mixer.attacks.note(channel.id,note.pitch,note.velocity,at(step),duration,elapsed,clock.bpm(step),note.modX,note.modY)
  }
  const trims=new Map<string,Map<AudioNode,GainNode>>()
  for (const [channel,note,step,elapsed,duration,clipId] of hits) {
    if(channel.voice==='midiout')continue
    const clip=score.byId.get(clipId)!
    if(channel.controller){
      if(clip.gain!==0)mixer.generators.get(channel.id)?.play(note.pitch,note.velocity,at(step),duration,elapsed,clock.bpm(step),undefined,note.modX,note.modY)
      continue
    }
    if(mixer.gates.has(channel.id)){
      mixer.attacks?.strike(channel.id,at(step),step,clock.bpm(step))
      if(!triggerEnabled(mixer.gates,channel,elapsed?clock.step(clock.time(step)-elapsed):step))continue
    }
    const layer=layerMix(note)
    const input=layer?.pan?mixer.strip(channel.id)?.layerInput(channel,layer.pan):undefined
    let target:AudioNode|undefined=input??mixer.input(channel.id)
    if (!target || clip.gain===0) continue
    checkCapacity()
    // Put clip gain after the instrument. Multiplying velocity here would
    // change multisample zone selection and the timbre of velocity layers.
    if (clip.gain!==undefined||clip.fadeIn||clip.fadeOut||score.range) {
      let group=trims.get(clipId)
      if(!group)trims.set(clipId,group=new Map())
      let trim=group.get(target)
      if(!trim) {
        trim=bank.ctx.createGain()
        group.set(target,trim)
        const stop=Math.min(clip.start+clip.length,score.span.end)
        const end=score.range&&stop===score.range.end?Math.max(step,clock.step(clock.time(stop)-.003)):stop
        trim.gain.setValueAtTime(clipGainAt(clip,step),at(step))
        for(const point of clipRamps(clip))if(point>step&&point<end) {
          trim.gain.linearRampToValueAtTime(clipGainAt(clip,point),at(point))
        }
        if(end>step)trim.gain.linearRampToValueAtTime(clipGainAt(clip,end),at(end))
        if(end<stop)trim.gain.linearRampToValueAtTime(0,at(stop))
        trim.connect(target)
      }
      target=trim
    }
    const info=hitInfo(note)
    const gain=(info?.gain??1)*(layer?.gain??1)
    if(gain!==1){
      const feedback=bank.ctx.createGain()
      feedback.gain.value=gain
      feedback.connect(target)
      target=feedback
    }
    mixer.attacks?.strike(channel.id,at(step),step,clock.bpm(step))
    const child=layer?.tune?{...channel,tune:channel.tune+layer.tune}:channel
    const pan=(note.pan??0)+(input?0:layer?.pan??0)
    const oneShot=sampleTrigger(channel,note.length<=1,info?.gated)
    const length=note.rackStep&&!info?.gated&&heldSampleStep(channel)
      ?Math.max(duration,clock.time(score.span.end)-clock.time(step)):duration
    const voice = sound(bank, target, child, note.pitch, note.velocity, pan,
      at(step), length, elapsed, oneShot, clipId + '/' + note.id, clock.bpm(step), timedExpression(score,note,step,elapsed),mixer.strip(channel.id),channel.misc?.addRoot?mixer.masterPitchAt(step):0)
    if (voice) {
      mixer.follow(channel.id,voice.pitched)
      voice.step=!!note.rackStep
      if((!channel.muted||mixer.gates.has(channel.id))&&!info?.echo)constrainVoices(voices,channel,voice.start,voice.padCut)
      voice.clipId = clipId
      voices.add(voice)
    }
  }
  if (metronome) {
    visitBeats(score.meter,start,end,(step,accent)=>{
      checkCapacity()
      voices.add(tick(bank,mixer.output,at(step),accent))
    })
  }
}

function engine() {
  const ctx = new AudioContext({latencyHint: 'interactive'})
  const meter = ctx.createAnalyser()
  meter.fftSize = 2048
  meter.connect(protectedOutput(ctx))
  return {ctx, bank: new SampleBank(ctx), target: meter}
}

function transportStep(state: Playback, time: number) {
  if(time<=state.anchorTime)return state.anchorStep
  const {clock,cycles}=state.score
  const run=state.settings.loop?cycles:clock
  return run.step(clock.time(state.anchorStep)+(time-state.anchorTime))
}

function localStep(state: Playback, time: number) {
  const step = transportStep(state, time)
  return loopStep(step,state.score.span,state.settings.loop)
}

export type PlaybackTap={
  prepare:(context:AudioContext)=>Promise<void>
  start:(mixer:Mixer,anchor:number,cycle?:{first:number;repeat:number})=>void
}

export class DawAudio {
  // Audition windows own a private transport. They still feed internal
  // MIDI-controlled effects, but cannot program or stop the user's devices.
  private readonly externalMidi:boolean
  constructor({externalMidi=true}:{externalMidi?:boolean}={}){this.externalMidi=externalMidi}

  private live?: ReturnType<typeof engine>
  private project?: Project
  private audition?: Mixer
  private generation = 0
  private pending?: {settings: Settings; start: number; countIn:number; cancel:AbortController}
  private current?: Playback
  private timer?: number
  private idle?: number
  private externalTempo?:number
  private rest = 0
  private previews = new Set<() => void>()
  private previewVoices = new Set<PlayingVoice>()
  private readonly liveNotes=new LiveNotes()
  onPreviewError?:(e:unknown)=>void
  lastError?: string

  // Wall-clock projection of the scheduled score, including native insert
  // and output latency. A MIDI client gets no access to the audio nodes.
  clockFrame():ClockFrame|undefined {
    const state=this.current,ctx=this.live?.ctx
    if(!state||!ctx)return
    const stamp=ctx.getOutputTimestamp?.()
    const base=stamp?.performanceTime&&stamp.contextTime!==undefined
      ?stamp.performanceTime-1000*stamp.contextTime
      :performance.now()+1000*((ctx.outputLatency||ctx.baseLatency||0)-ctx.currentTime)
    const {score,anchorStep,anchorTime}=state
    const timeline=state.settings.loop?score.cycles:score.clock
    const origin=score.clock.time(anchorStep)
    const anchor=base+1000*(anchorTime+state.mixer.nativeDelay)
    return {token:this.generation,span:score.span,loop:state.settings.loop,end:state.settings.loop?Infinity:score.span.end,
      at:step=>anchor+(timeline.time(step)-origin)*1000,
      step:when=>when<=anchor?anchorStep:timeline.step(origin+(when-anchor)/1000)}
  }

  private tempoScore(score:Score,settings?:Settings){
    const clock=this.externalTempo!==undefined?mapTempo([],this.externalTempo):
      settings?tempoMap(settings.project,settings.mode,settings.patternId):undefined
    return clock?{...score,clock,cycles:loopClock(clock,score.span)}:score
  }

  // External pulses adjust scheduling only. Never edit the saved tempo,
  // tempo envelopes, history or offline render. Already-issued notes retain
  // their attack times. Keep the next scheduling boundary in musical units.
  followTempo(bpm?:number) {
    if(bpm!==undefined&&(!Number.isFinite(bpm)||bpm<10||bpm>522))return
    if(this.externalTempo===bpm||bpm!==undefined&&this.externalTempo!==undefined&&Math.abs(this.externalTempo-bpm)<.02)return
    this.externalTempo=bpm
    const state=this.current,ctx=this.live?.ctx
    if(!state||!ctx)return
    const at=Math.max(state.anchorTime,ctx.currentTime)
    const step=transportStep(state,at)
    const base=state.settings.loop?cycleOffset(step,state.score.span):0
    state.anchorTime=at
    state.anchorStep=step-base
    state.nextStep-=base
    state.score=this.tempoScore(state.score,state.settings)
  }

  private suspendWhenIdle() {
    window.clearTimeout(this.idle)
    if (this.live && !this.playing() && !this.previews.size) {
      this.idle = window.setTimeout(() => {
        if (!this.live || this.playing() || this.previews.size) return
        this.audition?.destroy()
        this.audition = undefined
        void this.live.ctx.suspend()
      }, this.audition ? 5000 : 1000)
    }
  }

  async play(project: Project, mode: Mode, patternId: string, step: number, loop: boolean, metronome: boolean, range?:TimeRange, countIn=0,tap?:PlaybackTap) {
    this.stop()
    if(this.externalMidi)midiOutUpdate(project)
    this.project = project
    project=performanceProject(project,mode,patternId)
    window.clearTimeout(this.idle)
    this.lastError = undefined
    const {ctx, bank, target} = this.live ??= engine()
    const request = {settings: {project, mode, patternId, loop, metronome, range}, start: Math.max(0, step),countIn,cancel:new AbortController()}
    this.pending = request
    try {
      await ctx.resume()
      await Promise.all([prepareMotion(ctx),prepareStrip(ctx),prepareShaping(ctx),prepareMini(ctx),prepareGranular(ctx),tap?.prepare(ctx)])
      while (this.pending === request) {
        const settings = request.settings
        await bank.prepare(settings.project.channels, true, settings.project.bpm)
        if (this.pending !== request) break
        if (settings !== request.settings) continue
        const score = this.tempoScore(compileScore(settings.project, settings.mode, settings.patternId,settings.range))
        if (!(score.length > 0)) throw new Error('Choose a pattern with a positive length.')
        const mixer = new Mixer(ctx, target)
        const anchorStep = request.start < score.span.start || request.start >= score.span.end ? score.span.start : request.start
        const streams:NativeStreams=new NativeStreams(ctx,mixer,error=>{
          if(this.current?.streams!==streams)return
          this.lastError=error.message
          this.stop()
        })
        try {
          mixer.update(settings.project,settings.mode)
          await streams.prepare(settings.project,score,anchorStep,settings.loop,request.cancel.signal)
        } catch(error) {
          streams.close()
          mixer.destroy()
          throw error
        }
        if(this.pending!==request||request.settings!==settings) {
          streams.close()
          mixer.destroy()
          continue
        }
        this.current = {
          settings, score, mixer, streams, voices: new Set(), anchorTime: ctx.currentTime + .018,
          anchorStep, nextStep: anchorStep, chase: true,
        }
        const countMeter=score.meter.at(anchorStep)
        for(let beat=0;beat<Math.min(64,countIn);beat++) {
          this.current.voices.add(tick(bank,mixer.output,this.current.anchorTime,beat%countMeter.signature.numerator===0))
          this.current.anchorTime+=countMeter.beat*15/score.clock.bpm(anchorStep)
        }
        tap?.start(mixer,this.current.anchorTime,settings.loop?{
          first:score.clock.time(score.span.end)-score.clock.time(anchorStep),repeat:score.cycles.duration,
        }:undefined)
        this.pump()
        this.pending = undefined
        if (this.current) this.timer = window.setInterval(() => this.resumePump(), 25)
        break
      }
    } catch (error) {
      if (this.pending !== request) return
      this.stop()
      throw error
    }
  }

  update(project: Project, mode: Mode, patternId: string, loop: boolean, metronome: boolean, range?:TimeRange) {
    if(this.externalMidi)midiOutUpdate(project)
    this.project = project
    if (this.audition) {
      try {
        this.audition.update(project, 'pattern')
        updateNativePreviews(this.audition,project)
      } catch (error) {
        this.lastError = error instanceof Error ? error.message : 'Mixer update failed.'
        this.stop()
        return
      }
    }
    if(!this.pending&&!this.current)return
    try {project=performanceProject(project,mode,patternId)}
    catch(e){this.lastError=e instanceof Error?e.message:'Playback failed.';this.stop();return}
    const settings = {project, mode, patternId, loop, metronome, range}
    if (this.pending) this.pending.settings = settings
    const state = this.current
    if (!state || !this.live) return
    const old = state.settings
    if (old.project === project && old.mode === mode && old.patternId === patternId &&
        old.loop === loop && old.metronome === metronome && sameRange(old.range,range)) return

    const {ctx, bank} = this.live
    let score:Score
    try {
      const same=old.mode===mode&&(mode==='song'||old.patternId===patternId)
      score=(same?retargetScore(state.score,old.project,project,range):undefined)??compileScore(project,mode,patternId,range)
    }
    catch(error) {
      this.lastError=error instanceof Error?error.message:'Unable to schedule notes.'
      this.stop()
      return
    }
    if (!(score.length > 0)) { this.stop(); return }
    const now = ctx.currentTime
    const anchor = Math.max(now + .004, state.anchorTime)
    const restart = old.mode !== mode || (mode === 'pattern' && old.patternId !== patternId)
      || !sameRange(score.range,state.score.range)||old.project.layers!==project.layers
      || old.project.triggerPatterns!==project.triggerPatterns||score.span.repeat!==state.score.span.repeat
    if(restart&&this.externalMidi)midiOutStop()
    const position = localStep(state,anchor)
    const step = position<score.span.start||position>=score.span.end?score.span.start:position
    const reclip=new Set<string>()
    if(!restart&&score.clips!==state.score.clips)for(const clip of score.clips) {
      const c=state.score.byId.get(clip.id)
      if(!c||clip.start!==c.start||clip.length!==c.length||clip.offset!==c.offset||clip.pattern!==c.pattern
         ||clip.gain!==c.gain||clip.fadeIn!==c.fadeIn||clip.fadeOut!==c.fadeOut
         ||clip.fadeInCurve!==c.fadeInCurve||clip.fadeOutCurve!==c.fadeOutCurve)reclip.add(clip.id)
    }
    if(reclip.size)state.reclip=reclip
    // Invalidate just the lookahead window. Existing notes continue through
    // fader, mute and automation edits without repeatedly firing their attacks.
    for (const voice of state.voices) {
      if (restart || voice.start >= anchor || (voice.clipId !== undefined && (!score.byId.has(voice.clipId)||reclip.has(voice.clipId)))) {
        voice.release(now)
        state.voices.delete(voice)
      }
    }
    try {
      state.mixer.keys.revise(anchor,restart,score.byId,reclip)
      state.mixer.update(project, mode)
      updateNativePreviews(state.mixer,project)
    } catch (error) {
      this.lastError = error instanceof Error ? error.message : 'Mixer update failed.'
      this.stop()
      return
    }
    state.settings = settings
    state.score = this.tempoScore(score)
    state.anchorTime = anchor
    state.anchorStep = state.nextStep = step
    state.chase = restart
    void bank.prepare(project.channels, true, project.bpm).then(changed => {
      if (this.current !== state || !changed.length) return
      state.refresh ??= new Set()
      for (const id of changed) state.refresh.add(id)
    }).catch((err: Error) => {
      if (this.current === state) this.lastError = err.message
    })
    this.resumePump()
  }

  async restretch(){
    const project=this.project
    if(!project)return 0
    const clips=project.channels.filter(c=>c.voice==='sample'&&c.sample&&!c.font)
    if(!clips.length)return 0
    const live=this.live??=engine()
    live.bank.stretch.prune(new Set(project.channels.filter(c=>!clips.includes(c)).map(c=>c.id)))
    const changed=await live.bank.prepare(clips,false,project.bpm)
    if(this.live!==live||this.project!==project)return 0
    if(this.current&&changed.length){
      this.current.refresh??=new Set()
      for(const id of changed)this.current.refresh.add(id)
      this.resumePump()
    }else this.suspendWhenIdle()
    return changed.length
  }

  private resumePump() {
    try {
      this.pump()
    } catch (error) {
      this.lastError = error instanceof Error ? error.message : 'Audio playback interrupted.'
      this.stop()
    }
  }

  private pump() {
    const state = this.current
    if (!state || !this.live) return
    const {ctx, bank} = this.live
    const now = ctx.currentTime
    const {score, voices, settings} = state
    const {clock,cycles,span} = score
    const step = transportStep(state, now)
    if (!settings.loop && now-state.anchorTime >= clock.time(span.end)-clock.time(state.anchorStep)+state.mixer.nativeDelay) {
      this.stop()
      this.rest = span.end
      return
    }
    state.streams.pump(score,step,Math.max(now,state.anchorTime),settings.loop,settings.project)
    for (const voice of voices) if (voice.end <= now) voices.delete(voice)
    if (state.nextStep < step) {
      // After a background-tab stall, chase sustained notes once instead of
      // firing every missed attack in a single burst.
      state.nextStep = step
      state.chase = true
    }
    const horizon = transportStep(state,Math.max(now,state.anchorTime)+.145)
    const end = settings.loop ? horizon : Math.min(span.end, horizon)
    while (state.nextStep < end) {
      const base=cycleOffset(state.nextStep,span)
      const until = Math.min(end, base + span.end)
      if (until <= state.nextStep) break
      const time = state.anchorTime + (cycles.time(state.nextStep)-clock.time(state.anchorStep))
      if (state.refresh) for (const voice of voices) {
        if (voice.channel && state.refresh.has(voice.channel)) voice.release(time)
      }
      if(this.externalMidi)midiOutWindow(ctx,score,Math.max(span.start,state.nextStep-base),Math.min(span.end,until-base),
        time+state.mixer.nativeDelay,state.chase,settings.project)
      schedule(bank, state.mixer, score, Math.max(span.start, state.nextStep - base), Math.min(span.end,until - base), time,
        state.chase, voices, settings.metronome, 512, state.refresh,state.reclip)
      state.refresh = undefined
      state.reclip = undefined
      state.nextStep = until
      state.chase = (!!score.range||span.repeat!==undefined)&&until===base+span.end
    }
  }

  playing() { return !!this.current || !!this.pending }

  lead() {
    return this.current&&this.live?Math.max(0,this.current.anchorTime-this.live.ctx.currentTime):0
  }

  // Resume on the user's Play gesture. An external MIDI key alone may not
  // be permitted to create the output context. This never opens an input.
  async primeOutput() {
    const {ctx}=this.live??=engine()
    window.clearTimeout(this.idle)
    try{
      await ctx.resume()
      await Promise.all([prepareMotion(ctx),prepareStrip(ctx),prepareShaping(ctx),prepareMini(ctx),prepareGranular(ctx)])
    }finally{this.suspendWhenIdle()}
  }

  // Use the position heard at the speakers. The first key of a synchronized
  // chord can arrive while the graph is being prepared, before anchorTime.
  inputStep() {
    const current=this.current,ctx=this.live?.ctx
    if(!current||!ctx)return this.pending&&!this.pending.countIn?this.pending.start:undefined
    if(this.lead()>.02)return
    const output=(ctx.outputLatency||ctx.baseLatency||0)+current.mixer.nativeDelay
    return localStep(current,ctx.currentTime-output)
  }

  recordingPosition() {
    const ctx=this.live?.ctx
    const current=this.current
    const step=current&&this.lead()>0?current.anchorStep:this.position()
    return {step,delay:Math.round(1000*(this.lead()+(ctx?.outputLatency||ctx?.baseLatency||0)+(current?.mixer.nativeDelay??0)))}
  }

  position() {
    if (this.current && this.live) return localStep(this.current, this.live.ctx.currentTime)
    return this.pending?.start ?? this.rest
  }

  // Read-only branch. Clients must disconnect their own nodes only.
  tap(insert:number,slot?:number) {return (this.current?.mixer??this.audition)?.tap(insert,slot)}
  stereo(insert:number) { return (this.current?.mixer ?? this.audition)?.stereo(insert) }
  level(insert: number) { return (this.current?.mixer ?? this.audition)?.level(insert) ?? 0 }

  performance() {
    const ctx=this.live?.ctx
    let voices=0
    if(ctx)for(const list of [this.current?.voices,this.previewVoices]) {
      if(list)for(const v of list)if(v.channel&&v.start<=ctx.currentTime&&v.end>ctx.currentTime)voices++
    }
    return {voices,bytes:this.live?.bank.decodedBytes()??0,rate:ctx?.sampleRate,
      latency:ctx?(ctx.outputLatency||ctx.baseLatency||0)+(this.current?.mixer.nativeDelay??0):undefined}
  }
  monitoring() { return !!this.current || !!this.audition }
  sampleRate() { return this.live?.ctx.sampleRate ?? 44100 }
  spectrum(index:number,bins:Uint8Array<ArrayBuffer>) {
    bins.fill(0)
    const mixer = this.current?.mixer ?? this.audition
    mixer?.spectrum(index,bins)
  }
  controller(index:number,slot:number,out:ControllerOutput,channel?:string) {return (this.current?.mixer??this.audition)?.controller(index,slot,out,channel)}
  reduction(index:number,slot:number) { return (this.current?.mixer ?? this.audition)?.reduction(index,slot) ?? 0 }

  waveform(scope: Float32Array<ArrayBuffer>) {
    scope.fill(0)
    this.live?.target.getFloatTimeDomainData(scope)
  }

  stop() {
    if(this.externalMidi)midiOutStop()
    ++this.generation
    this.pending?.cancel.abort()
    this.pending = undefined
    this.rest = 0
    this.liveNotes.stop()
    for (const end of this.previews) end()
    this.audition?.destroy()
    this.audition = undefined
    window.clearInterval(this.timer)
    this.timer = undefined
    const state = this.current
    this.current = undefined
    this.suspendWhenIdle()
    if (!state || !this.live) return
    state.streams.close()
    const now = this.live.ctx.currentTime
    for (const v of state.voices) v.release(now)
    state.mixer.output.gain.setTargetAtTime(0, now, .004)
    window.setTimeout(() => state.mixer.destroy(), 35)
  }

  async listen(buffer:AudioBuffer,at:number,gain:number,speed:number,loop:boolean,limit:boolean,signal:AbortSignal) {
    const generation=this.generation
    window.clearTimeout(this.idle)
    const {ctx,target}=this.live??=engine()
    try{await ctx.resume()}catch(error){this.suspendWhenIdle();throw error}
    if(signal.aborted||generation!==this.generation){this.suspendWhenIdle();return}
    const input=ctx.createBufferSource(),trim=ctx.createGain()
    input.buffer=buffer
    input.loop=loop
    input.playbackRate.value=speed
    input.connect(trim).connect(target)
    const start=ctx.currentTime+.004
    const offset=clamp(at,0,.99999)*buffer.duration
    const duration=loop?Infinity:Math.min(limit?5:Infinity,(buffer.duration-offset)/speed)
    trim.gain.value=0
    trim.gain.linearRampToValueAtTime(gain,start+.002)
    const done=()=>{
      signal.removeEventListener('abort',stop)
      this.previews.delete(stop)
      input.disconnect()
      trim.disconnect()
      this.suspendWhenIdle()
    }
    const stop=()=>{
      const now=ctx.currentTime
      this.previews.delete(stop)
      trim.gain.cancelScheduledValues(now)
      trim.gain.setTargetAtTime(0,now,.002)
      input.stop(now+.012)
    }
    input.onended=done
    this.previews.add(stop)
    signal.addEventListener('abort',stop,{once:true})
    input.start(start,offset)
    if(Number.isFinite(duration))input.stop(start+duration)
    return {
      position:()=>{
        const t=Math.max(0,ctx.currentTime-start)
        if(!this.previews.has(stop)||t>=duration)return
        return ((offset+t*speed)/buffer.duration)%1
      },
      gain:(n:number)=>{if(!signal.aborted)trim.gain.setTargetAtTime(n,ctx.currentTime,.01)},
    }
  }

  async preview(channel: Channel, pitch: number, velocity = 1, lengthSeconds = .34, signal?: AbortSignal,color?:number) {
    if(this.project?.layers?.length) {
      const layers=layerPreview(this.project,channel,pitch,velocity,color)
      await Promise.all(layers.map(hit=>this.auditionKey(hit.channel,hit.pitch,hit.velocity,lengthSeconds,signal,hit.note,color)))
      return
    }
    return this.auditionKey(channel,pitch,velocity,lengthSeconds,signal,undefined,color)
  }

  private auditionKey(channel:Channel,pitch:number,velocity:number,length:number,signal?:AbortSignal,input?:Note,color?:number){
    if(signal?.aborted||!keyAllowed(channel,pitch))return
    const f=channel.misc
    if(!f&&color===undefined)return this.previewVoice(channel,pitch,velocity,length,signal,input)
    const note:Note=input?{...input}:{id:'preview',start:0,length:1,channel:channel.id,pitch,velocity,color}
    if(f&&!channel.audioClip&&(f.direction||f.feedback||f.shift||f.mono||f.porta||(f.gate??1447)<1447)){
      this.liveNotes.start(channel,note,length,channel.drum?undefined:signal,this.project??{bpm:120},
        hit=>this.previewVoice(channel,hit.note.pitch,hit.note.velocity,hit.duration,hit.signal,hit.note,hit),
        e=>this.onPreviewError?.(e))
      return
    }
    if(f)trackNote(note,f)
    return this.previewVoice(channel,pitch,velocity,length,signal,note)
  }

  private async previewVoice(channel:Channel,pitch:number,velocity:number,lengthSeconds:number,signal?:AbortSignal,note?:Note,hit?:LiveHit) {
    if(channel.voice==='midiout'){
      const keys=(this.current?.mixer??this.audition)?.keys
      if(keys&&this.live){
        keys.note(channel,pitch,velocity,this.live.ctx.currentTime,lengthSeconds,undefined,signal)
        keys.flush()
      }
      if(!this.externalMidi)return
      return previewMidiOut(channel,pitch,velocity,lengthSeconds,signal,channel.ignoreMasterPitch?0:this.project?.masterPitch,note?.color)
    }
    // Pad hits are one-shots. Key-up still ends recorded notes in the transport.
    if(channel.drum&&!hit)signal=undefined
    const generation = this.generation
    window.clearTimeout(this.idle)
    const live = this.live ??= engine()
    const {ctx, bank, target} = live
    try {
      await ctx.resume()
      await Promise.all([prepareMotion(ctx),prepareStrip(ctx),prepareShaping(ctx),prepareMini(ctx),prepareGranular(ctx)])
      await bank.prepare([channel], false, this.project?.bpm)
    } catch (error) {
      this.suspendWhenIdle()
      if (generation !== this.generation) return
      throw error
    }
    if (generation !== this.generation || signal?.aborted) { this.suspendWhenIdle(); return }
    // Project channels audition through their actual sends and effects. New
    // sounds in the browser have no insert assignment yet and preview dry.
    if (!this.current && !this.pending && !this.audition && this.project?.channels.some(c=>c.id === channel.id)) {
      const mixer = new Mixer(ctx,target)
      try {
        mixer.update(this.project,'pattern')
        this.audition = mixer
      } catch (error) {
        mixer.destroy()
        this.suspendWhenIdle()
        throw error
      }
    }
    const mixer=this.current?.mixer??this.audition
    if(channel.controller){
      mixer?.attacks?.note(channel.id,pitch,velocity,ctx.currentTime,lengthSeconds,0,this.project?.bpm??120,
        note?.modX,note?.modY,signal,()=>ctx.currentTime)
      mixer?.generators.get(channel.id)?.play(pitch,velocity,ctx.currentTime,lengthSeconds,0,this.project?.bpm??120,signal)
      this.suspendWhenIdle()
      return
    }
    const routed = mixer?.input(channel.id)
    const strip = routed ? undefined : new ChannelBus(ctx)
    strip?.update(channel,target,false,this.project?.bpm)
    if(channel.voice==='native') {
      const job=new AbortController()
      const cancel=()=>job.abort()
      if(this.previews.size>=48)this.previews.values().next().value?.()
      this.previews.add(cancel)
      signal?.addEventListener('abort',cancel,{once:true})
      try {
        await previewNative(channel,pitch,velocity,clamp(lengthSeconds,.01,180),this.project?.bpm??120,
          routed??strip!.input,job.signal,channel.ignoreMasterPitch?0:this.project?.masterPitch,mixer)
      } catch(e) {
        if(!job.signal.aborted)throw e
      } finally {
        signal?.removeEventListener('abort',cancel)
        this.previews.delete(cancel)
        strip?.destroy()
        this.suspendWhenIdle()
      }
      return
    }
    let expression:Expression|undefined=hit?.motion
    if(note&&!expression){
      const motion=new Map<Note,Expression>()
      expressions([{note,at:0}],15/(this.project?.bpm??120),motion)
      expression=motion.get(note)
    }
    const layer=note&&layerMix(note)
    const input=layer?.pan?(strip??mixer?.strip(channel.id))?.layerInput(channel,layer.pan):undefined
    let output=input??routed??strip!.voiceInput
    const info=note&&hitInfo(note)
    const gain=(info?.gain??1)*(layer?.gain??1)
    if(gain!==1){
      const feedback=ctx.createGain()
      feedback.gain.value=gain
      feedback.connect(output)
      output=feedback
    }
    const onset=ctx.currentTime+.003+(hit?.delay??0)
    mixer?.attacks?.strike(channel.id,onset,this.current?.nextStep??0,this.project?.bpm??120)
    const child=layer?.tune?{...channel,tune:channel.tune+layer.tune}:channel
    const pan=(note?.pan??0)+(input?0:layer?.pan??0)
    const voice = sound(bank,output,child,pitch,velocity,pan,onset,
      clamp(lengthSeconds,.001,180),0,sampleTrigger(channel,hit?.oneShot??!signal,info?.gated),undefined,this.project?.bpm,expression,strip??mixer?.strip(channel.id),mixer?.masterPitchAt())
    if (!voice) { strip?.destroy(); this.suspendWhenIdle(); return }
    if(strip)strip.follow(voice.pitched)
    else mixer?.follow(channel.id,voice.pitched)
    if(!info?.echo)constrainVoices(this.previewVoices,channel,voice.start,voice.padCut)
    this.previewVoices.add(voice)
    if (this.previews.size >= 48) this.previews.values().next().value?.()
    let timer: number
    const clear = () => {
      window.clearTimeout(timer)
      strip?.destroy()
      this.previews.delete(cancel)
      this.previewVoices.delete(voice)
      this.suspendWhenIdle()
      signal?.removeEventListener('abort', release)
    }
    const cancel = () => {
      voice.release(ctx.currentTime)
      clear()
    }
    const release = () => {
      const releaseTime=voice.keyRelease ?? channel.release
      if (voice.keyUp) voice.keyUp(ctx.currentTime)
      else voice.release(ctx.currentTime, Math.max(.008, releaseTime))
      window.clearTimeout(timer)
      timer = window.setTimeout(clear, 40 + releaseTime * 1000)
    }
    timer = window.setTimeout(clear, 40 + 1000 * (voice.end - ctx.currentTime))
    this.previews.add(cancel)
    signal?.addEventListener('abort', release, {once: true})
  }

  dispose() {
    this.stop()
    if(this.externalMidi)midiOutClose()
    window.clearTimeout(this.idle)
    void this.live?.ctx.close()
    this.live = undefined
    this.project = undefined
  }
}

export async function renderWav(project: Project, mode: Mode, patternId: string, includeTail = false,range?:TimeRange): Promise<Blob> {
  const pcm=await renderMix(project,mode,patternId,includeTail,range)
  return pcm16(pcm.getChannelData(0), pcm.getChannelData(1), pcm.sampleRate)
}

export async function renderMix(project: Project, mode: Mode, patternId: string, includeTail = false,range?:TimeRange,
  rate=44100,signal?:AbortSignal,progress?:(fraction:number)=>void,stems?:readonly RenderTap[]):Promise<AudioBuffer> {
  if(![32000,44100,48000,88200,96000].includes(rate))throw new Error('Unsupported sample rate.')
  signal?.throwIfAborted()
  project=performanceProject(project,mode,patternId)
  const score = compileScore(project, mode, patternId,range)
  // Keep layer sources until their notes have been dispatched, even when
  // only a child instrument is being rendered or soloed.
  const solo = layerSolo(project)
  const gates=channelGates(project,mode)
  const used = new Set<string>()
  for (const id of new Set(score.clips.map(clip => clip.pattern))) {
    const pattern = score.patterns.get(id)
    if (pattern) for (const entry of pattern.entries) used.add(entry.note.channel)
  }
  // An explicit note-off default can hold a link even in an empty pattern.
  for(const link of project.controllers??[])if(link.channel)used.add(link.channel)
  const ports=new Set<number>()
  for(const row of project.inserts)for(const fx of row.effects)if(fx?.type==='pitcher'||fx?.type==='grossbeat'){
    if(fx.params?.midiPort!==undefined&&fx.params.midiPort>=0)ports.add(fx.params.midiPort)
  }
  project={...project,channels:project.channels.filter(ch=>(ch.voice!=='midiout'||ports.has(ch.midiOut?.port??0))&&
    used.has(ch.id)&&(!ch.muted||gates.has(ch.id))&&(!solo.size||solo.has(ch.id)))}
  score.channels=new Map(project.channels.map(c=>[c.id,c]))
  const duration = score.cycles.duration + (includeTail ? 5 : 0)
  const frames = Math.round(duration * rate)
  if (!(frames > 0) || frames > rate * 1200) throw new Error('Choose up to 20 minutes of audio for this in-memory WAV export.')
  if(stems&&(!stems.length||stems.length>8||stems.some(tap=>{
    if(typeof tap!=='number'&&'signals'in tap)return tap.signals.length<1||tap.signals.length>2
    const i=typeof tap==='number'?tap:tap.insert
    return !Number.isInteger(i)||!project.inserts[i]
  })))
    throw new Error('Invalid mixer track selection.')
  if(frames*8*(stems?.length??1)>512*1024*1024)throw new Error('Choose a shorter time range or lower sample rate for this mix.')
  const controls=controllerScore(project,score,rate)
  const playback=slotProject(project,mode)
  return renderNativeEffects(playback,frames,rate,signal,progress,async(pass,progress)=>{
    const tracks=pass.capture?undefined:stems
    const ctx = new OfflineAudioContext(pass.channels??2*(tracks?.length??1), frames, rate)
    const bank = new SampleBank(ctx)
    if(project.channels.some(ch=>ch.granular||ch.voice==='beepmap'||ch.fm?.native||ch.fm?.routing))await prepareGranular(ctx)
    if(project.channels.some(ch=>ch.voice==='mini'))await prepareMini(ctx)
    if(score.motion.size)await prepareMotion(ctx)
    if(project.controllers?.length||playback.inserts.some(i=>i.effects.some(f=>f?.enabled)))await prepareShaping(ctx)
    if(project.controllers?.length||project.inserts.some(row=>row.eq?.some(b=>b.gain))||project.automation.some(a=>a.target.startsWith('eq:')||a.target==='separation'))await prepareStrip(ctx)
    await bank.prepare(project.channels, true, project.bpm)
    signal?.throwIfAborted()
    // The monitor has a soft ceiling. Offline, preserve floating-point
    // headroom for normalization and only clip on conversion to integer PCM.
    const mixer = new Mixer(ctx, nativeDestination(ctx,pass),controls)
    const streams=new NativeStreams(ctx,mixer)
    let rendering: Promise<AudioBuffer> | undefined
    try {
      mixer.update(project, mode)
      if(tracks)mixer.splitOutputs(tracks)
      await streams.prepare(project,score,score.span.start,false,signal)
      mixer.output.gain.setValueAtTime(1, Math.max(0, duration - .005))
      mixer.output.gain.linearRampToValueAtTime(0, duration)
      // Queue a few seconds at a time so finished voices can be collected. One
      // continuous graph preserves delay, filter and automation state.
      const block = typeof ctx.suspend === 'function' && typeof ctx.resume==='function' ? 1024 * 128 : frames
      const voices = new Set<PlayingVoice>()
      for (let from = 0; from < frames; from += block) {
        signal?.throwIfAborted()
        progress?.(from/frames)
        const to = Math.min(from + block, frames)
        const origin=score.clock.time(score.span.start)
        const start = from?score.clock.step(origin+from/rate):score.span.start
        const end = to === frames ? score.span.end : Math.min(score.clock.step(origin+to/rate), score.span.end)
        for (const voice of voices) if (voice.end <= from / rate) voices.delete(voice)
        if (start < end) schedule(bank, mixer, score, start, end, from / rate, !from, voices, false, 4096)
        await streams.render(score,from/rate,to/rate,signal)
        const suspended = to < frames ? ctx.suspend(to / rate) : undefined
        if (!rendering) {
          await waitForProcessors(ctx)
          signal?.throwIfAborted()
          rendering = ctx.startRendering()
        } else await ctx.resume()
        if (suspended) await Promise.race([suspended, rendering])
      }
      const pcm = await rendering!
      signal?.throwIfAborted()
      progress?.(1)
      return pcm
    } finally {
      streams.close()
      mixer.destroy()
      if(rendering&&ctx.state==='suspended') {
        // There is no cancel() on an offline context. Release a suspended
        // render with its graph disconnected so the engine can collect it.
        void rendering.catch(()=>{})
        void ctx.resume().catch(()=>{})
      }
    }
  })
}
