import { clamp } from './model'
import { allFrames, regionOf, type Region, type Samples, type Span, type Wave } from './waveData'
import { stereoFrame } from './waveFft'
import type { AudioJob } from './wavePitch'

const size=2048,hop=size/4,bins=size/2+1
const dbGain=(level:number)=>10**(level/20)
export const bands=[0,60,120,250,500,1000,2000,4000,8000,12000,18000,24000]
export type Noise={rate:number;length:number;power:Float64Array;automatic:boolean}
export type Cleanup={
  suppress:boolean;amount:number;threshold:number;smoothing:number
  clicks:boolean;sensitivity:number;peaks:boolean;ceiling:number
  eq:number[];noiseOnly:boolean
}
export const defaults=():Cleanup=>({
  suppress:true,amount:15,threshold:1,smoothing:55,clicks:false,sensitivity:48,
  peaks:false,ceiling:-.5,eq:bands.map(()=>0),noiseOnly:false,
})
export function bandLevel(eq:number[],hz:number) {
  let i=0
  while(i<bands.length-1&&hz>bands[i+1]!)i++
  if(i===bands.length-1)return eq[i]!
  const t=(hz-bands[i]!)/(bands[i+1]!-bands[i]!)
  return eq[i]!*(1-t)+eq[i+1]!*t
}

export function noiseProfile(wave:Wave,selection:Span=allFrames(wave),automatic=false):Noise {
  const [a,b]=selection,length=b-a
  if(!automatic&&length<Math.min(256,wave.rate*.005))throw Error('Select at least 5 ms of background noise.')
  const frame=stereoFrame(size),power=new Float64Array(bins)
  const count=clamp(Math.ceil(length/hop)-3,1,80)
  const slices=automatic?Array.from({length:bins},()=>new Float64Array(count)):undefined
  const sample:Wave={rate:wave.rate,left:wave.left.subarray(a,b),right:wave.right.subarray(a,b)}
  for(let i=0;i<count;i++) {
    const center=count===1?Math.floor(length/2):Math.round(size/2+(length-size)*i/(count-1))
    const powers=frame.analyze(sample,center)
    for(let k=0;k<bins;k++) {
      if(slices)slices[k]![i]=powers[k]!
      else power[k]=power[k]!+powers[k]!/count
    }
  }
  if(slices) {
    // A low time percentile ignores foreground passages. Reject narrow peaks
    // in automatic mode so a sustained pitched note is not learned as noise.
    const floor=Float64Array.from(slices,x=>x.sort()[Math.floor(count*.25)]!*(count>4?1.9:1))
    const window=new Float64Array(17)
    for(let k=0;k<bins;k++) {
      for(let j=0;j<17;j++)window[j]=floor[clamp(k+j-8,0,bins-1)]!
      power[k]=Math.min(floor[k]!,window.sort()[8]!*2)
    }
  }
  if(length<size) {
    let total=0
    for(let i=-Math.floor(length/2);i<Math.ceil(length/2);i++)total+=(.5+.5*Math.cos(2*Math.PI*i/size))**2
    for(let k=0;k<bins;k++)power[k]=power[k]!*.375*size/Math.max(1,total)
  }
  if(!automatic&&!power.some(x=>x>1e-14))throw Error('The selected region is silent. Choose a section with background noise.')
  return {power,rate:wave.rate,length,automatic}
}

// Isolated derivative outliers are distinct from musical attacks. Require a
// matching edge in the opposite direction within a few samples, and verify
// that the signal outside the edges can be interpolated continuously.
function* repairClicks(data:Samples,sensitivity:number):AudioJob<number> {
  const factor=12-sensitivity*.098
  const threshold=.0005+(.012*(1-sensitivity/100))**2
  let count=0
  for(let i=5;i<data.length-6;i++) {
    if((i&32767)===0)yield i/data.length
    const a=data[i-1]!,jump=data[i]!-a
    if(Math.abs(jump)<threshold*factor||
      Math.abs(jump)<Math.abs(data[i-2]!-a)*factor*.4)continue
    const left=(Math.abs(a-data[i-3]!)+Math.abs(data[i-3]!-data[i-5]!))*.25
    if(Math.abs(jump)<factor*left)continue
    for(let d=1;d<=Math.min(8,data.length-i-5);d++) {
      const b=data[i+d]!,back=b-data[i+d-1]!
      if(back*jump>=0||Math.abs(back)<Math.abs(jump)*.45)continue
      const right=(Math.abs(b-data[i+d+2]!)+Math.abs(data[i+d+2]!-data[i+d+4]!))*.25
      const local=threshold+Math.max(left,right,Math.abs(a-b)/(d+1))
      if(Math.min(Math.abs(jump),Math.abs(back))<local*factor)continue
      for(let j=0;j<d;j++)data[i+j]=a+(b-a)*(j+1)/(d+1)
      count++
      i+=d
      break
    }
  }
  return count
}

// Fit a cubic through both surrounding slopes only on near-flat high peaks.
// The interpolant recovers waveform curvature, not the unknown original.
// Never extrapolate extended square waves or introduce unlimited overshoot.
function* repairPeaks(data:Samples,ceiling:number,rate:number):AudioJob<number> {
  const limit=dbGain(ceiling)
  let count=0
  for(let i=3;i<data.length-4;i++) {
    if((i&32767)===0)yield i/data.length
    if(Math.abs(data[i]!)<limit)continue
    const start=i,sign=Math.sign(data[i]!),level=Math.abs(data[i]!)
    while(i+1<data.length&&Math.abs(sign*data[i+1]!-level)<.00035){
      i++
      if((i&32767)===0)yield i/data.length
    }
    const n=i-start+1
    if(n<2||i+3>=data.length||n>rate*.008)continue
    const a=data[start-1]!*sign,b=data[i+1]!*sign
    const rise=a-data[start-2]!*sign,fall=b-data[i+2]!*sign
    if(a>level||b>level||rise<=0||fall<=0||rise>level*.9||fall>level*.9)continue
    const first=rise*(n+1),last=fall*(n+1)
    let repaired=false
    for(let j=0;j<n;j++) {
      const t=(j+1)/(n+1),u=1-t
      const value=a*u*u*(1+2*t)+b*t*t*(1+2*u)+t*u*(u*first+t*last)
      if(value>level) {
        data[start+j]=sign*Math.min(level*1.8,value)
        repaired=true
      }
    }
    if(repaired)count++
  }
  return count
}

function* spectralClean(source:Wave,output:Wave,profile:Noise,s:Cleanup):AudioJob<void> {
  const fft=stereoFrame(size),gains=new Float64Array(bins),smoothed=new Float64Array(bins)
  const memory=new Float64Array(bins),target=new Float64Array(bins)
  const equalize=Float64Array.from({length:bins},(_,i)=>dbGain(bandLevel(s.eq,i*source.rate/size)))
  const floor=dbGain(-s.amount),scale=10**(s.threshold/10)*3.5
  const time=.85*s.smoothing/100,frequency=s.smoothing/100
  const n=source.left.length
  for(let center=-hop;center<n+size/2;center+=hop) {
    const power=fft.analyze(source,center)
    for(let k=0;k<bins;k++) {
      const noise=scale*profile.power[k]!
      if(!s.suppress||noise<1e-18||!s.amount){target[k]=1;continue}
      const now=power[k]!,avg=memory[k]=time*memory[k]!+(1-time)*now
      // Strong onsets bypass smoothing. Average low-level fluctuations to
      // suppress brief, isolated bursts of tonal 'musical noise'.
      const snr=(Math.max(avg,now*.48))/noise
      target[k]=1-(1-floor)/(1+snr*snr)
    }
    for(let k=0;k<bins;k++) {
      const halo=(target[Math.max(0,k-1)]!+target[Math.min(bins-1,k+1)]!)*.5
      const desired=target[k]!+frequency*.65*Math.max(0,halo-target[k]!)
      const gain=smoothed[k]=desired>smoothed[k]!?desired:time*smoothed[k]!+(1-time)*desired
      gains[k]=gain*equalize[k]!
    }
    fft.overlap(output,center,gains)
    yield Math.max(0,center)/(n+size/2)
  }
}

export type Cleaned={audio:Wave;clips:number;clicks:number;peak:number;scale:number}
export function* cleanAudio(source:Wave,profile:Noise,s:Cleanup):AudioJob<Cleaned> {
  if(source.rate!==profile.rate)throw Error('Capture a new profile at the current sample rate.')
  const rate=source.rate,n=source.left.length
  const input=s.clicks||s.peaks?{rate,left:source.left.slice(),right:source.right.slice()}:source
  let clicks=0,clips=0,index=0
  const spectrum=s.suppress&&!!s.amount||s.eq.some(Boolean)
  const weight=Number(s.clicks)*2+Number(s.peaks)*2+Number(spectrum)*10+1
  function* step(job:AudioJob<number>) {
    for(;;) {
      const part=job.next()
      if(part.done){index++;return part.value}
      yield (index+part.value)/weight
    }
  }
  for(const data of [input.left,input.right]) {
    if(s.clicks)clicks+=yield* step(repairClicks(data,s.sensitivity))
    if(s.peaks)clips+=yield* step(repairPeaks(data,s.ceiling,rate))
  }
  const audio=spectrum?{rate,left:new Float32Array(n),right:new Float32Array(n)}:input
  if(spectrum){
    for(const p of spectralClean(input,audio,profile,s))yield (index+p*10)/weight
    index+=10
  }
  let peak=0
  for(let i=0;i<n;i++) {
    if((i&65535)===0)yield (index+i/n*.5)/weight
    peak=Math.max(peak,Math.abs(audio.left[i]!),Math.abs(audio.right[i]!))
  }
  // Leave headroom for reconstructed peaks without changing the balance.
  const scale=peak>1?.995/peak:1
  const output=audio===source&&(s.noiseOnly||scale!==1)?{rate,left:new Float32Array(n),right:new Float32Array(n)}:audio
  if(scale!==1||s.noiseOnly) {
    const gain=s.noiseOnly?-scale:scale
    peak=0
    for(let i=0;i<n;i++) {
      if((i&65535)===0)yield (index+.5+i/n*.5)/weight
      const left=output.left[i]=(s.noiseOnly?source.left[i]!:0)+audio.left[i]!*gain
      const right=output.right[i]=(s.noiseOnly?source.right[i]!:0)+audio.right[i]!*gain
      peak=Math.max(peak,Math.abs(left),Math.abs(right))
    }
  }
  return {audio:output,peak,clips,clicks,scale}
}

export function patchAudio(region:Region,render:Wave):Region {
  const [a,b]=regionOf(region)
  if(b-a!==render.left.length||region.wave.rate!==render.rate)throw Error('Invalid repair length.')
  if(a===0&&b===region.wave.left.length)return {...region,wave:render}
  const {wave}=region
  const ramp=Math.min(Math.floor((b-a)/8),Math.ceil(wave.rate*.002))
  function patch(source:Samples,audio:Samples) {
    const result=source.slice()
    for(let i=a;i<b;i++) {
      const edge=Math.min(a?i-a:ramp,b<wave.left.length?b-1-i:ramp)
      const wet=edge<ramp?.5-.5*Math.cos(Math.PI*edge/ramp):1
      result[i]=source[i]!*(1-wet)+audio[i-a]!*wet
    }
    return result
  }
  return {...region,wave:{rate:wave.rate,left:patch(wave.left,render.left),right:patch(wave.right,render.right)}}
}
