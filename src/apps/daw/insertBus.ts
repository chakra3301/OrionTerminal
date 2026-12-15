import { scheduled, type SetValue } from './audioAutomation'
import { faderGain } from './levels'
import { EffectRack } from './fxAudio'
import type { Insert, MixerParameter, SendParameter } from './model'
import { isSend } from './audioRouting'
import { StripProcessor } from './insertProcessor'
import { gain, smooth } from './audioNodes'

type Context = BaseAudioContext

export class InsertBus {
  readonly sends=new Map<number,AudioParam>()
  readonly input: GainNode
  readonly gate: GainNode
  private readonly volume: AudioParam
  private readonly matrix: AudioParam[]
  private readonly splitter: ChannelSplitterNode
  private meter?: AnalyserNode
  private meters?: [AnalyserNode,AnalyserNode]
  private readonly strip: StripProcessor
  private readonly peaks:[number,number]=[0,0]
  private measured=-1
  private readonly meterData = new Float32Array(1024)
  readonly effects: EffectRack
  private initial = true

  constructor(private ctx: Context, target?: AudioNode) {
    this.input = gain(ctx, 1)
    this.input.channelCountMode = 'explicit'
    this.splitter = ctx.createChannelSplitter(2)
    const post=gain(ctx,1)
    this.effects = new EffectRack(ctx,this.input,post)
    const merger = ctx.createChannelMerger(2)
    this.matrix = [[0,0], [1,1], [1,0], [0,1]].map(([from, to]) => {
      const factor = gain(ctx, 0)
      this.splitter.connect(factor, from)
      factor.connect(merger, 0, to)
      return factor.gain
    })
    const fader = gain(ctx, 1)
    this.strip=new StripProcessor(ctx,post,fader,this.splitter,this.matrix)
    this.volume = fader.gain
    this.gate = gain(ctx, 1)
    merger.connect(fader).connect(this.gate)
    if (target) this.gate.connect(target)
  }

  update(insert: Insert, bpm: number, muted: boolean) {
    this.sends.clear()
    const initial = this.initial
    this.effects.update(insert.bypass?[]:insert.effects,bpm)
    this.initial = false
    const now = this.ctx.currentTime
    this.strip.update(insert)
    smooth(this.volume, faderGain(insert.volume), initial, now)
    smooth(this.gate.gain, muted ? 0 : 1, initial, now)
  }

  bindings(key:MixerParameter|SendParameter) {
    if(isSend(key)){
      const param=this.sends.get(Number(key.slice(5)))
      return param?[{param,map:(v:number)=>faderGain(1.25*v)}]:[]
    }
    if(key==='volume')return [{param:this.volume,map:(v:number)=>faderGain(1.25*v)}]
    return this.strip.bindings(key)
  }

  control(key:MixerParameter|SendParameter):SetValue {
    if(isSend(key)){
      const param=this.sends.get(Number(key.slice(5)))
      return (v,t,jump)=>{if(param)scheduled(param,faderGain(1.25*v),t,jump)}
    }
    if(key==='volume')return (v,t,jump)=>scheduled(this.volume,faderGain(1.25*v),t,jump)
    return this.strip.control(key)
  }

  analyser() {
    if (!this.meter) {
      this.meter = this.ctx.createAnalyser()
      this.meter.fftSize = this.meterData.length
      this.gate.connect(this.meter)
    }
    return this.meter
  }

  stereo() {
    if(!this.meters){
      const split=this.ctx.createChannelSplitter(2)
      this.gate.connect(split)
      this.meters=[this.ctx.createAnalyser(),this.ctx.createAnalyser()]
      this.meters.forEach((meter,i)=>{
        meter.fftSize=this.meterData.length
        split.connect(meter,i)
      })
    }
    if(this.measured!==this.ctx.currentTime) {
      this.measured=this.ctx.currentTime
      for(let i=0;i<2;i++) {
        this.meters[i]!.getFloatTimeDomainData(this.meterData)
        let peak=0
        for(let n=0;n<this.meterData.length;n++)peak=Math.max(peak,Math.abs(this.meterData[n]!))
        this.peaks[i]=peak
      }
    }
    return this.peaks
  }

  level() {
    const v=this.stereo()
    return Math.min(1,Math.max(v[0],v[1]))
  }

  destroy() {
    this.sends.clear()
    this.effects.destroy()
    this.strip.destroy()
    this.gate.disconnect()
  }
}
