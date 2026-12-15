import { clamp, type Channel } from './model'
import type { SampleProcessing } from './samplerSettings'

export type LoopRegion={start:number;end:number}
export type Processed={buffer:AudioBuffer;loop?:LoopRegion}
type Entry={key:string;source:AudioBuffer;size:number;ready?:Processed;task?:Promise<boolean>}
type Context=Pick<BaseAudioContext,'createBuffer'>
const budget=128*1024*1024
const chunk=32768

function signature(c:Channel) {
  if(c.granular||c.traveller||c.slices||c.font||c.drum||c.voice!=='sample')return
  const s=c.sampler
  if(!s)return
  const controls=[s.preDc,s.preClip,s.preInvert,s.preBoost,s.preDelay,s.prePan,s.preSwap,s.preRing,
    s.preCrossfade,s.preTrim,s.preFadeIn,s.preFadeOut,s.prePogo]
  if(!controls.some(Boolean))return
  return [c.sampleStart,c.sampleEnd,c.reverse,c.normalize,s.preFrequency,s.preLoop,...controls].join('/')
}

// FL's sample dials change the source, before the envelope and note gain.
// Independent time and pitch processing runs on this result. Return source
// fractions for loops, so a subsequent stretch can change the buffer length.
export function* precompute(ctx:Context,c:Channel,input:AudioBuffer,points?:LoopRegion):Generator<void,Processed> {
  const s:SampleProcessing=c.sampler??{}
  const rate=input.sampleRate
  const delay=Math.round((s.preDelay??0)*rate/44100)
  const tracks=Array.from({length:input.numberOfChannels},(_,i)=>input.getChannelData(i))
  let first=clamp(Math.round((c.sampleStart??0)*input.length),0,input.length-1)
  let last=clamp(Math.round((c.sampleEnd??1)*input.length),first+1,input.length)
  if(s.preTrim){
    const threshold=s.preTrim/32768
    const quiet=(i:number)=>{
      for(const t of tracks)if(Math.abs(t[i]!)>=threshold)return false
      return true
    }
    while(first<last-1&&quiet(first)){if(++first%chunk===0)yield}
    while(last>first+1&&quiet(last-1)){if(--last%chunk===0)yield}
  }
  const count=last-first,channels=Math.max(tracks.length,delay||s.prePan?2:1)
  const length=count+Math.abs(delay)
  const out=ctx.createBuffer(channels,length,rate)
  const means=tracks.map(()=>0)
  let peak=0
  if(s.preDc){
    for(let k=0;k<tracks.length;k++){
      const t=tracks[k]!
      let sum=0
      for(let i=first;i<last;i++){
        if(i%chunk===0)yield
        sum+=t[i]!
      }
      means[k]=sum/count
    }
  }
  const gain=(s.preInvert?-1:1)*(1+(s.preBoost??0)/16)
  const mix=(s.preRing??0)/256
  const phase=16384*((s.preFrequency??128)+8)*44100/(5760*rate)
  const bend=(s.prePogo??0)/256
  const blend=Math.round(length*(s.preCrossfade??0)/2048)
  for(let k=0;k<channels;k++){
    const source=k<2&&s.preSwap?1-k:k
    const index=Math.min(source,tracks.length-1)
    const src=tracks[index]!,target=out.getChannelData(k),mean=means[index]!
    const shift=source===0?Math.max(delay,0):source===1?Math.max(-delay,0):0
    for(let i=0;i<count;i++){
      if(i%chunk===0)yield
      const f=i/Math.max(count-1,1)
      const angle=f*Math.PI*.5
      const t=bend?f+Math.abs(bend)*((bend>0?Math.sin(angle):2/Math.PI*Math.acos(1-f))-f):f
      const pos=clamp(c.reverse?last-1-t*(count-1):first+t*(count-1),first,last-1)
      const a=Math.floor(pos),b=Math.min(last-1,a+1)
      const x=src[a]!+(src[b]! - src[a]!)*(pos-a)-mean
      let v=s.preClip?clamp(gain*x,-1,1):gain*x
      if(s.preFadeOut)v*=Math.max(0,1-f*s.preFadeOut/256)
      if(s.preFadeIn)v*=Math.max(0,1-(1-f)*s.preFadeIn/256)
      if(s.prePan&&source<2)v*=source===0?Math.cos(angle):Math.sin(angle)
      if(mix){
        const a=(Math.floor(i*phase)&16383)*(2*Math.PI/16384)
        v*=1+mix*((source===1?Math.cos(a):Math.sin(a))-1)
      }
      target[i+shift]=v
    }
    for(let i=0;i<blend;i++){
      if(i%chunk===0)yield
      const j=length-blend+i
      target[j]=target[j]!+(target[i]! - target[j]!)*i/blend
    }
    if(c.normalize)for(let i=0;i<length;i++){
      if(i%chunk===0)yield
      peak=Math.max(peak,Math.abs(target[i]!))
    }
  }
  if(peak>1e-6)for(let k=0;k<channels;k++){
    const dest=out.getChannelData(k)
    for(let i=0;i<length;i++){
      if(i%chunk===0)yield
      dest[i]=dest[i]!/peak
    }
  }
  const loop=blend>0&&s.preLoop!==false&&length>blend+1?{start:blend/length,end:1}:
    s.preLoop?sourceLoop(points,first,last,c.reverse,rate,length):undefined
  return {buffer:out,loop}
}

function sourceLoop(points:LoopRegion|undefined,first:number,last:number,reverse:boolean|undefined,rate:number,length=last-first) {
  if(!points)return
  const low=Math.round(points.start*rate),high=Math.round(points.end*rate)
  if(low<first||high>last||high-low<2)return
  const start=reverse?last-high:low-first
  return {start:start/length,end:(start+high-low)/length}
}

// A changed control invalidates just this channel. Long files are processed
// in short time slices. Stale renders cannot replace a newer knob movement.
export class SampleProcessingCache {
  private entries=new Map<string,Entry>()
  readonly points=new WeakMap<AudioBuffer,LoopRegion>()
  constructor(private ctx:Context){}
  prune(ids:Set<string>){for(const k of this.entries.keys())if(!ids.has(k))this.entries.delete(k)}
  get(id:string){return this.entries.get(id)?.ready?.buffer}
  bytes(){let n=0;for(const e of this.entries.values())n+=e.size;return n}
  loop(c:Channel,input:AudioBuffer,first:number,last:number){
    const prepared=this.entries.get(c.id)?.ready
    if(prepared)return prepared.loop
    const lo=Math.round((c.sampleStart??0)*input.length),hi=Math.round((c.sampleEnd??1)*input.length)
    if(!c.sampler?.preLoop||first>=last||hi<=lo)return
    return sourceLoop(this.points.get(input),lo,hi,c.reverse,input.sampleRate)
  }
  async prepare(c:Channel,input:AudioBuffer) {
    const key=signature(c)
    if(!key)return this.entries.delete(c.id)
    const old=this.entries.get(c.id)
    if(old&&old.key===key&&old.source===input){if(old.task)await old.task;return false}
    const s=c.sampler!
    const frames=1+Math.ceil(((c.sampleEnd??1)-(c.sampleStart??0))*input.length)+Math.ceil(Math.abs(s.preDelay??0)*input.sampleRate/44100)
    const size=Math.max(input.numberOfChannels,s.preDelay||s.prePan?2:1)*frames*4
    if(size<0||this.bytes()-(old?.size??0)+size>budget)throw new Error('Precomputed sample effects exceed 128 MiB. Trim longer recordings or switch off source effects.')
    const item:Entry={source:input,key,size}
    this.entries.set(c.id,item)
    const run=async()=>{
      if(old)await new Promise<void>(resolve=>setTimeout(resolve,25))
      if(this.entries.get(c.id)!==item)return false
      const work=precompute(this.ctx,c,input,this.points.get(input))
      let deadline=performance.now()+7
      for(;;) {
        const step=work.next()
        if(step.done){item.ready=step.value;return true}
        if(performance.now()<deadline)continue
        await new Promise<void>(resolve=>setTimeout(resolve,0))
        if(this.entries.get(c.id)!==item)return false
        deadline=performance.now()+7
      }
    }
    try {return await (item.task=run())}
    catch(e){if(this.entries.get(c.id)===item)this.entries.delete(c.id);throw e}
    finally {item.task=undefined}
  }
}

// Time constants from stereo crop and offset probes. Short anti-click
// modes hold the cut sample; modes 2–5 continue the underlying waveform.
const clipEdges=[
  {rise:0,fall:.01},{rise:.004,fall:.0085},{rise:.004,fall:.02},
  {rise:.02,fall:.02},{rise:.1,fall:.1},{rise:.2,fall:.2},
]
export function clipEdgesFor(c:Channel) {
  const s=c.sampler
  if(c.audioClip&&s?.preEdge!==undefined&&s.declick===undefined)return clipEdges[s.preEdge]
}

const quick=[1,.9989,.9973,.9948,.991,.9855,.9767,.9632,.943,.9114,.8706,.811,.7234,.608,.4625,.307,.1657,.064,.0133,.0015,0]
export function clipSlope(mode:number,t:number,rise:boolean) {
  const x=clamp(t,0,1)
  if(mode===1&&!rise){
    const pos=x*(quick.length-1)
    const i=Math.floor(pos),n=quick[i]!
    return n+((quick[i+1]??n)-n)*(pos-i)
  }
  const raised=.5-.5*Math.cos(Math.PI*(rise?x:1-x))
  return mode===5?Math.expm1(-1.794*raised)/Math.expm1(-1.794):raised
}
