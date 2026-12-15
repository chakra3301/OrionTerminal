import { clamp, type Channel } from './model'
import type { Wave } from './waveData'

export type Pulse={bpm:number;score:number;phase:number}
export type Rhythm={activity:Float32Array;lags:Float32Array;fps:number;duration:number;hits:number[]}

// A restrained multi-band onset curve. Sum energy, never left and right
// samples, so a stereo widening effect cannot cancel the rhythm.
export function rhythmMap({left,right,rate}:Wave):Rhythm {
  const hop=Math.max(1,Math.round(rate/200))
  const fps=rate/hop
  const size=Math.floor(Math.min(left.length,rate*120)/hop)
  const signal=new Float32Array(size)
  const bass=1-Math.exp(-2*Math.PI*190/rate),treble=1-Math.exp(-2*Math.PI*2300/rate)
  for(const channel of left===right?[left]:[left,right]) {
    let lo=0,mid=0,lastLow=0,lastMid=0,lastHigh=0
    for(let frame=0,k=0;frame<size;frame++) {
      let a=0,b=0,c=0
      for(let j=0;j<hop;j++) {
        const x=channel[k++]!
        lo+=bass*(x-lo)
        mid+=treble*(x-mid)
        a+=lo*lo
        b+=(mid-lo)**2
        c+=(x-mid)**2
      }
      const low=Math.log1p(1600*a/hop),body=Math.log1p(800*b/hop),high=Math.log1p(450*c/hop)
      signal[frame]=signal[frame]!+Math.max(0,low-lastLow)+.7*Math.max(0,body-lastMid)+.45*Math.max(0,high-lastHigh)
      lastLow=Math.max(low,lastLow*.94);lastMid=Math.max(body,lastMid*.93);lastHigh=Math.max(high,lastHigh*.9)
    }
  }
  const hits:number[]=[],activity=new Float32Array(size)
  let peak=0
  for(const x of signal)peak=Math.max(x,peak)
  if(peak>.001) {
    let sum=0
    for(let i=-12;i<size;i++) {
      sum+=(signal[i+12]??0)-(signal[i-13]??0)
      if(i<0||signal[i]!<Math.max(.025*peak,2*sum/25))continue
      if((signal[i-1]??0)>signal[i]!||(signal[i+1]??0)>=signal[i]!)continue
      const prev=hits.at(-1)??-10
      if(i-prev<7) {
        if(signal[prev]!>=signal[i]!)continue
        hits.pop()
      }
      hits.push(i)
    }
    for(const pos of hits)for(let j=-4;j<=4;j++) {
      const index=pos+j
      if(index<0||index>=size)continue
      const value=Math.sqrt(signal[pos]!/peak)*Math.exp(-.5*(j/1.65)**2)
      activity[index]=Math.max(activity[index]!,value)
    }
  }
  // Compute normalized autocorrelation sparsely near onset peaks only.
  const lags=new Float32Array(Math.ceil(fps*6)+4)
  let energy=0
  for(let i=0;i<size;i++)if(activity[i]) {
    const end=Math.min(lags.length,size-i)
    const w=activity[i]!
    energy+=w*w
    for(let k=0;k<end;k++)lags[k]=lags[k]!+w*activity[i+k]!
  }
  for(let i=0;i<lags.length;i++)lags[i]=energy?lags[i]!/energy:0
  return {activity,lags,fps,duration:left.length/rate,hits}
}

export function suggestTempo(map:Rhythm,low=60,high=200,preferred=120):Pulse[] {
  const {lags,hits,activity,fps}=map
  if(hits.length<3)return []
  const get=(n:number)=>{
    const i=Math.floor(n)
    return (lags[i]??0)*(1+i-n)+(lags[i+1]??0)*(n-i)
  }
  const candidates:Pulse[]=[]
  for(let k=Math.max(2,Math.floor(60*fps/high));k<=Math.min(lags.length-2,Math.ceil(60*fps/low));k++) {
    const w=lags[k]!
    if(w<.06||w<lags[k-1]!||w<=lags[k+1]!)continue
    let period=k
    for(let trial=0;trial<2;trial++) {
      // Regress onset pairs several beats apart for sub-frame accuracy.
      let total=0,weight=0
      for(let i=0;i<hits.length;i++) {
        const a=hits[i]!
        for(let j=i+1;j<hits.length;j++) {
          const b=hits[j]!
          const diff=b-a
          if(diff>period*(trial?24.1:6.1))break
          const beats=Math.round(diff/period),error=Math.abs(diff-period*beats)
          if(!beats||error>6)continue
          const gain=activity[a]!*activity[b]!*(1-error/7)
          total+=gain*beats*diff
          weight+=gain*beats*beats
        }
      }
      if(weight)period=total/weight
    }
    let bpm=60*fps/period
    if(bpm<low-.35||bpm>high+.35)continue
    const beats=Math.round(map.duration*bpm/60),exact=beats*60/map.duration
    if(beats>=2&&Math.abs(bpm-exact)<Math.max(.09,1.2/beats))bpm=exact
    else if(Math.abs(bpm-Math.round(bpm))<.045)bpm=Math.round(bpm)
    bpm=clamp(Math.round(bpm*100)/100,low,high)
    period=60*fps/bpm
    const score=(get(period)+get(2*period)*.46+get(3*period)*.24+get(4*period)*.16)*
      2**(-.35*Math.abs(Math.log2(bpm/preferred)))
    const phases=new Float32Array(Math.ceil(period))
    for(const a of hits)for(let i=-4;i<=4;i++) {
      const bin=Math.floor((a+i+period)%period)
      phases[bin]=phases[bin]!+activity[a]!*Math.exp(-i*i/8)
    }
    let phase=0
    for(let j=1;j<phases.length;j++)if(phases[j]!>phases[phase]!)phase=j
    if(phase>=period-1.5)phase=0
    candidates.push({bpm,score,phase:phase/fps})
  }
  return candidates.sort((a,b)=>b.score-a.score).filter((row,i,all)=>
    all.findIndex(n=>Math.abs(n.bpm-row.bpm)<.02*row.bpm)===i).slice(0,6)
}

export function tempoHints(c:Channel) {
  const match=(c.source??c.name).match(/(?:^|[^0-9])([1-5]?\d\d(?:\.\d+)?)\s*[-_ ]?bpm/i)
  const bpm=Number(match?.[1])
  return [...new Set([c.sampler?.sourceBpm,bpm].filter((v):v is number=>!!v&&v>=10&&v<=522))]
}

export function tappedTempo(taps:number[],now:number) {
  const last=taps.at(-1)??now
  const next=now-last>2400||now<last?[now]:[...taps.slice(-8),now]
  const intervals=next.slice(1).map((t,i)=>t-next[i]!).sort((a,b)=>a-b)
  const good=intervals.length>=5?intervals.slice(1,-1):intervals
  const bpm=good.length?60000*good.length/good.reduce((a,b)=>a+b,0):0
  return {taps:next,bpm:bpm>=10&&bpm<=522?Math.round(bpm*100)/100:undefined}
}

export function waveformPath(wave:Wave) {
  const bins=Math.min(1100,wave.left.length)
  const top:string[]=[],bottom:string[]=[]
  for(let i=0,k=0;i<bins;i++) {
    const end=Math.floor(wave.left.length*(i+1)/bins)
    let height=0
    while(k<end) {
      height=Math.max(height,Math.abs(wave.left[k]!),Math.abs(wave.right[k]!))
      k++
    }
    const x=Math.round(1100*i/bins)
    const y=Math.min(49,Math.max(1,Math.round(height*49)))
    top.push(x+','+(50-y))
    bottom.push(x+','+(50+y))
  }
  return 'M'+top.concat(bottom.reverse()).join('L')+'Z'
}
