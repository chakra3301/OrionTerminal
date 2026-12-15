import { defaultFmFx } from './fmFx'
import { valueAt, type Curve } from './curve'
import { EffectKeys, type EffectKeyTarget } from './midiOutFx'
import { controllerTap, strikePlan, StrikeControllers } from './strikeController'
import { ControllerBus, controllerId, type ControllerBinding } from './controllerBus'
import { usesAutomation } from './patternEvents'
import { isKeysParameter } from './keysSettings'
import { KeysStrip } from './keysStrip'
import { isPercussion, isPercussionParameter } from './percussion'
import { PercussionStrip } from './percussionAudio'
import { isGmsParameter } from './gms'
import { NoteGenerators, type ControlScore } from './noteControlAudio'
import { isGranularParameter } from './granular'
import { GranularStrip } from './granularAudio'
import { isTransistorParameter } from './transistor'
import { TransistorStrip } from './transistorAudio'
import { FmStrip } from './fmStrip'
import { isFmParameter } from './fmControl'
import { GmsStrip } from './gmsAudio'
import { isClassic, isClassicParameter } from './classicSynth'
import { poiMaxDelay } from './classicDelay'
import { ClassicStrip } from './classicAudio'
import { WaveControls, isWaveParameter } from './directWaveControls'
import { isOgunParameter } from './ogun'
import { OgunStrip } from './ogunAudio'
import { isFlexParameter } from './flex'
import { FlexStrip } from './flexAudio'
import { OscStrip } from './oscStrip'
import { isOscTarget, hasModPanel } from './oscControls'
import { HarmonicStrip } from './harmonicStrip'
import { isHarmonicKey } from './harmonicParams'
import { SpectralStrip } from './spectralStrip'
import { isImageTarget } from './spectralControls'
import { isMiniParameter } from './mini'
import { MiniStrip } from './miniWorklet'
import { scheduled, writeCurve, type SetValue, type ScheduledLane } from './audioAutomation'
import { decodeTarget, projectedPoints } from './automation'
import { controls, denormalize } from './fx'
import { effectReturns } from './mixerReturns'
import { routingPlan, sidechainSources } from './audioRouting'
import { channelBalance, faderGain, panPair } from './levels'
import { gain, smooth } from './audioNodes'
import { InsertBus } from './insertBus'
import { layerSolo } from './routingLayers'
import { mixerDelays, observeNativeDelays } from './unitEffects'
import { channelGates } from './mixerPlayback'
import { slotProject } from './fxSwitch'
import { spaceReady } from './fxSpaceAudio'
import { maxActiveEffects, maxDelayBytes, roomBudget, roomCost, chamberBytes, fmRoomPeak, effectDelayBytes } from './fxCapacity'
import { isNativeParameter, nativeReturns } from './unitNative'
import type { TempoMap } from './tempo'
import { clamp, stepsPerBeat, type ChannelParameter, type ChannelTarget, type ControllerOutput, type Channel, type Mode, type Project } from './model'

type Context = BaseAudioContext

function shape(ctx: Context, fn: (x: number) => number) {
  const node = ctx.createWaveShaper()
  const curve = new Float32Array(4097)
  for (let i = 0; i < curve.length; i++) curve[i] = fn(i / 2048 - 1)
  node.curve = curve
  return node
}

// Round off overloaded peaks on the live monitoring path.
export function protectedOutput(ctx: Context) {
  const input = gain(ctx, .25)
  input.connect(shape(ctx, x => {
    const level = 4 * Math.abs(x)
    if (level <= .8) return 4 * x
    return Math.sign(x) * (.8 + .2 * Math.tanh((level - .8) * 5))
  })).connect(ctx.destination)
  return input
}

function layerPan(ch:Channel,sum:number) {
  const v=clamp(sum,-1,1)
  return ch.directWave ? 2/Math.PI*Math.asin(v) : v
}

export class ChannelBus {
  readonly input: BiquadFilterNode
  private readonly pan: AudioParam[]
  private readonly layerPans=new Map<number,{input:BiquadFilterNode;pan:AudioParam[]}>()
  private readonly fader: GainNode
  private readonly trim: GainNode
  oscillator?:OscStrip
  spectral?:SpectralStrip
  harmonic?:HarmonicStrip
  mini?:MiniStrip
  flex?:FlexStrip
  piano?:KeysStrip
  ogun?:OgunStrip
  classic?:ClassicStrip
  directWave?:WaveControls
  granular?:GranularStrip
  transistor?:TransistorStrip
  fm?:FmStrip
  gms?:GmsStrip
  percussion?:PercussionStrip
  get voiceInput(){return this.harmonic?.input??this.piano?.input??this.classic?.input??this.percussion?.input??this.granular?.input??this.transistor?.input??this.gms?.input??this.ogun?.input??this.flex?.input??this.mini?.input??this.input}
  // A Layer's pan is added to the child's knob before panning. Sending
  // it through both panners loses one side of hard-panned stereo splits.
  // Keep effects and the actual fader, multiplier and mute path shared.
  layerInput(ch:Channel,offset:number) {
    if(!offset||this.voiceInput!==this.input)return
    const found=this.layerPans.get(offset)
    if(found)return found.input
    const input=this.ctx.createBiquadFilter()
    input.type='lowpass'
    input.Q.value=-3
    input.frequency.value=ch.cutoff>=20000?this.ctx.sampleRate/2:clamp(ch.cutoff,20,this.ctx.sampleRate*.49)
    const pan=channelBalance(this.ctx,input,layerPan(ch,ch.pan+offset))
    pan.output.connect(this.trim)
    if(this.layerPans.size<16)this.layerPans.set(offset,{input,pan:pan.params})
    return input
  }
  private wheel?:ConstantSourceNode
  private ignoreMasterPitch=false
  private cents=0
  private readonly axes=new Map<'modX'|'modY',ConstantSourceNode>()
  private xy={modX:0,modY:0}
  private target?: AudioNode

  constructor(private ctx: Context, private readonly master?:ConstantSourceNode) {
    this.input = ctx.createBiquadFilter()
    this.input.type = 'lowpass'
    this.input.Q.value = -3
    const panner = channelBalance(ctx,this.input)
    this.pan = panner.params
    this.fader = ctx.createGain()
    this.trim=ctx.createGain()
    panner.output.connect(this.trim).connect(this.fader)
  }

  update(ch: Channel, target: AudioNode, muted: boolean, bpm=120) {
    if(!!ch.ignoreMasterPitch!==this.ignoreMasterPitch) {
      this.ignoreMasterPitch=!!ch.ignoreMasterPitch
      if(this.wheel&&this.master) {
        if(this.ignoreMasterPitch)this.master.disconnect(this.wheel.offset)
        else this.master.connect(this.wheel.offset)
      }
    }
    if(ch.voice==='flkeys'){
      if(this.piano)this.piano.update(ch)
      else this.piano=new KeysStrip(this.ctx,ch,this.input)
    } else if(this.piano){this.piano.destroy();this.piano=undefined}
    if(isPercussion(ch.voice)){
      if(this.percussion)this.percussion.update(ch,bpm)
      else this.percussion=new PercussionStrip(this.ctx,ch,this.input,bpm)
    } else if(this.percussion){this.percussion.destroy();this.percussion=undefined}
    if(ch.granular){
      if(this.granular)this.granular.update(ch,bpm)
      else this.granular=new GranularStrip(this.ctx,ch,this.input,bpm)
    } else if(this.granular){this.granular.destroy();this.granular=undefined}
    if(ch.voice==='transistor'){
      if(this.transistor)this.transistor.update(ch,bpm)
      else this.transistor=new TransistorStrip(this.ctx,ch,this.input,bpm)
    } else if(this.transistor){this.transistor.destroy();this.transistor=undefined}
    if(ch.voice==='fm'){
      if(this.fm)this.fm.update(ch.fm,bpm)
      else this.fm=new FmStrip(this.ctx,ch.fm,this.input,bpm)
    } else if(this.fm){this.fm.destroy();this.fm=undefined}
    if(ch.voice==='gms'){
      if(this.gms)this.gms.update(ch,bpm)
      else this.gms=new GmsStrip(this.ctx,ch,this.input,bpm)
    } else if(this.gms){this.gms.destroy();this.gms=undefined}
    if(ch.directWave)(this.directWave??=new WaveControls()).reset()
    else this.directWave=undefined
    if(isClassic(ch.voice)){
      if(this.classic?.kind===ch.voice)this.classic.update(ch,bpm)
      else {
        this.classic?.destroy()
        this.classic=new ClassicStrip(this.ctx,ch,this.input,bpm)
      }
    } else if(this.classic){this.classic.destroy();this.classic=undefined}
    if(ch.voice==='ogun'){
      if(this.ogun)this.ogun.update(ch,bpm)
      else this.ogun=new OgunStrip(this.ctx,ch,this.input,bpm)
    } else if(this.ogun){this.ogun.destroy();this.ogun=undefined}
    if(ch.voice==='flex'){
      if(this.flex)this.flex.update(ch,bpm)
      else this.flex=new FlexStrip(this.ctx,ch,this.input,bpm)
    } else if(this.flex){this.flex.destroy();this.flex=undefined}
    if(hasModPanel(ch)){
      if(this.oscillator)this.oscillator.update(ch,bpm)
      else this.oscillator=new OscStrip(this.ctx,ch,bpm)
    }else if(this.oscillator){this.oscillator.destroy();this.oscillator=undefined}
    if(ch.voice==='additive'&&ch.additive?.origin){
      if(this.harmonic)this.harmonic.update(ch,bpm)
      else this.harmonic=new HarmonicStrip(this.ctx,ch,this.input,bpm)
    }else if(this.harmonic){this.harmonic.destroy();this.harmonic=undefined}
    if(ch.voice==='additive'&&ch.additive?.parts.some(p=>p.image)){
      if(this.spectral)this.spectral.update(ch)
      else this.spectral=new SpectralStrip(this.ctx,ch)
    } else if(this.spectral){this.spectral.destroy();this.spectral=undefined}
    if(ch.voice==='mini') {
      if(this.mini)this.mini.update(ch,bpm)
      else this.mini=new MiniStrip(this.ctx,ch,this.input,bpm)
    } else if(this.mini){this.mini.destroy();this.mini=undefined}
    const now = this.ctx.currentTime
    const cutoff=ch.cutoff>=20000?this.ctx.sampleRate/2:clamp(ch.cutoff,20,this.ctx.sampleRate*.49)
    smooth(this.input.frequency, cutoff, !this.target, now)
    const levels=panPair(ch.pan)
    this.pan.forEach((param,i)=>smooth(param,levels[i]!,!this.target,now))
    for(const [offset,pair] of this.layerPans) {
      smooth(pair.input.frequency,cutoff,false,now)
      const balance=panPair(layerPan(ch,ch.pan+offset))
      pair.pan.forEach((param,i)=>smooth(param,balance[i]!,false,now))
    }
    smooth(this.fader.gain, muted ? 0 : faderGain(ch.volume), !this.target, now)
    smooth(this.trim.gain,faderGain(ch.multiplier??1),!this.target,now)
    this.cents=(ch.bend??0)*100
    this.xy={modX:2*(ch.modX??.5)-1,modY:2*(ch.modY??.5)-1}
    for(const [axis,source] of this.axes)smooth(source.offset,this.xy[axis],!this.target,now)
    if(this.wheel)smooth(this.wheel.offset,this.cents,!this.target,now)
    if (this.target !== target) {
      this.fader.disconnect()
      this.target = target
      this.fader.connect(target)
    }
  }

  private pitchSource() {
    if(!this.wheel) {
      this.wheel=this.ctx.createConstantSource()
      this.wheel.offset.value=this.cents
      if(!this.ignoreMasterPitch)this.master?.connect(this.wheel.offset)
      this.wheel.start()
    }
    return this.wheel
  }

  // Connect after voice construction. Every held note then responds to
  // the same wheel, including voices sounding before the gesture began.
  follow(nodes:AudioScheduledSourceNode[]|undefined) {
    if(!nodes?.length)return
    const wheel=this.pitchSource()
    for(const source of nodes) {
      const param='detune' in source?source.detune:'offset' in source?source.offset:undefined
      if(!param)continue
      const detune=param as AudioParam
      wheel.connect(detune)
      source.addEventListener('ended',()=>{
        if(this.wheel===wheel)wheel.disconnect(detune)
      },{once:true})
    }
  }

  private axis(key:'modX'|'modY') {
    let source=this.axes.get(key)
    if(!source) {
      source=this.ctx.createConstantSource()
      source.offset.value=this.xy[key]
      source.start()
      this.axes.set(key,source)
    }
    return source
  }

  mapAxis(key:'modX'|'modY',to:AudioNode) {
    const source=this.axis(key)
    source.connect(to)
    return ()=>{if(source===this.axes.get(key))source.disconnect(to)}
  }

  instrument(key:ChannelTarget):{params?:ControllerBinding[];strike?:SetValue}|undefined {
    if(isOscTarget(key))return {params:this.oscillator?.bindings(key)}
    if(isHarmonicKey(key))return {params:this.harmonic?.bindings(key)}
    if(isImageTarget(key))return {params:this.spectral?.bindings(key)}
    if(isMiniParameter(key))return {params:this.mini?.bindings(key)}
    if(isGranularParameter(key))return {params:this.granular?.bindings(key)}
    if(isPercussionParameter(key))return {strike:this.percussion?.control(key)}
    if(isKeysParameter(key))return this.piano?.bindings(key)
    if(isTransistorParameter(key))return this.transistor?.bindings(key)
    if(isFmParameter(key))return this.fm?.bindings(key)
    if(isGmsParameter(key))return this.gms?.bindings(key)
    if(isWaveParameter(key))return {strike:this.directWave?.control(key)}
    if(isClassicParameter(key))return this.classic?.bindings(key)
    if(isOgunParameter(key))return this.ogun?.bindings(key)
    if(isFlexParameter(key))return this.flex?.bindings(key)
  }

  bindings(key:ChannelParameter):ControllerBinding[] {
    switch(key){
      case 'volume':return [{param:this.fader.gain,map:v=>faderGain(1.25*v)}]
      case 'multiplier':return [{param:this.trim.gain,map:v=>faderGain(v*2)}]
      case 'bend':return [{param:this.pitchSource().offset,map:v=>(v-.5)*9600}]
      case 'modX':case 'modY':return [{param:this.axis(key).offset,map:v=>v*2-1}]
      case 'cutoff':return [{param:this.input.frequency,map:v=>v>=1?this.ctx.sampleRate/2:Math.min(this.ctx.sampleRate*.49,20*1000**v)}]
      case 'pan':return this.pan.map((param,i)=>({param,map:v=>panPair(2*v-1)[i]!}))
      default:return []
    }
  }

  control(key:ChannelParameter):SetValue {
    if(key==='modX'||key==='modY') {
      const axis=this.axis(key)
      return (v,t,jump)=>scheduled(axis.offset,2*v-1,t,jump)
    }
    if(key==='volume')return (v,t,jump)=>scheduled(this.fader.gain,faderGain(1.25*v),t,jump)
    if(key==='multiplier')return (v,t,jump)=>scheduled(this.trim.gain,faderGain(v*2),t,jump)
    if(key==='bend') {
      const wheel=this.pitchSource()
      return (v,t,jump)=>scheduled(wheel.offset,(v-.5)*9600,t,jump)
    }
    if(key==='cutoff')return (v,t,jump)=>scheduled(this.input.frequency,
      v>=1?this.ctx.sampleRate/2:Math.min(this.ctx.sampleRate*.49,20*1000**v),t,jump)
    return (v,t,jump)=>{
      const pair=panPair(2*v-1)
      this.pan.forEach((param,i)=>scheduled(param,pair[i]!,t,jump))
    }
  }

  destroy() {
    this.layerPans.clear()
    this.oscillator?.destroy()
    this.harmonic?.destroy()
    this.spectral?.destroy()
    this.mini?.destroy()
    this.piano?.destroy()
    this.ogun?.destroy()
    this.classic?.destroy()
    this.granular?.destroy()
    this.transistor?.destroy()
    this.fm?.destroy()
    this.gms?.destroy()
    this.percussion?.destroy()
    this.flex?.destroy()
    for(const axis of this.axes.values()){axis.stop();axis.disconnect()}
    this.axes.clear()
    if(this.wheel&&!this.ignoreMasterPitch)this.master?.disconnect(this.wheel.offset)
    this.wheel?.stop()
    this.wheel?.disconnect()
    this.wheel=undefined
    this.fader.disconnect()
  }
}

export type RenderTap=number|{insert:number;slot:number}|{signals:import('./model').InternalLink[]}

export class Mixer {
  readonly keys:EffectKeys
  readonly generators=new NoteGenerators()
  private readonly controllers=new ControllerBus()
  gates:ReturnType<typeof channelGates>=new Map()
  attacks?:StrikeControllers
  private readonly lanes:ScheduledLane[]=[]
  readonly output: GainNode
  private readonly inserts = new Map<number, InsertBus>()
  private readonly channels = new Map<string, ChannelBus>()
  private readonly returns = new Map<string,Map<number,ChannelBus>>()
  private readonly paths = new Map<string, {source: AudioNode; send: GainNode; target:AudioNode}>()
  private readonly delays = new Map<string, {node:DelayNode; target:AudioNode; frames:number}>()
  private master?:ConstantSourceNode
  private masterLane?:Curve
  masterPitchAt(step?:number){
    return step!==undefined&&this.masterLane?(valueAt(this.masterLane,step)-.5)*24:this.latest?.project.masterPitch??0
  }
  nativeDelay=0
  private outputFrames?:Float64Array
  private latest?:{project:Project;mode:Mode}
  private readonly stopObserving:()=>void
  private readonly detectors = new Map<AudioNode, AudioNode>()
  private readonly nativeTaps=new Map<AudioNode,AudioNode>()

  constructor(private ctx: Context, target: AudioNode,private controlScore?:ControlScore) {
    this.keys=new EffectKeys(ctx)
    this.stopObserving=observeNativeDelays(ctx,()=>{
      if(this.latest)this.update(this.latest.project,this.latest.mode)
    })
    this.output = gain(ctx, 1)
    this.output.connect(target)
  }

  update(p: Project, mode: Mode) {
    this.controllers.clear()
    this.latest={project:p,mode}
    const cents=100*(p.masterPitch??0)
    if(!this.master){
      this.master=this.ctx.createConstantSource()
      this.master.offset.value=cents
      this.master.start()
    } else smooth(this.master.offset,cents,false,this.ctx.currentTime)
    const source = (ch: Channel) => p.inserts[ch.insert] ? ch.insert : 0
    const sourcesToMix=p.channels.map(source)
    for(const ch of p.channels)for(const dest of nativeReturns(ch)) {
      if(!p.inserts[dest.insert])throw new Error('Choose an available output track for '+ch.name+'.')
      sourcesToMix.push(dest.insert)
    }
    if(sourcesToMix.length>p.channels.length+128)throw new Error('Use up to 128 auxiliary instrument outputs at once.')
    const {project:playback,skipped}=strikePlan(slotProject(p,mode,(insert,slot)=>!!this.inserts.get(insert)?.effects.controller(slot)))
    for(const t of p.controllers??[]) {
      const d=decodeTarget(t.target)
      if(d?.kind==='effect'&&skipped.has(controllerTap(t.insert,d.slot)))continue
      if(!skipped.has(controllerTap(t.source,t.slot)))sourcesToMix.push(t.source)
      sourcesToMix.push(t.insert)
    }
    const routing=routingPlan(playback.inserts,sourcesToMix)
    const {used, inputs, audible, edges}=routing
    const timing=mixerDelays(playback,routing,this.ctx.sampleRate,!('startRendering' in this.ctx),this.ctx)
    this.nativeDelay=timing.outputs[0]!/this.ctx.sampleRate
    this.outputFrames=timing.outputs
    const needed=new Set<string>()
    const soloIds=layerSolo(p)
    let rooms = 0, delayBytes = 0, slots = 0
    const space=spaceReady.has(this.ctx)
    const fmRooms=new Map<string,number>()
    const aligned=(key:string,target:AudioNode,frames:number)=>{
      if(!frames)return target
      if(needed.has(key))return this.delays.get(key)!.node
      delayBytes+=frames*8
      if(frames>this.ctx.sampleRate*30||delayBytes>maxDelayBytes)
        throw new Error('Reduce the latency offsets or number of parallel native effects in this mix.')
      needed.add(key)
      const previous=this.delays.get(key)
      if(previous?.target===target&&previous.frames===frames)return previous.node
      previous?.node.disconnect()
      const seconds=frames/this.ctx.sampleRate
      const node=this.ctx.createDelay(seconds+.005)
      node.delayTime.value=seconds
      node.connect(target)
      this.delays.set(key,{node,target,frames})
      return node
    }
    for(const ch of p.channels)if(ch.voice==='mini'&&((ch.mini?.[28]??0)>=.5||
      p.automation.some(a=>a.target==='ch:'+ch.id+':mini28')))delayBytes+=8*this.ctx.sampleRate*60/p.bpm
    for(const ch of p.channels)if(ch.voice==='poizone')delayBytes+=8*poiMaxDelay*this.ctx.sampleRate
    for(const ch of p.channels)if(ch.voice==='flex')delayBytes+=20*this.ctx.sampleRate
    for(const ch of p.channels)if(ch.voice==='fm'&&(ch.fm?.routing?.aux?.some(Boolean)||ch.fm?.routing?.filters.some(f=>f.aux))){
      const fx=ch.fm.fx??defaultFmFx(),rate=this.ctx.sampleRate
      if(fx.chorus.order&&fx.chorus.wet)delayBytes+=2*rate
      if(fx.reverb.on&&fx.reverb.level){
        delayBytes+=chamberBytes(rate)
        // Up to 30 s operator release, four decay periods, pre-delay
        // and the idle detector's four seconds of contiguous silence.
        fmRooms.set(ch.id,36+.4*fx.reverb.decay)
      }
      for(const d of fx.delay)if(d.on&&d.level)
        delayBytes+=8*Math.min(480000,Math.ceil(rate*d.time*60/(192*(d.sync?p.bpm:120))))+rate*2
    }
    const routes = new Map<string, {from: number; to: number; amount: number}>()
    for (const i of used) {
      for (const fx of playback.inserts[i]!.bypass?[]:playback.inserts[i]!.effects) {
        if (!fx?.enabled) continue
        slots++
        rooms+=roomCost(fx,space)
        delayBytes+=effectDelayBytes(fx,this.ctx.sampleRate,space)
      }
      for (const edge of edges[i]!) {
        routes.set(i + '>' + edge.insert, {from: i, to: edge.insert, amount: edge.amount})
      }
    }
    if (rooms>roomBudget||rooms+fmRooms.size>roomBudget&&rooms+fmRoomPeak(p,mode,fmRooms)>roomBudget)
      throw new Error('Share reverbs through sends. The mix supports 64 algorithmic rooms or 32 convolvers. Each convolver uses two room slots.')
    if (delayBytes>maxDelayBytes) throw new Error('Too many stereo delays at this sample rate. Bypass unused delays or share one through sends.')
    if (slots>maxActiveEffects) throw new Error('Use up to 512 active effect slots in one mix.')
    if (routes.size > 8192) throw new Error('Too many active mixer connections. Reduce the number of sends.')
    // Disconnect removed routes first. Reversing a bus direction must never
    // transiently connect both directions in the live audio graph.
    for (const [key,path] of this.paths) {
      if (routes.has(key)) continue
      path.source.disconnect(path.send)
      path.send.disconnect()
      this.paths.delete(key)
    }
    for (const i of used) {
      let bus = this.inserts.get(i)
      if (!bus) {
        bus = new InsertBus(this.ctx, i === 0 ? this.output : undefined)
        this.inserts.set(i,bus)
      }
      const info = playback.inserts[i]!
      const muted = info.muted || !audible.has(i)
      bus.update(info, p.bpm, muted)
    }
    // A detector gets the post-fader signal before send gain. This makes a
    // zero-level send a control source without adding it to the destination.
    const sources=sidechainSources(p.inserts)
    const keyTargets:EffectKeyTarget[]=[]
    const next=new Map<AudioNode,AudioNode>()
    const connections=new Map<AudioNode,AudioNode>()
    for(const index of used) {
      const rack=this.inserts.get(index)!.effects
      const row=playback.inserts[index]!
      const full=row.bypass?0:row.effects.reduce((n,fx)=>n+timing.duration(fx),0)
      let ahead=0
      for(let slot=0;slot<p.inserts[index]!.effects.length;slot++) {
        const previous=ahead
        const effect=row.effects[slot]
        if(!row.bypass)ahead+=timing.duration(effect??null)
        if((effect?.type==='pitcher'||effect?.type==='grossbeat')&&!row.bypass){
          const port=effect.params?.midiPort??-1
          const keys=port>=0?rack.keys(slot):undefined
          if(keys)keyTargets.push({keys,port,lag:(timing.inputs[index]!+previous)/this.ctx.sampleRate})
        }
        if(effect?.type==='peak'){
          const resolution=rack.controller(slot)?.node.parameters.get('ppq')
          if(resolution)resolution.value=p.ppq??960
        }
        // Returns follow existing routes only. The mixer has already
        // checked these edges for cycles, solo and latency.
        if(!row.muted&&audible.has(index)&&effect) {
          for(const {bus,insert} of effectReturns(row,effect,index)) {
            const tap=rack.nativeOutput(slot,bus)
            if(!tap||!audible.has(insert))continue
            const target=this.inserts.get(insert)!.input
            const key='aux'+index+'/'+slot+'/'+bus
            connections.set(tap,aligned(key,target,timing.route(index,insert)+full-ahead))
          }
        }
        for(let bus=0;bus<2;bus++){
          const detector=rack.sidechain(slot,bus===1,sources[index]!.length)
          if(!detector)continue
          const from=detector.source===undefined?sources[index]?.[detector.index-1]:
            sources[index]?.includes(detector.source)?detector.source:undefined
          if(from!==undefined&&used.has(from))
            next.set(aligned('detector'+index+'/'+slot+'/'+bus,detector.input,timing.route(from,index)+previous),this.inserts.get(from)!.gate)
        }
      }
    }
    this.keys.update(keyTargets,p.channels,soloIds)
    for(const [tap,dest] of this.nativeTaps)if(connections.get(tap)!==dest) {
      tap.disconnect(dest)
      this.nativeTaps.delete(tap)
    }
    for(const [tap,dest] of connections)if(!this.nativeTaps.has(tap)) {
      tap.connect(dest)
      this.nativeTaps.set(tap,dest)
    }
    for(const [input,source] of this.detectors)if(next.get(input)!==source){
      source.disconnect(input)
      this.detectors.delete(input)
    }
    for(const [input,source] of next)if(!this.detectors.has(input)){
      source.connect(input)
      this.detectors.set(input,source)
    }
    for (const [key, route] of routes) {
      const path = this.paths.get(key)
      const target=aligned(key,this.inserts.get(route.to)!.input,timing.route(route.from,route.to))
      if (path) {
        smooth(path.send.gain, faderGain(route.amount), false, this.ctx.currentTime)
        if(path.target!==target){path.send.disconnect();path.send.connect(target);path.target=target}
      } else {
        const source = this.inserts.get(route.from)!.gate
        const send = gain(this.ctx, faderGain(route.amount))
        source.connect(send).connect(target)
        this.paths.set(key, {source, send, target})
      }
      if(!routing.blocked.has(key))this.inserts.get(route.from)!.sends.set(route.to,this.paths.get(key)!.send.gain)
    }
    for (const [index,bus] of this.inserts) {
      if (used.has(index)) continue
      bus.destroy()
      this.inserts.delete(index)
    }
    const ids = new Set(p.channels.map(c => c.id))
    for (const [id, channel] of this.channels) {
      if (ids.has(id)) continue
      channel.destroy()
      this.channels.delete(id)
    }
    this.gates=channelGates(p,mode)
    const mutedChannels=new Set<string>()
    for(const [id,outputs] of this.returns)if(!ids.has(id)) {
      for(const bus of outputs.values())bus.destroy()
      this.returns.delete(id)
    }
    for (const ch of p.channels) {
      const bus = this.channels.get(ch.id) ?? new ChannelBus(this.ctx,this.master)
      const index = source(ch)
      const suppressed=(ch.muted&&!this.gates.has(ch.id)) || (soloIds.size>0&&!soloIds.has(ch.id))
      const muted = suppressed || !inputs.has(index)
      bus.update(ch, aligned('direct'+index,this.inserts.get(index)!.input,timing.inputs[index]!), muted,p.bpm)
      if(muted)mutedChannels.add(ch.id)
      this.channels.set(ch.id, bus)
      const destinations=nativeReturns(ch)
      const outputs=this.returns.get(ch.id)??new Map<number,ChannelBus>()
      for(const [id,strip] of outputs)if(!destinations.some(d=>d.bus===id)) {
        strip.destroy()
        outputs.delete(id)
      }
      for(const {bus:id,insert:to} of destinations) {
        const strip=outputs.get(id)??new ChannelBus(this.ctx,this.master)
        strip.update(ch,aligned('direct'+to,this.inserts.get(to)!.input,timing.inputs[to]!),suppressed||!inputs.has(to),p.bpm)
        outputs.set(id,strip)
      }
      if(outputs.size)this.returns.set(ch.id,outputs)
      else this.returns.delete(ch.id)
    }
    for(const [key,delay] of this.delays)if(!needed.has(key)){
      delay.node.disconnect()
      this.delays.delete(key)
    }
    this.lanes.length=0
    this.masterLane=undefined
    this.generators.update(this.ctx,p,soloIds,this.controlScore)
    this.attacks=undefined
    // An acid FX group is created lazily. Activate all requested groups
    // before connecting parameters, as each rebuild replaces its nodes.
    for(const t of [...p.controllers??[],...usesAutomation(p,mode)?p.automation:[]]) {
      if(!t.target.includes(':acid'))continue
      const d=decodeTarget(t.target)
      if(d?.kind==='channel'&&isTransistorParameter(d.key))this.channels.get(d.id)?.transistor?.control(d.key)
    }
    for(const link of p.controllers??[]){
      const source=link.channel?this.generators.get(link.channel):this.inserts.get(link.source)?.effects.controller(link.slot)
      const dest=decodeTarget(link.target)
      const bus=this.inserts.get(link.insert)
      const sampled=!link.channel&&skipped.has(controllerTap(link.source,link.slot))
      if(!dest||dest.kind==='slot'||(!source&&!sampled)||!bus||dest.kind==='global')continue
      if(dest.kind==='channel'){
        const key=dest.key as ChannelParameter
        if(!mutedChannels.has(dest.id)){
          const strip=this.channels.get(dest.id)
          const gate=dest.key==='enabled'?this.gates.get(dest.id):undefined
          const synth=gate?{strike:(v:number)=>{gate.controller=v},params:[]}:strip?.instrument(dest.key)
          this.controllers.connect(p,link,source,synth?.params??strip?.bindings(key)??[])
          if(synth?.strike&&(sampled||source?.usable())) {
            this.attacks??=new StrikeControllers(p,usesAutomation(p,mode),'startRendering' in this.ctx?undefined:
              t=>this.controller(t.source,t.slot,t.output,t.channel))
            this.attacks.register(dest.id,link,synth.strike)
            this.controllers.active.add(controllerId(link))
          }
        }
        const channel=p.channels.find(c=>c.id===dest.id)
        if(channel&&(!channel.muted||this.gates.has(channel.id))&&(!soloIds.size||soloIds.has(channel.id))&&['pan','volume','multiplier','cutoff'].includes(key))
          for(const {bus,insert} of nativeReturns(channel))if(inputs.has(insert))
            this.controllers.connect(p,link,source,this.returns.get(dest.id)?.get(bus)?.bindings(key)??[])
      } else this.controllers.connect(p,link,source,dest.kind==='mixer'?bus.bindings(dest.key):
        bus.effects.bindings(dest.slot,dest.key))
    }
    if(!usesAutomation(p,mode))return
    const tick=p.ppq&&stepsPerBeat(p)/p.ppq
    const budget=Math.min(50000,Math.floor(120000/Math.max(1,p.automation.filter(l=>l.dialSteps).length)))
    let count=0
    for(const lane of p.automation) {
      if(this.controllers.active.has(controllerId(lane)))continue
      const dest=decodeTarget(lane.target)
      const bus=this.inserts.get(lane.insert)
      if(!dest||dest.kind==='slot'||lane.target.startsWith('unrouted:')||!bus)continue
      const points=projectedPoints(p,lane)
      if(!points.length)continue
      count+=points.length
      if(count>1000000)throw new Error('Thin the automation in this arrangement before playing.')
      let set:SetValue|undefined
      if(dest.kind==='global') {
        const master=this.master
        if(dest.key==='masterPitch'){
          this.masterLane=points
          set=(v,t,jump)=>scheduled(master.offset,(v-.5)*2400,t,jump)
        }
      } else if(dest.kind==='channel') {
        if(dest.key==='enabled'||isNativeParameter(dest.key))continue
        const strip=this.channels.get(dest.id)
        const returns=this.returns.get(dest.id)
        if(returns&&['volume','pan','multiplier','cutoff'].includes(dest.key)) {
          const channel=p.channels.find(c=>c.id===dest.id)
          if(channel&&(!channel.muted||this.gates.has(channel.id))&&(!soloIds.size||soloIds.has(channel.id)))
            for(const {bus,insert} of nativeReturns(channel))if(inputs.has(insert))
              this.lanes.push({points,set:returns.get(bus)!.control(dest.key as ChannelParameter)})
        }
        if(strip&&!mutedChannels.has(dest.id))set=isOscTarget(dest.key)?strip.oscillator?.control(dest.key):
          isHarmonicKey(dest.key)?strip.harmonic?.control(dest.key):
          isImageTarget(dest.key)?strip.spectral?.control(dest.key):
          isMiniParameter(dest.key)?strip.mini?.control(dest.key):
          isKeysParameter(dest.key)?strip.piano?.control(dest.key):
          isPercussionParameter(dest.key)?strip.percussion?.control(dest.key):
          isGranularParameter(dest.key)?strip.granular?.control(dest.key):
          isTransistorParameter(dest.key)?strip.transistor?.control(dest.key):
          isFmParameter(dest.key)?strip.fm?.control(dest.key):
          isGmsParameter(dest.key)?strip.gms?.control(dest.key):
          isWaveParameter(dest.key)?strip.directWave?.control(dest.key):
          isClassicParameter(dest.key)?strip.classic?.control(dest.key):
          isOgunParameter(dest.key)?strip.ogun?.control(dest.key):
          isFlexParameter(dest.key)?strip.flex?.control(dest.key):strip.control(dest.key)
      } else if(dest.kind==='mixer')set=bus.control(dest.key)
      else {
        if(p.inserts[lane.insert]?.effects[dest.slot]?.type!==dest.effect)continue
        if(dest.effect==='native'&&isNativeParameter(dest.key)){
          bus.effects.nativeControls(dest.slot)?.lane(Number(dest.key.slice(6)),points)
          continue
        }
        const write=bus.effects.param(dest.slot,dest.key)
        if(write) {
          const spec=dest.key==='mix'?undefined:controls(dest.effect,.5)[dest.key]
          set=(v,t,jump)=>write(spec&&!(dest.effect==='surface'&&v<0)?denormalize(spec,v):v,t,jump)
        }
      }
      if(set)this.lanes.push({points,set,grid:tick&&lane.dialSteps?
        {step:tick,units:lane.dialSteps,rate:this.ctx.sampleRate,budget}:undefined})
    }
  }

  automate(from: number, to: number, at: number, seconds: number, clock?:TempoMap) {
    for(const bus of this.inserts.values())bus.effects.timeline(from,at,clock,to)
    let density=0
    for(const lane of this.lanes) {
      density+=writeCurve(lane,from,to,at,seconds,clock)
      if(density>250000)throw new Error('Too many automation events in one playback window.')
    }
  }

  strip(channel:string) {return this.channels.get(channel)}
  input(channel: string) { return this.channels.get(channel)?.voiceInput }
  nativeInput(channel:string,bus:number){return this.returns.get(channel)?.get(bus)?.input}
  follow(channel:string,nodes?:AudioScheduledSourceNode[]) {this.channels.get(channel)?.follow(nodes)}
  // Tap the running graph after each insert fader. Muting other voices
  // here would also remove sidechain sources and feeds to return tracks.
  splitOutputs(indices:readonly RenderTap[]) {
    if(!('startRendering' in this.ctx)||!this.outputFrames||!indices.length||indices.length>8)
      throw new Error('Choose one to eight mixer tracks per offline pass.')
    const frames=this.outputFrames
    const n=indices.length*2
    const merger=this.ctx.createChannelMerger(n)
    this.inserts.get(0)!.gate.disconnect(this.output)
    this.output.channelCount=n
    this.output.channelCountMode='explicit'
    this.output.channelInterpretation='discrete'
    merger.connect(this.output)
    indices.forEach((tap,i)=>{
      // A multiplexed visualizer can listen to a dry slot, full inserts
      // and mono controller outputs in the same pass as the final audio.
      if(typeof tap!=='number'&&'signals' in tap){
        tap.signals.forEach((link,j)=>{
          const source=link.channel?this.generators.get(link.channel):this.inserts.get(link.source)?.effects.controller(link.slot)
          const node=source&&'bank' in source&&source.bank?source.bank(link.output):source?.node
          if(source&&node&&source.usable())node.connect(merger,source.index(link.output),2*i+j)
          else{
            const unset=this.ctx.createConstantSource()
            unset.offset.value=-1
            unset.connect(merger,0,2*i+j)
            unset.start()
          }
        })
        return
      }
      const index=typeof tap==='number'?tap:tap.insert
      const bus=this.inserts.get(index)
      if(!bus)return
      const input=typeof tap==='number'?bus.gate:bus.effects.inputTap(tap.slot)??bus.gate
      const split=this.ctx.createChannelSplitter(2)
      const seconds=(frames[0]!-frames[index]!)/this.ctx.sampleRate
      if(seconds>30)throw new Error('Reduce the latency offset for the split mixer tracks.')
      if(seconds>0){
        const delay=this.ctx.createDelay(seconds+.005)
        delay.delayTime.value=seconds
        input.connect(delay).connect(split)
      } else input.connect(split)
      split.connect(merger,0,2*i)
      split.connect(merger,1,2*i+1)
    })
  }
  tap(insert:number,slot?:number){
    const bus=this.inserts.get(insert)
    return slot===undefined?bus?.gate:bus?.effects.inputTap(slot)
  }
  insertInput(index:number){return this.inserts.get(index)?.input}
  stereo(index:number) { return this.inserts.get(index)?.stereo() }
  level(index: number) { return this.inserts.get(index)?.level() ?? 0 }
  spectrum(index:number,bins:Uint8Array<ArrayBuffer>) { this.inserts.get(index)?.analyser().getByteFrequencyData(bins) }
  controller(index:number,slot:number,out:ControllerOutput,channel?:string){
    const node=channel?this.generators.get(channel):this.inserts.get(index)?.effects.controller(slot)
    const v=node?.usable()?node.read(out):this.attacks?.current(index,slot,out,channel)
    return v!==undefined&&v>=0?v:undefined
  }
  reduction(index:number,slot:number) { return this.inserts.get(index)?.effects.reduction(slot) ?? 0 }

  destroy() {
    this.stopObserving()
    this.keys.dispose()
    this.controllers.clear()
    this.attacks=undefined
    this.generators.destroy()
    this.latest=undefined
    for(const [input,source] of this.detectors)source.disconnect(input)
    this.detectors.clear()
    for(const [tap,dest] of this.nativeTaps)tap.disconnect(dest)
    this.nativeTaps.clear()
    for(const {node} of this.delays.values())node.disconnect()
    this.delays.clear()
    for (const {send} of this.paths.values()) send.disconnect()
    this.paths.clear()
    for (const bus of this.inserts.values()) bus.destroy()
    for (const bus of this.channels.values()) bus.destroy()
    for(const outputs of this.returns.values())for(const bus of outputs.values())bus.destroy()
    this.returns.clear()
    this.master?.stop()
    this.master?.disconnect()
    this.master=undefined
    this.output.disconnect()
  }
}
