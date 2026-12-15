import { clamp, type Channel } from './model'
import type { FmSettings } from './fm'
import { fmArtStart } from './fmControl'
import { fmOscName } from './fmLfoDsp'
import { granularLoaded } from './granularAudio'
import { scheduleFm, type FmEnvelope } from './fmArt'
import { fmLfoRate, scaledFm, type FmMap } from './fmMotion'
import type { FmStrip } from './fmStrip'
import type { FmFilterControls } from './fmRouting'

// Positions measured with a first-order low-pass patch. Other Sytrus
// filter families use the closest supported biquad.
const sweep=[100,215,428,760,1290,2220,4300,10400,20000]
export function sytrusCutoff(position:number) {
  const t=clamp(position,0,256)/32
  const i=Math.min(7,Math.floor(t))
  return sweep[i]!*(sweep[i+1]!/sweep[i]!)**(t-i)
}

export function cutoffPosition(hz:number) {
  if(hz<=sweep[0]!)return 0
  for(let i=0;i+1<sweep.length;i++) {
    const left=sweep[i]!,right=sweep[i+1]!
    if(hz<=right)return (i+Math.log(hz/left)/Math.log(right/left))/8
  }
  return 1
}
export function xyValue(map:number[]|undefined,position:number,neutral=1) {
  if(!map)return neutral
  const t=clamp(position,0,1)*(map.length-1),i=Math.floor(t)
  const a=map[i]!
  return a+((map[i+1]??a)-a)*(t-i)
}

type Axis='modX'|'modY'
export type AxisSource={fm?:FmStrip;mapAxis:(key:Axis,to:AudioNode)=>()=>void}
type Curves=[number[]|undefined,number[]|undefined]
const axes:Axis[]=['modX','modY']

// A single control-rate signal per channel drives all sounding notes.
// The only per-voice allocations are the curves actually used in the patch.
export class FmMod {
  private release:(()=>void)[]=[]
  constructor(private ctx:BaseAudioContext, private ch:Pick<Channel,Axis>,private bus?:AxisSource,
    private note?:{start:number;elapsed:number;stop:number;gate:number;bpm:number;key:number;velocity:number;s:FmSettings}){}

  active(id:number){return !!this.bus?.fm?.active(id)}
  live(id:number,param:AudioParam,scale=1) {
    const disconnect=this.bus?.fm?.connect(id,param,scale)
    if(disconnect)this.release.push(disconnect)
    return !!disconnect
  }
  env(e:FmEnvelope,filter=false){return this.note?scaledFm(e,this.note.s,filter,this.note.bpm):e}

  // Key tracking uses ten octaves. Velocity is the incoming strike, before
  // applying the channel/insert faders or any oscillator envelope.
  private noteMap(m:FmMap,add:boolean,side:number){
    const fallback=add?.5:1
    const key=xyValue(m.key,(this.note?.key??60)/120,fallback)
    const velocity=xyValue(m.velocity,this.note?.velocity??1,fallback)
    const position=xyValue(m.unison,(side+1)/2,fallback)
    return add?key+velocity+position-1.5:key*velocity*position
  }
  private oscillator(param:AudioParam,m:FmMap,slot:number,dest:number,scale:number){
    if(!m.lfo||!this.note)return
    const {start,elapsed,gate,stop,bpm}=this.note,lfo=m.lfo
    const depth=this.ctx.createGain()
    const tempo=lfo.sync?bpm/120:1
    const hz=fmLfoRate(lfo.speed)*tempo
    const phase=((lfo.song?start:elapsed)*hz)%1
    const env=lfo.sync?scaledFm(lfo.amount,{},false,bpm):lfo.amount
    scheduleFm(depth.gain,env,start,elapsed,gate,stop,v=>(2*v-1)*scale)
    const base=fmArtStart(slot,dest)+4
    const fields=['shape','skew','pulse'] as const
    if(fields.some((k,j)=>lfo[k]||this.active(base+1+j))&&granularLoaded(this.ctx)){
      const wave=new AudioWorkletNode(this.ctx,fmOscName,{numberOfInputs:0,outputChannelCount:[1],
        processorOptions:{start,phase,stop}})
      const rate=wave.parameters.get('frequency')!
      rate.value=this.live(base,rate,tempo)?0:hz
      for(const [i,k] of fields.entries()){
        const param=wave.parameters.get(k)!
        param.value=this.live(base+1+i,param)?0:lfo[k]??0
      }
      wave.connect(depth).connect(param)
      this.release.push(()=>{wave.port.postMessage(0);wave.disconnect()})
      return
    }
    const osc=this.ctx.createOscillator()
    osc.frequency.value=this.live(base,osc.frequency,tempo)?0:hz
    if(!phase)osc.type='triangle'
    else{
      const a=new Float32Array(64),b=new Float32Array(64)
      for(let h=1;h<a.length;h+=2){
        const level=8*Math.sin(Math.PI*h/2)/(Math.PI*h)**2
        a[h]=level*Math.sin(2*Math.PI*h*phase)
        b[h]=level*Math.cos(2*Math.PI*h*phase)
      }
      osc.setPeriodicWave(this.ctx.createPeriodicWave(a,b,{disableNormalization:true}))
    }
    osc.connect(depth).connect(param)
    osc.start(start);osc.stop(stop)
  }
  signed(param:AudioParam,base:number,m:FmMap|undefined,slot:number,dest:number,scale=1,side=0) {
    if(!m)return base
    this.oscillator(param,m,slot,dest,scale)
    base+=2*this.noteMap(m,true,side)*scale
    for(const axis of axes){
      const map=axis==='modX'?m.x:m.y
      if(!map)continue
      if(this.bus)this.link(axis,map,param,v=>(2*v-1)*scale)
      else base+=(2*xyValue(map,this.ch[axis]??.5)-1)*scale
    }
    return base
  }
  level(input:GainNode,m:FmMap|undefined,slot:number,dest:number,x?:number[],y?:number[],side=0) {
    const node=this.scale(input,x??m?.x,y??m?.y)
    if(!m)return node
    let out=node
    if(m.key||m.velocity||m.unison){
      out=this.ctx.createGain()
      node.connect(out)
      out.gain.value=this.noteMap(m,false,side)
    }
    if(m.lfo){
      const mod=this.ctx.createGain()
      out.connect(mod)
      out=mod
      this.oscillator(out.gain,m,slot,dest,1)
    }
    return out
  }

  private link(axis:Axis,map:number[],dest:AudioParam,convert=(v:number)=>v) {
    const source=this.ctx.createWaveShaper()
    source.curve=Float32Array.from(map,convert)
    this.release.push(this.bus!.mapAxis(axis,source))
    source.connect(dest)
  }

  // Native state-variable filters accept a signed offset from each
  // macro. The processor clamps the sum after the envelope is added.
  position(param:AudioParam,base:number,...maps:Curves) {
    for(const [i,axis] of axes.entries()){
      const map=maps[i]
      if(!map)continue
      if(this.bus)this.link(axis,map,param,v=>v-.5)
      else base+=xyValue(map,this.ch[axis]??.5,.5)-.5
    }
    return base
  }

  // Operator amplitude axes multiply, as do the modulation axes of the
  // receiving operator. A missing axis has exactly unit gain.
  scale(input:GainNode,...maps:Curves) {
    let node=input
    for(let i=0;i<2;i++) {
      const map=maps[i],axis=axes[i]!
      if(!map)continue
      const scale=this.ctx.createGain()
      node.connect(scale)
      node=scale
      if(this.bus) {
        node.gain.value=0
        this.link(axis,map,node.gain)
      } else node.gain.value=xyValue(map,this.ch[axis]??.5)
    }
    return node
  }

  // Filter controls are signed offsets from the knob's normalized
  // position. Sum first, clamp once, then apply the nonlinear taper.
  private offset(param:AudioParam,id:number,base:number,convert:(v:number)=>number,...maps:Curves) {
    if(!this.bus) {
      const x=xyValue(maps[0],this.ch.modX??.5,.5)
      const y=xyValue(maps[1],this.ch.modY??.5,.5)
      param.value=convert(clamp(base+x+y-1,0,1))
      return
    }
    const position=this.ctx.createConstantSource()
    position.offset.value=this.live(id,position.offset,2)?-1:base*2-1
    const shape=this.ctx.createWaveShaper()
    shape.curve=Float32Array.from({length:2049},(_,i)=>convert(i/2048))
    for(let i=0;i<2;i++)if(maps[i])this.link(axes[i]!,maps[i]!,position.offset,v=>2*v-1)
    param.value=0
    position.connect(shape).connect(param)
    position.start()
    this.release.push(()=>{position.stop();position.disconnect()})
  }

  filter(filter:BiquadFilterNode,s:FmFilterControls,id=328) {
    if(s.cutoffX||s.cutoffY||this.active(id)) {
      this.offset(filter.frequency,id,cutoffPosition(s.cutoff),
        v=>Math.min(this.ctx.sampleRate*.48,sytrusCutoff(v*256)),s.cutoffX,s.cutoffY)
    }
    if(s.resonanceX||s.resonanceY||this.active(id+1)) {
      const db=filter.type==='lowpass'||filter.type==='highpass'
      this.offset(filter.Q,id+1,Math.sqrt(Math.max(0,(s.resonance-1)/2.5)),v=>{
        const q=1+2.5*v*v
        return db?20*Math.log10(q):q
      },s.resonanceX,s.resonanceY)
    }
  }

  until(source?:AudioScheduledSourceNode) {
    if(!this.release.length)return
    const finish=()=>{for(const close of this.release)close();this.release=[]}
    if(source)source.addEventListener('ended',finish,{once:true})
    else finish()
  }
}
