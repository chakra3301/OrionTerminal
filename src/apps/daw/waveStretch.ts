import { clamp } from './model'
import { maxFrames, type Wave } from './waveData'
import type { AudioJob } from './wavePitch'
import { contourAt, hasMotion } from './waveContour'
import { outputLength, warpAt, type Marker, type Tune } from './waveWarp'

const half=12,phases=256
const kernels=new Map<number,Float32Array>()
// Fractional-delay table for a grain. Narrow the passband before shifting
// upwards so the highest partials do not fold down into the audible range.
function kernel(speed:number) {
  if(speed===1)return
  const key=Math.floor(48/Math.max(1,speed))
  const cached=kernels.get(key)
  if(cached)return cached
  const table=new Float32Array((phases+1)*2*half)
  for(let p=0;p<=phases;p++) {
    const offset=p*2*half
    let sum=0
    for(let j=0;j<half*2;j++) {
      const x=j-half+1-p/phases
      const w=.42+.5*Math.cos(Math.PI*x/half)+.08*Math.cos(2*Math.PI*x/half)
      const theta=Math.PI*x*key/48
      const weight=w*(theta===0?1:Math.sin(theta)/theta)
      table[offset+j]=weight
      sum+=weight
    }
    for(let j=offset;j<offset+half*2;j++)table[j]=table[j]!/sum
  }
  kernels.set(key,table)
  return table
}

type Grain={center:number;speed:number;gain:number;filter?:Float32Array}
const grain=(center:number,speed:number,gain:number):Grain=>({center,speed,gain,filter:kernel(speed)})
function accumulate(wave:Wave,out:Wave,index:number,source:number,mix:number,filter?:Float32Array) {
  let l=0,r=0
  if(!filter) {
    l=wave.left[source]??0
    r=wave.right[source]??0
  } else {
    const k=Math.floor(source)
    const offset=Math.round((source-k)*phases)*half*2
    const a=k-half+1
    for(let j=Math.max(0,-a);j<Math.min(half*2,wave.left.length-a);j++) {
      const weight=filter[offset+j]!
      l+=wave.left[a+j]!*weight
      r+=wave.right[a+j]!*weight
    }
  }
  out.left[index]=out.left[index]!+mix*l
  out.right[index]=out.right[index]!+mix*r
}

// A single normalized alignment score for both channels keeps stereo
// timing and polarity intact, including hard-panned and anti-phase material.
function aligner(wave:Wave) {
  const {left,right,rate}=wave
  const radius=Math.round(rate*.013),stride=Math.max(1,Math.round(rate/12000))
  const x=new Float32Array(80),y=new Float32Array(80),indices=new Int32Array(80)
  return (prev:Grain,speed:number,hop:number,ideal:number,from:number,to:number)=>{
    const predicted=prev.center+hop*prev.speed
    if(predicted===ideal&&speed===prev.speed)return ideal
    const n=Math.min(80,hop)
    let energy=0
    for(let i=0;i<n;i++) {
      const t=(i+.5)*hop/n
      const at=Math.round(prev.center+t*prev.speed)
      x[i]=left[at]??0
      y[i]=right[at]??0
      indices[i]=Math.round((t-hop)*speed)
      energy+=x[i]!**2+y[i]!**2
    }
    const low=Math.max(ideal-radius,from+Math.ceil(speed*hop))
    const high=Math.min(ideal+radius,to-1)
    if(low>high)return ideal
    if(energy<1e-10)return clamp(ideal,low,high)
    let best=-Infinity,center=ideal
    function compare(candidate:number) {
      let product=0,sum=0
      for(let j=0;j<n;j++) {
        const a=candidate+indices[j]!
        const l=left[a]!,r=right[a]!
        product+=l*x[j]!+r*y[j]!
        sum+=l*l+r*r
      }
      const score=2*product/(energy+sum)-.04*((candidate-ideal)/radius)**2
      if(score>best){best=score;center=candidate}
    }
    if(predicted>=low&&predicted<=high)compare(Math.round(predicted))
    if(ideal>=low&&ideal<=high)compare(ideal)
    for(let k=low;k<=high;k+=stride)compare(k)
    const c=center
    for(let k=Math.max(low,c-stride+1);k<=Math.min(high,c+stride-1);k++)compare(k)
    return center
  }
}

function anchors(markers:Marker[],attacks:number[]) {
  const result=markers.slice()
  for(const source of attacks)result.push({source,out:Math.round(warpAt(markers,source))})
  result.sort((a,b)=>a.source-b.source)
  return result.filter((p,i,list)=>!i||list[i-1]!.out<p.out)
}

// Variable-rate waveform-similarity overlap-add. The mapping selects grain
// centers, while the desired pitch selects how fast samples are read *inside*
// each grain. Short attacks are reproduced at their exact warped position.
export function* renderTune(wave:Wave,tune:Tune,attacks:number[]=[]):AudioJob<Wave> {
  const {markers,blocks,transpose}=tune
  const length=outputLength(markers)
  if(length<1||length>maxFrames||!Number.isInteger(length))throw new Error('Invalid output length.')
  if(!transpose&&!blocks.some(hasMotion)&&markers.every(m=>m.out===m.source))return wave
  const {rate}=wave
  const audio={left:new Float32Array(length),right:new Float32Array(length),rate}
  const match=aligner(wave)
  const step=Math.max(1,Math.round(rate*.012))
  const points=anchors(markers,attacks)
  let block=0
  function motion(frame:number,out:number) {
    while(block<blocks.length&&blocks[block]!.end<=frame)block++
    const {shift,gain}=contourAt(tune,block,frame,rate,out)
    return {speed:2**(shift/12),gain}
  }
  let nextYield=0
  for(let i=1;i<points.length;i++) {
    const a=points[i-1]!,b=points[i]!
    const count=Math.max(1,Math.round((b.out-a.out)/step))
    const span=(b.source-a.source)/(b.out-a.out)
    const first=motion(a.source,a.out)
    let prev=grain(a.source,first.speed,first.gain),start=a.out
    for(let j=1;j<=count;j++) {
      const end=Math.round(a.out+(b.out-a.out)*j/count)
      const hop=end-start
      const ideal=Math.round(a.source+(end-a.out)*span)
      const {speed,gain}=motion(Math.min(ideal,b.source-1),end)
      const center=j===count||speed===1&&span===1?ideal:match(prev,speed,hop,ideal,a.source,b.source)
      const next=grain(center,speed,gain)
      // Do not echo an attack across a cut. Use only the central part of
      // the fade when the two read heads reach a boundary at different times.
      const lo=clamp(Math.ceil(hop-(next.center-a.source)/next.speed),0,hop)
      const hi=clamp(Math.floor((b.source-prev.center)/prev.speed),1,hop)
      for(let k=0;k<hop;k++) {
        const t=clamp((k-lo)/Math.max(1,hi-lo),0,1)
        const mix=.5-.5*Math.cos(Math.PI*t)
        if(mix<1)accumulate(wave,audio,start+k,prev.center+k*prev.speed,(1-mix)*prev.gain,prev.filter)
        if(mix>0)accumulate(wave,audio,start+k,next.center+(k-hop)*next.speed,mix*next.gain,next.filter)
      }
      prev=next
      start=end
      if(end>=nextYield) {
        yield end/length
        nextYield=end+rate*.05
      }
    }
  }
  return audio
}
