import { dynamicsBands, gateRates, gateSteps, settings, type DynamicsBand } from './fx'
import { dbGain, gainDb, compressorDb } from './fxMath'
import { clamp, type Effect } from './model'
import type { Processor, SetParam } from './fxAudio'

type Params=ReturnType<typeof settings>

export function dynamicsDb(input:number,threshold:number,ratio:number,knee:number,mode:number){
  if(mode===2)return input
  if(!mode)return compressorDb(input,threshold,ratio,knee)
  const under=threshold-input
  if(under<=-knee/2)return input
  const distance=under>=knee/2?under:(under+knee/2)**2/(2*knee)
  return input-Math.min(60,(ratio-1)*distance)
}

function gain(ctx:BaseAudioContext,level=1){
  const node=ctx.createGain()
  node.gain.value=level
  return node
}

const rectify=Float32Array.of(1,0,1)
const positive=Float32Array.of(0,0,1)
const quantum=128
function dynamics(ctx:BaseAudioContext,source:AudioNode,output:AudioNode,id:DynamicsBand) {
  const level=gain(ctx),vca=gain(ctx)
  source.connect(vca).connect(level).connect(output)
  // Full-wave rectify each channel before combining their magnitudes. This
  // links the stereo image and detects material with opposite L/R polarity.
  const rectifier=ctx.createWaveShaper()
  rectifier.curve=rectify
  const mono=gain(ctx)
  mono.channelCount=1
  mono.channelCountMode='explicit'
  source.connect(gain(ctx,.25)).connect(rectifier).connect(mono)
  // A peak follower with one render quantum of memory. In each phase,
  // max(input,history) = history + max(0,input-history).
  const delay=ctx.createDelay(.05)
  delay.delayTime.value=quantum/ctx.sampleRate
  const history=gain(ctx)
  const rise=ctx.createWaveShaper()
  rise.curve=positive
  const peak=gain(ctx)
  mono.connect(rise).connect(peak)
  peak.connect(delay).connect(history)
  history.connect(peak)
  history.connect(gain(ctx,-1)).connect(rise)
  const smooth=ctx.createBiquadFilter()
  smooth.type='lowpass'
  smooth.Q.value=gainDb(.5)
  const sensitivity=gain(ctx)
  const curve=ctx.createWaveShaper()
  const meter=ctx.createAnalyser()
  meter.fftSize=256
  const readout=new Float32Array(meter.fftSize)
  // A Chromium analyser feeding only an AudioParam can output silence.
  // Keep it on a separate tap so metering cannot affect the control path.
  peak.connect(smooth).connect(sensitivity).connect(curve).connect(vca.gain)
  curve.connect(meter)
  const attack=(ms:number)=>Math.min(ctx.sampleRate*.4,340/ms)
  const release=(ms:number)=>Math.exp(-1000*quantum/(ms*ctx.sampleRate))
  const threshold=(db:number)=>4/(256*dbGain(db))
  let previous='',baseline=1,audible=true
  return {
    update(p:Params,set:SetParam,solo:boolean){
      const listen=p(id+'Listen')
      audible=listen!==1&&(!solo||listen===2)
      const mode=p(id+'Mode')
      const ratio=p(id+'Ratio'),knee=p(id+'Knee')
      const key=[mode,ratio,knee].join('/')
      if(key!==previous) {
        previous=key
        baseline=mode===1&&ratio>1?dbGain(-60):1
        // Store the gain change relative to silence. Zero input then maps to
        // zero signal at the AudioParam, including while a source is stopped.
        const lut=new Float32Array(32769)
        for(let i=1;i<=16384;i++){
          const db=gainDb(i/64)
          lut[16384+i]=dbGain(dynamicsDb(db,0,ratio,knee,mode)-db)-baseline
        }
        curve.curve=lut
        vca.gain.value=baseline
      }
      const trim=(v:number)=>audible?dbGain(v):0
      set(level.gain,trim(p(id+'Gain')),id+'Gain',trim)
      set(history.gain,release(p(id+'Release')),id+'Release',release)
      set(smooth.frequency,attack(p(id+'Attack')),id+'Attack',attack)
      set(sensitivity.gain,threshold(p(id+'Threshold')),id+'Threshold',threshold)
    },
    reduction(){
      if(!audible)return 0
      meter.getFloatTimeDomainData(readout)
      let smallest=1
      for(const delta of readout)smallest=Math.min(smallest,baseline+delta)
      return clamp(-gainDb(smallest),0,60)
    },
    dispose(){delay.disconnect();history.disconnect();meter.disconnect()},
  }
}

export function multiband(ctx:BaseAudioContext,input:AudioNode,output:AudioNode,dry:AudioNode):Processor {
  const lowSplit:AudioParam[]=[],highSplit:AudioParam[]=[]
  function stage(source:AudioNode,type:'lowpass'|'highpass'|'allpass',group:AudioParam[]) {
    const filter=ctx.createBiquadFilter()
    filter.type=type
    filter.Q.value=type==='allpass'?Math.SQRT1_2:gainDb(Math.SQRT1_2)
    group.push(filter.frequency)
    return source.connect(filter)
  }
  // Fourth-order Linkwitz-Riley crossovers. The lower branch needs the
  // phase shift of the second split as well, including on the parallel path.
  function lr(source:AudioNode,type:'lowpass'|'highpass',group:AudioParam[]){
    return stage(stage(source,type,group),type,group)
  }
  const low=stage(lr(input,'lowpass',lowSplit),'allpass',highSplit)
  const upper=lr(input,'highpass',lowSplit)
  const mid=lr(upper,'lowpass',highSplit),high=lr(upper,'highpass',highSplit)
  const bands=[low,mid,high].map((node,i)=>{
    node.connect(dry)
    return dynamics(ctx,node,output,dynamicsBands[i]!)
  })
  return {
    update(_,p,set){
      const limit=(v:number)=>Math.min(v,ctx.sampleRate*.48)
      for(const param of lowSplit)set(param,p('lowSplit'),'lowSplit')
      for(const param of highSplit)set(param,limit(p('highSplit')),'highSplit',limit)
      const solo=dynamicsBands.some(id=>p(id+'Listen')===2)
      for(const band of bands)band.update(p,set,solo)
    },
    reduction:()=>Math.max(...bands.map(b=>b.reduction())),
    dispose(){for(const band of bands)band.dispose()},
  }
}

const wrap=(n:number,period:number)=>((n%period)+period)%period
const ease=(n:number)=>(1-Math.cos(Math.PI*clamp(n,0,1)))/2
export function gatePattern(fx:Effect,bpm:number) {
  const p=settings(fx)
  const step=gateRates[p('rate')]!
  const seconds=step*15/bpm
  const width=p('width'),swing=p('swing')
  const attack=p('attack')/1000,release=p('release')/1000
  const values=gateSteps.map(k=>p(k))
  const sample=(phase:number)=>{
    const t=wrap(phase,1)*16
    const pair=Math.floor(t/2)*2
    const odd=t>=pair+1+swing
    const i=pair+(odd?1:0)
    const at=(t-i-(odd?swing:0))*seconds
    const length=(odd?1-swing:1+swing)*seconds
    const level=values[i]!
    const previous=width===1?values[(i+15)%16]!:0
    const rise=Math.min((level>=previous?attack:release),length*width)
    const gain=previous+(level-previous)*ease(at/rise)
    if(width===1)return gain
    const fall=Math.min(release,length*(1-width))
    return gain*(1-ease((at-width*length)/fall))
  }
  return {step,period:seconds*16,sample}
}

export function beatGate(ctx:BaseAudioContext,input:AudioNode,output:AudioNode):Processor {
  const vca=gain(ctx)
  input.connect(vca).connect(output)
  const depth=gain(ctx)
  depth.connect(vca.gain)
  let buffer:AudioBuffer|undefined
  let source:AudioBufferSourceNode|undefined
  let origin=0,period=1,span=16,signature=''
  function sync(phase:number,at:number){
    if(!buffer)return
    const next=at-period*phase
    const drift=wrap((next-origin)/period+.5,1)-.5
    if(source&&Math.abs(drift*period)<1/ctx.sampleRate)return
    if(source)source.stop(at)
    origin=next
    const node=ctx.createBufferSource()
    node.buffer=buffer
    node.loop=true
    node.playbackRate.value=buffer.duration/period
    node.connect(depth)
    node.start(at,phase*buffer.duration)
    source=node
  }
  return {
    update(fx,p,set,bpm){
      set(depth.gain,p('depth'),'depth')
      const key=[bpm,...['rate','width','swing','attack','release',...gateSteps].map(p)].join('/')
      if(key===signature)return
      signature=key
      const pattern=gatePattern(fx,bpm)
      const phase=wrap((ctx.currentTime-origin)/period,1)
      period=pattern.period
      span=pattern.step*16
      buffer=ctx.createBuffer(1,16384,ctx.sampleRate)
      const data=buffer.getChannelData(0)
      for(let i=0;i<data.length;i++)data[i]=pattern.sample(i/data.length)-1
      source?.stop()
      source=undefined
      sync(phase,ctx.currentTime)
    },
    timeline(step,at){sync(wrap(step/span,1),at)},
    dispose(){source?.stop();depth.disconnect()},
  }
}
