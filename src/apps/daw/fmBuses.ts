import { fmMapped } from './fmMotion'
import { fmStart } from './fmControl'
import { gain } from './audioNodes'
import type { FmSettings } from './fm'
import { scheduleFm, type FmEnvelope } from './fmArt'
import { fmCoeffs, fmDamping, fmFilterName, fmStep } from './fmFilterDsp'
import { cutoffPosition, type FmMod, sytrusCutoff } from './fmMod'
import { fmBands, routeFilter, type FmBus } from './fmRouting'
import { granularLoaded } from './granularAudio'

function filter(ctx:BaseAudioContext,input:AudioNode,f:FmBus,control:FmMod,slot:number,sweep:number,fall:number,
  start:number,stop:number,elapsed:number,gate:number,side=0) {
  const mix=fmBands(f)
  const stages=f.stages>3?f.stages-2:f.stages
  if(!stages||f.filter==='off')return input
  if(!mix.some(Boolean))return input.connect(gain(ctx,0))
  const cutoff=cutoffPosition(f.cutoff),resonance=Math.sqrt(Math.max(0,(f.resonance-1)/2.5))
  const id=fmStart(slot)+2
  const moving=control.active(id)||control.active(id+1)||fmMapped(f.maps?.[2])||fmMapped(f.maps?.[3])||f.cutoffX||f.cutoffY||f.cutoffEnv||f.resonanceX||f.resonanceY||f.resonanceEnv||sweep
  if(moving&&granularLoaded(ctx)) {
    const node=new AudioWorkletNode(ctx,fmFilterName,{outputChannelCount:[2],channelCount:2,
      channelCountMode:'explicit',processorOptions:{stages,mix,stop}})
    function configure(key:string,base:number,x?:number[],y?:number[],env?:FmEnvelope) {
      const param=node.parameters.get(key)!
      const dest=key==='cutoff'?2:3
      const pos=control.position(param,control.live(id+dest-2,param)?0:base,x,y)
      const value=control.signed(param,pos,f.maps?.[dest],slot,dest,.5,side)
      if(env)scheduleFm(param,control.env(env,true),start,elapsed,gate,stop,v=>value+v-.5)
      else if(key==='cutoff'&&sweep) {
        const offset=cutoffPosition(f.cutoff*2**sweep)-cutoff
        param.setValueAtTime(value+offset*Math.exp(-5*elapsed/fall),start)
        param.setTargetAtTime(value,start,fall/5)
      } else param.value=value
    }
    configure('cutoff',cutoff,f.cutoffX,f.cutoffY,f.cutoffEnv)
    configure('resonance',resonance,f.resonanceX,f.resonanceY,f.resonanceEnv)
    return input.connect(node)
  }

  // A fixed stage is a two-pole, two-zero filter. This is the same
  // recurrence as the processor without requiring a per-note worklet.
  const {num,den}=fmCoeffs(fmStep(cutoff,ctx.sampleRate),fmDamping(resonance),mix)
  let output=input
  for(let i=0;i<stages;i++){
    if(!moving)output=output.connect(ctx.createIIRFilter(num,den))
    else {
      // Keep cutoff sweeps and macro control on browsers without AudioWorklet.
      const b=ctx.createBiquadFilter()
      const hz=(value:number)=>Math.min(ctx.sampleRate*.48,sytrusCutoff(value*256))
      b.type=f.filter
      b.frequency.value=hz(cutoff)
      const db=b.type==='lowpass'||b.type==='highpass'
      const q=(v:number)=>db?20*Math.log10(v):v
      b.Q.value=q(f.resonance)
      control.filter(b,f,id)
      if(f.cutoffEnv)scheduleFm(b.detune,control.env(f.cutoffEnv,true),start,elapsed,gate,stop,
        v=>1200*Math.log2(hz(cutoff+v-.5)/hz(cutoff)))
      else if(sweep){
        b.detune.setValueAtTime(1200*sweep*Math.exp(-5*elapsed/fall),start)
        b.detune.setTargetAtTime(0,start,fall/5)
      }
      if(f.resonanceEnv&&!control.active(id+1)&&!f.resonanceX&&!f.resonanceY)
        scheduleFm(b.Q,control.env(f.resonanceEnv,true),start,elapsed,gate,stop,
          v=>q(1+2.5*Math.min(1,Math.max(0,resonance+v-.5))**2))
      output=output.connect(b)
    }
  }
  return output
}

// Share buses unless the unison map changes each voice. A send can feed the
// adjacent bus, the direct output, or both. Do not build disconnected paths.
export function connectFmBuses(ctx:BaseAudioContext,mix:AudioNode,s:FmSettings,control:FmMod,
  start:number,stop:number,elapsed:number,gate:number,side=0,wet?:AudioNode) {
  const routing=s.routing
  if(!routing)return (source:AudioNode)=>{source.connect(mix)}
  const buses=routing.filters.map((_,i)=>routeFilter(s,i))
  const fx=wet??mix
  const audible:boolean[]=[]
  for(let i=2;i>=0;i--)audible[i]=!!(buses[i]!.output||buses[i]!.aux||buses[i]!.next&&audible[i+1])
  const input:(GainNode|undefined)[]=[]
  for(const [i,f] of buses.entries()) {
    if(audible[i]&&(f.input.some((level,j)=>level&&s.operators[j]!.enabled&&s.operators[j]!.output)||
      input[i-1]&&buses[i-1]!.next))input[i]=gain(ctx,1)
  }
  function send(source:AudioNode,target:AudioNode|undefined,amount:number) {
    if(!target||!amount)return
    if(amount===1)source.connect(target)
    else source.connect(gain(ctx,amount)).connect(target)
  }
  for(const [i,f] of buses.entries()){
    if(!input[i])continue
    let output=filter(ctx,input[i]!,f,control,6+i,i===routing.primary?s.sweep:0,s.fall,start,stop,elapsed,gate,side)
    if(f.volumeEnv||fmMapped(f.maps?.[1])){
      const amp=gain(ctx,1)
      output.connect(amp)
      if(f.volumeEnv)scheduleFm(amp.gain,control.env(f.volumeEnv,true),start,elapsed,gate,stop)
      output=control.level(amp,f.maps?.[1],6+i,1,undefined,undefined,side)
    }
    if(f.panEnv||fmMapped(f.maps?.[0])){
      const pan=ctx.createStereoPanner()
      output.connect(pan)
      const base=control.signed(pan.pan,0,f.maps?.[0],6+i,0,1,side)
      if(f.panEnv)scheduleFm(pan.pan,control.env(f.panEnv,true),start,elapsed,gate,stop,v=>base+2*v-1)
      else pan.pan.value=base
      output=pan
    }
    send(output,mix,f.output)
    send(output,fx,f.aux??0)
    send(output,input[i+1],f.next)
  }
  return (source:AudioNode,index:number)=>{
    send(source,mix,routing.direct[index]!)
    send(source,fx,routing.aux?.[index]??0)
    for(const [i,f] of buses.entries())send(source,input[i],f.input[index]!)
  }
}
