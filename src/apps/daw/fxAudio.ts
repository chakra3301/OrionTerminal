import type { TempoMap } from './tempo'
import { sourceSlot,switchWriter } from './fxSwitch'
import { automatable, controls, denormalize, delaySeconds, eqWidth, settings } from './fx'
import { beatGate, multiband } from './fxAdvanced'
import { surfaceProcessor } from './surfaceAudio'
import { controllerReady, controllerProcessor, type ControllerNode } from './controllerAudio'
import type { ControllerBinding } from './controllerBus'
import { shapingProcessor } from './fxShaping'
import { eqReady,meterEq,parametric } from './fxEqAudio'
import { usesSpace } from './fxSpace'
import { spaceReady,spaceProcessor } from './fxSpaceAudio'
import { studioType } from './fxStudio'
import { studioProcessor } from './fxStudioAudio'
import { limiterChannel, panomatic } from './fxChannel'
import { limiterProcessor,limiterReady } from './fxLimiterAudio'
import { impulseSide } from './fxImpulse'
import { convolution } from './fxConvolver'
import { balance } from './audioPlan'
import { faderGain } from './levels'
import { dbGain, filterBands, gainDb, shapeFunction, stereoCoefficients } from './fxMath'
export { impulseSide } from './fxImpulse'
import { activeNativeEffect, nativeProcessor } from './unitEffects'
import type { UnitAutomation } from './unitAutomation'
import { clamp, type Effect, type EffectType } from './model'

type Context = BaseAudioContext
export type SetParam = (param:AudioParam,value:number,key?:string,map?:(value:number)=>number)=>void
export type Processor = {
  keys?:()=>AudioParam[]|undefined
  watch?:(fx:Effect)=>void
  update:(fx:Effect, p:ReturnType<typeof settings>, set:SetParam, bpm:number)=>void
  dispose?:()=>void
  reduction?:()=>number
  timeline?:(step:number,at:number,clock?:TempoMap,to?:number)=>void
  sidechain?:AudioNode
  carrier?:AudioNode
  returns?:Map<number,{mix:GainNode;trim:GainNode}>
  nativeControls?:UnitAutomation
  controller?:ControllerNode
}

function gain(ctx:Context,value=1) {
  const node=ctx.createGain()
  node.gain.value=value
  return node
}

function tone(ctx:Context,input:AudioNode) {
  const hp=ctx.createBiquadFilter()
  const lp=ctx.createBiquadFilter()
  hp.type='highpass'
  lp.type='lowpass'
  hp.Q.value=lp.Q.value=gainDb(Math.SQRT1_2)
  input.connect(hp).connect(lp)
  return {
    output:lp,
    update(p:ReturnType<typeof settings>,set:SetParam){
      set(hp.frequency,p('lowCut'),'lowCut')
      const limit=(v:number)=>Math.min(ctx.sampleRate*.49,v)
      set(lp.frequency,limit(p('highCut')),'highCut',limit)
    },
  }
}

function equalizer(ctx:Context,input:AudioNode,output:AudioNode):Processor {
  let stages:BiquadFilterNode[]=[]
  return {
    update(fx,_,set) {
      const bands=filterBands(fx).map((band,index)=>({band,index})).filter(b=>b.band.enabled)
      if (stages.length!==bands.length || !bands.length) {
        input.disconnect()
        for (const stage of stages) stage.disconnect()
        stages=bands.map(()=>ctx.createBiquadFilter())
        let node=input
        for (const filter of stages) node=node.connect(filter)
        node.connect(output)
      }
      stages.forEach((filter,i)=>{
        const {band,index}=bands[i]!
        filter.type=band.type
        const limit=(v:number)=>Math.min(ctx.sampleRate*.49,v)
        const eq=fx.type==='eq'
        const mapQ=band.type==='lowpass'||band.type==='highpass'?gainDb:(q:number)=>q
        const width=eqWidth(band.type)
        set(filter.frequency,limit(band.frequency),eq?'frequency'+index:'cutoff',limit)
        set(filter.Q,mapQ(band.q),eq?'width'+index:!i?'q':undefined,eq?v=>mapQ(width.toQ(v*65536)):gainDb)
        set(filter.gain,band.gain,eq?'gain'+index:undefined)
      })
    },
  }
}

// The plugin's dry gain is inside the slot mix. Delay 2 controls input
// to the repeats, so reducing it leaves the existing feedback tail intact.
function timeLevels(ctx:Context,input:AudioNode,output:AudioNode,reverb=false){
  const direct=gain(ctx,0),wet=gain(ctx)
  input.connect(direct).connect(output)
  const scale=(v:number)=>faderGain(v/128)
  // Reeverb's tail uses half the throw with the same unity point.
  const tail=reverb?(v:number)=>faderGain(v/256)/faderGain(.5):scale
  return {wet,update(p:ReturnType<typeof settings>,set:SetParam){
    set(direct.gain,scale(p('dryLevel')),'dryLevel',scale)
    set(wet.gain,tail(p('wetLevel')),'wetLevel',tail)
  }}
}

function stereoDelay(ctx:Context,input:AudioNode,output:AudioNode):Processor {
  const levels=timeLevels(ctx,input,output)
  const split=ctx.createChannelSplitter(2)
  const merge=ctx.createChannelMerger(2)
  const delays=[ctx.createDelay(4),ctx.createDelay(4)]
  // Multiplying a shared time signal by each stereo offset keeps independent
  // free-time and spread automation lanes from cancelling the other's ramps.
  const clock=ctx.createConstantSource()
  const spread=delays.map(delay=>{
    const factor=gain(ctx)
    clock.connect(factor).connect(delay.delayTime)
    return factor.gain
  })
  clock.start()
  input.connect(levels.wet).connect(split)
  merge.connect(output)
  const right=gain(ctx)
  const fold=gain(ctx,0)
  const left=gain(ctx)
  split.connect(left,0).connect(delays[0]!)
  split.connect(right,1).connect(delays[1]!)
  split.connect(fold,1).connect(delays[0]!)
  const paths=delays.map((delay,i)=>{
    const filter=tone(ctx,delay)
    const straight=gain(ctx,0), cross=gain(ctx,0)
    filter.output.connect(straight).connect(delay)
    filter.output.connect(cross).connect(delays[1-i]!)
    filter.output.connect(merge,0,i)
    return {filter,straight,cross}
  })
  return {
    update(_,p,set,bpm) {
      levels.update(p,set)
      const seconds=delaySeconds(p('sync'),p('time'),bpm)
      set(clock.offset,seconds,'time',v=>v/1000)
      const ping=!!p('ping')
      set(left.gain,ping?.5:1)
      set(right.gain,ping?0:1)
      set(fold.gain,ping?.5:0)
      paths.forEach(({filter,straight,cross},i)=>{
        filter.update(p,set)
        const offset=(v:number)=>1+(i?1:-1)*v
        set(spread[i]!,offset(p('spread')),'spread',offset)
        set(straight.gain,ping?0:p('feedback'),ping?undefined:'feedback')
        set(cross.gain,ping?p('feedback'):0,ping?'feedback':undefined)
      })
    },
    dispose() {
      clock.stop()
      clock.disconnect()
      for(const delay of delays)delay.disconnect()
      for(const path of paths)path.filter.output.disconnect()
    },
  }
}

function room(ctx:Context,input:AudioNode,output:AudioNode):Processor {
  const levels=timeLevels(ctx,input,output,true)
  levels.wet.connect(output)
  const delay=ctx.createDelay(.25)
  const filtered=tone(ctx,delay)
  input.connect(delay)
  let convolver:ConvolverNode | undefined
  let key=''
  let pending:number|undefined
  return {
    update(_fx,p,set) {
      levels.update(p,set)
      set(delay.delayTime,p('pre')/1000,'pre',v=>v/1000)
      filtered.update(p,set)
      const decay=p('decay'),size=p('size'),diffusion=p('diffusion')
      const signature=[decay,size,diffusion].join('/')
      if(key===signature)return
      key=signature
      const apply=()=>{
        const buffer=ctx.createBuffer(2,Math.max(1,Math.round(ctx.sampleRate*decay)),ctx.sampleRate)
        for(let i=0;i<2;i++){
          const samples=impulseSide(ctx.sampleRate,decay,size,diffusion,i)
          const target=buffer.getChannelData(i)
          target.set(samples.subarray(0,target.length))
        }
        const next=ctx.createConvolver()
        next.normalize=false
        next.buffer=buffer
        filtered.output.disconnect()
        convolver?.disconnect()
        filtered.output.connect(next).connect(levels.wet)
        convolver=next
      }
      // Coalesce repeated pointer updates. The initial graph, including
      // OfflineAudioContext, must be fully configured before playback starts.
      window.clearTimeout(pending)
      if(convolver) pending=window.setTimeout(apply,95)
      else apply()
    },
    dispose(){window.clearTimeout(pending);convolver?.disconnect()},
  }
}

function waveshaper(ctx:Context,input:AudioNode,output:AudioNode,saturate:boolean):Processor {
  const node=ctx.createWaveShaper()
  const tone=ctx.createBiquadFilter()
  tone.type='lowpass'
  tone.Q.value=gainDb(Math.SQRT1_2)
  input.connect(gain(ctx,.125)).connect(node)
  if(saturate) {
    node.oversample='2x'
    node.connect(tone).connect(output)
  } else node.connect(output)
  let key=''
  return {
    update(fx,p,set) {
      if(saturate)set(tone.frequency,Math.min(ctx.sampleRate*.49,p('highCut')),'highCut',v=>Math.min(ctx.sampleRate*.49,v))
      const shape=saturate?[p('gain'),p('curve'),p('bias')]:
        [p(fx.type==='limiter'?'ceiling':'threshold'),p('softness'),fx.params?.native]
      const signature=shape.join('/')
      if(key===signature)return
      key=signature
      const fn=shapeFunction(fx)
      const curve=new Float32Array(8193)
      for(let j=0;j<curve.length;j++) curve[j]=fn(j/512-8)
      node.curve=curve
    },
  }
}

function compressor(ctx:Context,input:AudioNode,output:AudioNode,limiter:boolean):Processor {
  const pre=gain(ctx)
  const dynamics=ctx.createDynamicsCompressor()
  input.connect(pre).connect(dynamics)
  const clip=limiter?waveshaper(ctx,dynamics,output,false):undefined
  if(!clip) dynamics.connect(output)
  return {
    update(fx,p,set,bpm){
      set(pre.gain,limiter?dbGain(p('gain')):1,limiter?'gain':undefined,dbGain)
      set(dynamics.threshold,p(limiter?'ceiling':'threshold'),limiter?undefined:'threshold')
      set(dynamics.ratio,limiter?20:p('ratio'),limiter?undefined:'ratio')
      set(dynamics.attack,p('attack')/1000,'attack',v=>v/1000)
      set(dynamics.release,p('release')/1000,'release',v=>v/1000)
      set(dynamics.knee,p('knee'),'knee')
      clip?.update(fx,p,set,bpm)
    },
    reduction:()=>-dynamics.reduction,
  }
}

function chorus(ctx:Context,input:AudioNode,output:AudioNode):Processor {
  const lfo=ctx.createOscillator()
  const split=ctx.createChannelSplitter(2)
  const merge=ctx.createChannelMerger(2)
  input.connect(split)
  merge.connect(output)
  const modulation=gain(ctx,0)
  lfo.connect(modulation)
  const sides=[0,1].map(i=>{
    const delay=ctx.createDelay(.05)
    const depth=gain(ctx,0),feedback=gain(ctx,0)
    split.connect(delay,i)
    delay.connect(merge,0,i)
    delay.connect(feedback).connect(delay)
    modulation.connect(depth).connect(delay.delayTime)
    return {delay,depth,feedback}
  })
  lfo.start()
  return {
    update(_,p,set){
      set(lfo.frequency,p('rate'),'rate')
      const amount=(v:number)=>Math.min(p('time')-.2,v)/1000
      set(modulation.gain,amount(p('depth')),'depth',amount)
      sides.forEach(({delay,depth,feedback},i)=>{
        set(delay.delayTime,p('time')/1000,'time',v=>v/1000)
        set(depth.gain,i===0?1:1-2*p('spread'),i===0?undefined:'spread',v=>1-2*v)
        set(feedback.gain,p('feedback'),'feedback')
      })
    },
    dispose(){
      lfo.stop()
      for(const {delay} of sides)delay.disconnect()
    },
  }
}

function phaser(ctx:Context,input:AudioNode,output:AudioNode):Processor {
  const lfo=ctx.createOscillator()
  const sweep=gain(ctx,0)
  const direct=gain(ctx,.5)
  const shifted=gain(ctx,.5)
  input.connect(direct).connect(output)
  shifted.connect(output)
  lfo.connect(sweep)
  lfo.start()
  const stages:BiquadFilterNode[]=[]
  let node=input
  for (let i=0;i<8;i++) {
    const filter=ctx.createBiquadFilter()
    filter.type='allpass'
    sweep.connect(filter.detune)
    node=node.connect(filter)
    stages.push(filter)
  }
  let last:BiquadFilterNode|undefined
  return {
    update(_,p,set) {
      set(lfo.frequency,p('rate'),'rate')
      const amount=(v:number)=>1200*Math.min(v,Math.log2(ctx.sampleRate*.45/p('center')))
      set(sweep.gain,amount(p('depth')),'depth',amount)
      for(const filter of stages) {
        set(filter.frequency,p('center'),'center')
        set(filter.Q,p('q'),'q')
      }
      const end=stages[2*p('stages')+1]!
      if(last!==end){
        last?.disconnect(shifted)
        end.connect(shifted)
        last=end
      }
    },
    dispose(){lfo.stop()},
  }
}

function stereo(ctx:Context,input:AudioNode,output:AudioNode):Processor {
  const split=ctx.createChannelSplitter(2), merge=ctx.createChannelMerger(2)
  const pan=ctx.createStereoPanner()
  input.connect(split)
  merge.connect(pan).connect(output)
  const sources=[0,1].map(i=>{
    const delay=ctx.createDelay(.51)
    delay.channelCount=1
    delay.channelCountMode='explicit'
    split.connect(delay,i)
    return delay
  })
  const sides=[0,1].map(i=>{
    const delay=ctx.createDelay(.51)
    delay.channelCount=1
    delay.channelCountMode='explicit'
    const same=gain(ctx,1),other=gain(ctx,0)
    const balance=gain(ctx)
    sources[i]!.connect(same).connect(balance)
    sources[1-i]!.connect(other).connect(balance)
    balance.connect(delay).connect(merge,0,i)
    return {delay,same,other,balance}
  })
  return {
    update(_,p,set){
      const native=!!p('native'),pre=native&&!!p('pre')
      set(pan.pan,native?0:p('pan'),native?undefined:'pan')
      sides.forEach(({delay,same,other,balance},i)=>{
        const invert=(p('polarity')&(i+1))?-1:1
        const direct=(v:number)=>stereoCoefficients(v,native,!!p('swap'))[0]*invert
        const cross=(v:number)=>stereoCoefficients(v,native,!!p('swap'))[1]*invert
        const side=(v:number)=>Math.min(1,1+(i?1:-1)*v)
        const offset=(v:number)=>{
          const seconds=Math.max(0,(i?1:-1)*v)/1000
          return native?Math.round(seconds*ctx.sampleRate)/ctx.sampleRate:seconds
        }
        set(balance.gain,native?side(p('pan')):1,native?'pan':undefined,side)
        set(same.gain,direct(p('width')),'width',direct)
        set(other.gain,cross(p('width')),'width',cross)
        set(sources[i]!.delayTime,pre?offset(p('delay')):0,pre?'delay':undefined,offset)
        set(delay.delayTime,pre?0:offset(p('delay')),pre?undefined:'delay',offset)
      })
    },
  }
}

function balanceProcessor(ctx:Context,input:AudioNode,output:AudioNode):Processor {
  const split=ctx.createChannelSplitter(2)
  const merge=ctx.createChannelMerger(2)
  input.connect(split)
  const level=gain(ctx)
  merge.connect(level).connect(output)
  const gains=([[0,0],[1,1],[1,0],[0,1]] as const).map(([from,to])=>{
    const path=gain(ctx)
    split.connect(path,from).connect(merge,0,to)
    return path.gain
  })
  return {update(_,p,set){
    const matrix=balance(p('pan'))
    set(level.gain,faderGain(p('volume')),'volume',faderGain)
    gains.forEach((g,i)=>set(g,matrix[i]!,'pan',v=>balance(v)[i]!))
  }}
}

function effect(ctx:Context,type:EffectType,input:AudioNode,output:AudioNode,dry:AudioNode):Processor {
  if(studioType(type))return studioProcessor(ctx,type,input,output,dry)
  switch(type) {
    case 'visualizer':case 'notebook':case 'notebook2':case 'htmlnote':case 'edison':input.connect(output);return {update(){}}
    case 'surface':return surfaceProcessor(ctx,input,output,controllerReady)
    case 'xyctrl':case 'xyzctrl':case 'peak':case 'formula':return controllerProcessor(ctx,type,input,output)
    case 'native':return nativeProcessor(ctx,input,output,dry)
    case 'fastdist':case 'waveshaper':case 'soundgoodizer':return shapingProcessor(ctx,type,input,output,dry)
    case 'multiband':return multiband(ctx,input,output,dry)
    case 'convolver':return convolution(ctx,input,output,dry)
    case 'gate':return beatGate(ctx,input,output)
    case 'balance': return balanceProcessor(ctx,input,output)
    case 'panomatic': return panomatic(ctx,input,output)
    case 'eq': return eqReady.has(ctx)?parametric(ctx,input,output):equalizer(ctx,input,output)
    case 'lowpass': case 'highpass': return equalizer(ctx,input,output)
    case 'compressor': case 'limiter': return compressor(ctx,input,output,type==='limiter')
    case 'drive': case 'clipper': return waveshaper(ctx,input,output,type==='drive')
    case 'reverb': return room(ctx,input,output)
    case 'delay': return stereoDelay(ctx,input,output)
    case 'phaser': return phaser(ctx,input,output)
    case 'chorus': return chorus(ctx,input,output)
    case 'stereo': return stereo(ctx,input,output)
  }
}

function slot(ctx:Context,type:EffectType,native:boolean,space:boolean) {
  const input=gain(ctx), processorIn=gain(ctx), output=gain(ctx)
  const direct=gain(ctx),dry=gain(ctx),wet=gain(ctx),trim=gain(ctx)
  const engaged=gain(ctx),bypass=gain(ctx,0)
  input.channelCountMode='explicit'
  input.connect(processorIn)
  if(!native&&(type==='compressor'||type==='limiter')){
    const align=ctx.createDelay(.01)
    align.delayTime.value=(space?64:Math.floor(.006*ctx.sampleRate))/ctx.sampleRate
    input.connect(align).connect(direct)
  }else if(!studioType(type)&&!['multiband','native','fastdist','waveshaper','soundgoodizer','convolver'].includes(type)&&!native)input.connect(direct)
  // The latency-matched direct feed is independent of the slot mix. Keep
  // processing warm while automated bypass is on, including tail and MIDI.
  direct.connect(dry).connect(engaged).connect(output)
  wet.connect(trim).connect(engaged)
  ;(type==='multiband'?input:direct).connect(bypass).connect(output)
  const unit=space&&(type==='delay'||type==='reverb'||type==='chorus'||type==='compressor'||type==='clipper')?spaceProcessor(ctx,processorIn,wet,type):
    native?(limiterReady.has(ctx)?limiterProcessor:limiterChannel)(ctx,processorIn,wet,direct):effect(ctx,type,processorIn,wet,direct)
  const processor=type==='eq'?meterEq(ctx,input,output,unit):unit
  const gates=new WeakMap<GainNode,GainNode>()
  const on=(v:number)=>Number(v>=.5),off=(v:number)=>1-on(v)
  let detector=0,carrier=0,internalKey=false
  let source:number|undefined
  let previous=''
  let impulse:string|undefined
  let snapshot:string|undefined
  let automated=false
  type Binding={param:AudioParam;map:(v:number)=>number}
  const targets=new Map<string,Binding[]>()
  return {
    input,output,type,native,space,
    sidechain(second=false,available=Infinity){
      if(second)return processor.carrier&&carrier?{input:processor.carrier,index:carrier,source:undefined}:undefined
      // An unassigned Limiter detector falls back to its own audio. A
      // present but silent, muted or zero-send source remains a real key.
      if(native&&processor.sidechain){
        const fallback=detector>available
        if(fallback&&!internalKey)processorIn.connect(processor.sidechain)
        if(!fallback&&internalKey)processorIn.disconnect(processor.sidechain)
        internalKey=fallback
        if(fallback)return
      }
      if(processor.sidechain&&(detector||source))return {input:processor.sidechain,index:detector,source}
    },
    tap(bus:number){
      const point=processor.returns?.get(bus)?.trim
      return point&&gates.get(point)
    },
    nativeControls:processor.nativeControls,
    keys:processor.keys,
    reduction:processor.reduction,
    timeline:processor.timeline,
    get controller(){return processor.controller},
    bindings(key:string):ControllerBinding[] {
      const rows=targets.get(key)
      if(!rows?.length||!automatable(type,key))return []
      const spec=controls(type,.5)[key]
      automated=true
      return rows.map(({param,map})=>({param,map:v=>map(spec?denormalize(spec,v):v)}))
    },
    param(key:string){
      const rows=targets.get(key)
      if(!rows?.length||!automatable(type,key))return
      if(key==='enabled')return switchWriter((value,at)=>{
        automated=true
        for(const {param,map} of rows)param.setValueAtTime(map(value),at)
      },ctx.sampleRate)
      const spec=controls(type,.5)[key]
      const min=type==='surface'&&spec?-1:spec?.min??0,max=spec?.max??1
      return (value:number,at:number,initial:boolean)=>{
        if(!Number.isFinite(value)||!Number.isFinite(at))return
        automated=true
        for(const {param,map} of rows) {
          const target=map(clamp(value,min,max))
          if(initial)param.setValueAtTime(target,at)
          else param.linearRampToValueAtTime(target,at)
        }
      }
    },
    update(fx:Effect,bpm:number) {
      fx=sourceSlot(fx)
      processor.watch?.(fx)
      const key=JSON.stringify([{...fx,visual:undefined,book:undefined,edison:undefined,impulse:undefined,native:fx.native&&{...fx.native,state:undefined}},space||type==='delay'||type==='gate'||type==='native'||type==='peak'||type==='formula'||studioType(type)?bpm:0])
      if (key===previous&&impulse===fx.impulse?.pcm&&snapshot===fx.native?.state&&!automated) return
      snapshot=fx.native?.state
      impulse=fx.impulse?.pcm
      automated=false
      targets.clear()
      const p=settings(fx)
      if(native)detector=p('sidechain')
      if(type==='luxeverb')detector=p('useKey')?Math.round(p('sidechain')):0
      if(type==='transporter')detector=Math.round(p('sidechain'))
      if(type==='frequencys')detector=p('mode')===2?Math.round(p('sidechain')):0
      if(processor.carrier){
        detector=Math.max(0,Math.round(p('modBus')))
        carrier=Math.max(0,Math.round(p('carrierBus')))
      }
      source=type==='native'?fx.native?.sidechain?.insert:undefined
      const set:SetParam=(param,value,name,map=v=>v)=>{
        if(name) {
          const bindings=targets.get(name)??[]
          bindings.push({param,map})
          targets.set(name,bindings)
        }
        if (!previous) param.value=value
        else {
          param.cancelScheduledValues(ctx.currentTime)
          if(type==='surface'&&name?.startsWith('s')||type==='eq'&&name&&/^(filter|order)/.test(name)
            ||type==='compressor'&&name==='cStyle'||type==='fastdist'&&name==='mode')param.setValueAtTime(value,ctx.currentTime)
          else param.setTargetAtTime(value,ctx.currentTime,.009)
        }
      }
      set(dry.gain,1-fx.mix,'mix',v=>1-v)
      set(wet.gain,fx.mix,'mix')
      const enabled=Number(fx.enabled)
      set(engaged.gain,enabled,'enabled',on)
      set(bypass.gain,1-enabled,'enabled',off)
      const outputGain=(v:number)=>v<=-60?0:dbGain(v)
      if(space&&type==='compressor')set(trim.gain,1)
      else if(type==='eq'&&fx.params?.legacyVolume!==undefined)
        set(trim.gain,faderGain(fx.params.legacyVolume/128),'legacyVolume',v=>faderGain(v/128))
      else set(trim.gain,outputGain(fx.params?.trim??0),'trim',outputGain)
      processor.update(fx,p,set,bpm)
      if(processor.returns)for(const tap of processor.returns.values()){
        if(type==='stereoshaper')set(tap.mix.gain,1)
        else set(tap.mix.gain,fx.mix,'mix')
        set(tap.trim.gain,outputGain(fx.params?.trim??0),'trim',outputGain)
        let gate=gates.get(tap.trim)
        if(!gate){
          gate=gain(ctx)
          tap.trim.connect(gate)
          gates.set(tap.trim,gate)
        }
        set(gate.gain,enabled,'enabled',on)
      }
      previous=key
    },
    destroy(){
      processor.dispose?.()
      input.disconnect()
      processorIn.disconnect()
      output.disconnect()
    },
  }
}

export class EffectRack {
  private readonly slots=new Map<number,ReturnType<typeof slot>>()
  private routing?:string

  constructor(private ctx:Context,private input:AudioNode,private target:AudioNode) {}

  update(rows:(Effect|null)[],bpm:number) {
    const active=rows.map(fx=>fx?.enabled&&(fx.type!=='native'||activeNativeEffect(fx))?fx:null)
    const native=(fx:Effect|null|undefined)=>fx?.type==='limiter'&&fx.params?.native===1
    const space=(fx:Effect|null|undefined)=>!!fx&&usesSpace(fx)&&spaceReady.has(this.ctx)
    const routing=active.map(fx=>native(fx)?'limitChannel':space(fx)?'space-'+fx!.type:fx?.type??'').join('|')
    if(this.routing!==routing) {
      this.input.disconnect()
      for(const [index,node] of this.slots) {
        node.output.disconnect()
        if(active[index]?.type===node.type&&native(active[index])===node.native&&space(active[index])===node.space)continue
        node.destroy()
        this.slots.delete(index)
      }
      let tail=this.input
      active.forEach((fx,i)=>{
        if(!fx)return
        const node=this.slots.get(i)??slot(this.ctx,fx.type,native(fx),space(fx))
        this.slots.set(i,node)
        tail.connect(node.input)
        tail=node.output
      })
      tail.connect(this.target)
      this.routing=routing
    }
    for(const [index,node] of this.slots){
      node.nativeControls?.clear()
      node.update(active[index]!,bpm)
    }
  }

  inputTap(index:number){return this.slots.get(index)?.input}
  keys(index:number){return this.slots.get(index)?.keys?.()}
  controller(index:number){return this.slots.get(index)?.controller}
  bindings(index:number,key:string){return this.slots.get(index)?.bindings(key)??[]}
  param(index:number,key:string) {return this.slots.get(index)?.param(key)}
  sidechain(index:number,second=false,available?:number){return this.slots.get(index)?.sidechain(second,available)}
  nativeOutput(index:number,bus:number){return this.slots.get(index)?.tap(bus)}
  nativeControls(index:number){return this.slots.get(index)?.nativeControls}
  timeline(step:number,at:number,clock?:TempoMap,to?:number){for(const node of this.slots.values())node.timeline?.(step,at,clock,to)}
  reduction(index:number) {return this.slots.get(index)?.reduction?.()??0}
  destroy() {
    this.input.disconnect()
    for(const node of this.slots.values())node.destroy()
    this.slots.clear()
  }
}
