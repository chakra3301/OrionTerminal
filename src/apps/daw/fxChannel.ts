import type { settings } from './fx'
import { dbGain, gainDb } from './fxMath'
import { faderGain } from './levels'
import { clamp } from './model'
import { makeKnee } from './fxLimiter'
import type { Processor, SetParam } from './fxAudio'

type Params=ReturnType<typeof settings>
type Context=BaseAudioContext

function gain(ctx:Context,level=1){
  const node=ctx.createGain()
  node.gain.value=level
  return node
}
function shape(ctx:Context,...points:number[]){
  const node=ctx.createWaveShaper()
  node.curve=Float32Array.from(points)
  return node
}

export function panLevels(p:Params,phase:number){
  const sine=Math.sin(2*Math.PI*phase)
  const mod=p('depth')*(p('shape')===2?Math.sign(sine):p('shape')===1?2*Math.asin(sine)/Math.PI:sine)
  const pan=clamp(p('pan')+(p('target')===1?mod:0),-1,1)
  const level=faderGain(p('volume'))*(p('target')===2?1+mod/2:1)
  return [level*(1-Math.max(0,pan)),level*(1+Math.min(0,pan))]
}

export function panomatic(ctx:Context,input:AudioNode,output:AudioNode):Processor {
  const lfo=ctx.createOscillator(),offset=ctx.createConstantSource()
  const depth=gain(ctx),pan=gain(ctx),panAmount=gain(ctx),amplitude=gain(ctx),volume=gain(ctx)
  const split=ctx.createChannelSplitter(2),merge=ctx.createChannelMerger(2)
  const smooth=ctx.createBiquadFilter()
  const wave=ctx.createWaveShaper()
  smooth.Q.value=gainDb(.5)
  smooth.frequency.value=160
  lfo.connect(wave).connect(smooth).connect(depth)
  depth.connect(panAmount).connect(pan)
  offset.connect(pan)
  depth.connect(amplitude).connect(volume.gain)
  input.connect(split)
  for(const side of [0,1]){
    const channel=gain(ctx)
    // Linear one-sided balance. The signal on the louder side is unchanged.
    pan.connect(side?shape(ctx,-1,0,0):shape(ctx,0,0,-1)).connect(channel.gain)
    split.connect(channel,side).connect(merge,0,side)
  }
  const trim=gain(ctx)
  merge.connect(volume).connect(trim).connect(output)
  offset.start()
  lfo.start()
  let lastShape=-1
  return {
    update(_,p,set){
      if(lastShape!==p('shape')){
        lastShape=p('shape')
        wave.curve=Float32Array.from({length:2049},(_,i)=>{
          const x=i/1024-1
          return lastShape===2?Math.sign(x):lastShape===1?2*Math.asin(x)/Math.PI:x
        })
      }
      set(lfo.frequency,p('rate'),'rate')
      set(offset.offset,p('pan'),'pan')
      set(depth.gain,p('depth'),'depth')
      set(amplitude.gain,p('target')===2?.5:0)
      set(trim.gain,faderGain(p('volume')),'volume',faderGain)
      set(panAmount.gain,p('target')===1?1:0)
    },
    dispose(){lfo.stop();offset.stop();lfo.disconnect();offset.disconnect()},
  }
}

// Signed knee changes the slope progressively above the threshold. A ratio
// below unity acts as an upward expander. Bound the boost on quiet inputs.
const transfer=makeKnee()
export function channelDb(db:number,ratio:number,knee:number) {
  transfer.set(ratio,knee)
  return transfer.transfer(db)
}
export function channelLimit(p:Params) {
  const ceiling=p('limitCeiling')<=-80?0:dbGain(p('limitCeiling'))
  const sat=p('saturation')
  return (x:number)=>{
    const a=Math.min(ceiling,Math.abs(x))
    if(sat>=1||a<=sat)return Math.sign(x)*a
    return Math.sign(x)*(sat-(1-sat)*Math.expm1((sat-a)/(1-sat)))
  }
}
export function channelTransfer(p:Params,x:number){
  const db=gainDb(Math.abs(x)),threshold=p('compThreshold')
  const comp=p('sidechain')?db:threshold+channelDb(db-threshold,p('compRatio'),p('compKnee'))
  const out=comp+p('limitGain')
  const gate=out<p('gateThreshold')?p('gateGain'):1
  const ceiling=(p('safety')?1:.975)*dbGain(p('limitCeiling'))
  return channelLimit(p)(Math.sign(x)*Math.min(ceiling,dbGain(out)*gate))
}

// Extract max(|L|, |R|) using (a+b+|a−b|)/2. A mono or polarity-inverted
// transient still protects both channels without shifting the stereo field.
function detector(ctx:Context,input:AudioNode){
  const abs=()=>shape(ctx,1,0,1)
  const scaled=gain(ctx,1/16)
  scaled.channelCountMode='explicit'
  scaled.channelCount=2
  const split=ctx.createChannelSplitter(2),diff=abs(),peak=gain(ctx,.5)
  input.connect(scaled).connect(abs()).connect(split)
  split.connect(peak,0)
  split.connect(peak,1)
  split.connect(diff,0)
  split.connect(gain(ctx,-1),1).connect(diff)
  diff.connect(peak)
  return peak
}

// A causal peak envelope with bounded 128-frame feedback and adjustable
// smoothing. Each lane stores the larger of the input and decayed history.
function envelope(ctx:Context,input:AudioNode){
  const peak=gain(ctx),history=gain(ctx)
  const rise=shape(ctx,0,0,1)
  const delay=ctx.createDelay(.05)
  delay.delayTime.value=128/ctx.sampleRate
  input.connect(rise).connect(peak).connect(delay).connect(history)
  history.connect(gain(ctx,-1)).connect(rise)
  history.connect(peak)
  const smooth=ctx.createBiquadFilter()
  smooth.Q.value=gainDb(.5)
  peak.connect(smooth)
  return {
    output:smooth,
    set(set:SetParam,p:Params,attack:string|undefined,release:string,attackScale=1,releaseScale=1,rms=0,hold=0) {
      const cutoff=(ms:number)=>Math.min(.4*ctx.sampleRate,340/Math.max(.02,attackScale*ms+rms))
      const decay=(ms:number)=>Math.exp(-128000/(ctx.sampleRate*Math.max(.01,releaseScale*ms+hold)))
      set(smooth.frequency,cutoff(attack?p(attack):0),attack,cutoff)
      set(history.gain,decay(p(release)),release,decay)
    },
    dispose(){delay.disconnect();history.disconnect()},
  }
}

function reduction(ctx:Context,node:AudioNode){
  const meter=ctx.createAnalyser()
  meter.fftSize=256
  const data=new Float32Array(meter.fftSize)
  node.connect(meter)
  return ()=>{
    meter.getFloatTimeDomainData(data)
    let smallest=1
    for(const v of data)smallest=Math.min(smallest,v+1)
    return clamp(-gainDb(smallest),0,60)
  }
}

export function limiterChannel(ctx:Context,input:AudioNode,output:AudioNode,dry:AudioNode):Processor {
  const sidechain=gain(ctx),internal=gain(ctx),detected=gain(ctx)
  input.connect(internal).connect(detected)
  sidechain.connect(detected)
  const comp=envelope(ctx,detector(ctx,detected))
  const compScale=gain(ctx),compMap=ctx.createWaveShaper(),compression=gain(ctx)
  comp.output.connect(compScale).connect(compMap).connect(compression.gain)

  const pre=gain(ctx),latency=ctx.createDelay(1.01),clean=ctx.createDelay(1.01)
  input.connect(clean).connect(dry)
  input.connect(compression).connect(pre)
  const peak=detector(ctx,pre)
  const limit=envelope(ctx,peak),limitScale=gain(ctx)
  const limitMap=ctx.createWaveShaper(),limiting=gain(ctx)
  limit.output.connect(limitScale).connect(limitMap).connect(limiting.gain)
  const gateScale=gain(ctx),gateThreshold=ctx.createWaveShaper()
  gateThreshold.curve=Float32Array.from({length:257},(_,i)=>clamp((i-190)/4,0,1))
  peak.connect(gateScale).connect(gateThreshold)
  const gate=envelope(ctx,gateThreshold),gateAmount=gain(ctx),gating=gain(ctx)
  gate.output.connect(gateAmount).connect(gating.gain)

  const clip=ctx.createWaveShaper()
  pre.connect(latency).connect(limiting).connect(gating).connect(gain(ctx,1/16)).connect(clip).connect(output)
  const compMeter=reduction(ctx,compMap),limitMeter=reduction(ctx,limitMap)
  let cachedComp='',cachedLimit=''
  const threshold=(db:number)=>16/(256*dbGain(db))
  const ms=(n:number)=>n/1000
  const gainAt=(db:number)=>db<=-80?0:dbGain(db)
  // Keep the origin at zero in modulation waveshapers. This avoids a start
  // transient when an idle graph starts processing its first input block.
  const hard=new Float32Array(32769)
  for(let i=65;i<=16384;i++)hard[16384+i]=64/i-1
  limitMap.curve=hard
  return {
    sidechain,
    update(_,p,set){
      set(internal.gain,p('sidechain')?0:1)
      set(compScale.gain,threshold(p('compThreshold')),'compThreshold',threshold)
      comp.set(set,p,'compAttack','compRelease',.7+p('compCurve')*.18,.6,p('compRms')*.45)
      const ratio=p('compRatio'),knee=p('compKnee'),key=[ratio,knee].join('/')
      if(key!==cachedComp){
        cachedComp=key
        const curve=new Float32Array(32769)
        for(let i=65;i<=16384;i++){
          const db=gainDb(i/64)
          curve[16384+i]=dbGain(channelDb(db,ratio,knee)-db)-1
        }
        compMap.curve=curve
      }
      const drive=gainAt
      set(pre.gain,drive(p('limitGain')),'limitGain',drive)
      set(clean.delayTime,ms(p('limitAttack')),'limitAttack',ms)
      set(latency.delayTime,ms(p('limitAttack')),'limitAttack',ms)
      const ceiling=(db:number)=>threshold(db)/(p('safety')?1:.975)
      set(limitScale.gain,ceiling(p('limitCeiling')),'limitCeiling',ceiling)
      limit.set(set,p,'limitAttack','limitRelease',.3+p('attackCurve')*.08,.18+p('releaseCurve')*.05,0,p('hold')*.75)
      const gateAt=(db:number)=>db<=-80?1e8:8/dbGain(db)
      set(gateScale.gain,gateAt(p('gateThreshold')),'gateThreshold',gateAt)
      set(gating.gain,p('gateGain'))
      set(gateAmount.gain,1-p('gateGain'))
      gate.set(set,p,undefined,'gateRelease',1,.5,1.5)

      const signature=[p('limitCeiling'),p('saturation')].join('/')
      if(signature!==cachedLimit){
        cachedLimit=signature
        const fn=channelLimit(p),lut=new Float32Array(32769)
        for(let i=0;i<lut.length;i++)lut[i]=fn(i/1024-16)
        clip.curve=lut
      }
    },
    reduction:()=>Math.max(compMeter(),limitMeter()),
    dispose(){sidechain.disconnect();gate.dispose();comp.dispose();limit.dispose()},
  }
}
