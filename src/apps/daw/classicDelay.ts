import { gain } from './audioNodes'

// PoiZone's two time controls use seven equal intervals and reserve the
// eighth sixteenth-note for the endpoint. At 120 BPM the taps are 125 ms.
export const poiSteps=(x:number)=>1+Math.floor(7*Math.max(0,Math.min(1,x)))
export const poiTime=(x:number,bpm:number)=>poiSteps(x)*15/Math.max(10,Math.min(522,bpm))
export const poiMaxDelay=12
export const poiFeedback=(x:number)=>.97*x
export const poiWet=(x:number)=>1.155*x*x
export const poiDepth=(x:number)=>.0025*x*x

// Approximate the two low-resonance feedback filters by interpolating
// the cutoff positions measured with short, harmonically rich pulses.
function cutoff(x:number,f:number[]){
  const n=4*Math.max(0,Math.min(1,x)),i=Math.min(3,Math.floor(n))
  return f[i]!*(f[i+1]!/f[i]!)**(n-i)
}
export const poiHighpass=(x:number)=>cutoff(x,[5,52,316,1730,10000])
export const poiLowpass=(x:number)=>cutoff(x,[176,620,1964,6054,19600])
export const poiMapped=(index:number)=>index===18||index===19||index>=31&&index<=38

type Link={param:AudioParam;map:(x:number)=>number}
export function makePoiDelay(ctx:BaseAudioContext,input:AudioNode,target:AudioNode,
    links:Map<number,Link>,nodes:AudioNode[],tempo:()=>number){
  const stereo=gain(ctx,1)
  stereo.channelCountMode='explicit'
  stereo.channelCount=2
  const split=ctx.createChannelSplitter(2),pair=ctx.createChannelMerger(2)
  const feedback=gain(ctx,0),wet=gain(ctx,0),enabled=gain(ctx,0)
  const high=ctx.createBiquadFilter(),low=ctx.createBiquadFilter()
  high.type='highpass'
  low.type='lowpass'
  high.Q.value=low.Q.value=-6.0206
  const lfo=ctx.createOscillator(),bias=ctx.createConstantSource(),depth=gain(ctx,0)
  lfo.setPeriodicWave(ctx.createPeriodicWave(Float32Array.of(0,1),Float32Array.of(0,0)))
  lfo.frequency.value=.53
  bias.offset.value=-1
  bias.connect(depth)
  lfo.connect(depth)
  nodes.push(stereo,split,pair,feedback,wet,enabled,high,low,lfo,bias,depth)
  input.connect(stereo).connect(split)
  for(const index of [0,1]){
    const tap=ctx.createDelay(poiMaxDelay)
    nodes.push(tap)
    links.set(32+index,{param:tap.delayTime,map:x=>poiTime(x,tempo())})
    split.connect(tap,index)
    depth.connect(tap.delayTime)
    tap.connect(pair,0,index)
  }
  // The first echo is filtered too. Wet level applies independently of
  // feedback, so a zero level leaves the repeat time and decay unchanged.
  pair.connect(high).connect(low).connect(enabled)
  enabled.connect(feedback).connect(stereo)
  enabled.connect(wet).connect(target)
  links.set(31,{param:enabled.gain,map:x=>x>=.5?1:0})
  links.set(34,{param:feedback.gain,map:poiFeedback})
  links.set(35,{param:depth.gain,map:poiDepth})
  links.set(36,{param:high.frequency,map:x=>Math.min(ctx.sampleRate*.48,poiHighpass(x))})
  links.set(37,{param:low.frequency,map:x=>Math.min(ctx.sampleRate*.48,poiLowpass(x))})
  links.set(38,{param:wet.gain,map:poiWet})
  bias.start()
  lfo.start()
  return ()=>{bias.stop();lfo.stop()}
}
