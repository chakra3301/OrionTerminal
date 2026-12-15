import { inScale, type Scale } from './editorsTools'
import { clamp } from './model'
import { type Wave } from './waveData'
import { onsetCuts } from './waveSlices'
import type { Expression } from './waveContour'

export type PitchBlock=Expression&{start:number;end:number;pitch:number;target:number}
export type Analysis={blocks:PitchBlock[];line:Float32Array;hop:number;attacks:number[]}
export type AudioJob<T>=Generator<number,T>

export async function runAudioJob<T>(job:AudioJob<T>,signal:AbortSignal,progress:(n:number)=>void) {
  let start=performance.now()
  for(;;) {
    if(signal.aborted)throw new Error('Cancelled')
    const part=job.next()
    if(part.done)return part.value
    if(performance.now()-start<12)continue
    progress(part.value)
    await new Promise(resolve=>setTimeout(resolve,0))
    start=performance.now()
  }
}

// Cumulative mean normalized difference on a low-passed stereo signal.
// Compare both sides rather than folding out an inverted or side-only voice.
function tracker(rate:number) {
  const first=Math.max(2,Math.floor(rate/1350))
  const last=Math.ceil(rate/49)
  const diff=new Float64Array(last+2),raw=new Float64Array(last+2)
  return (l:Float32Array,r:Float32Array,center:number,gate:number)=>{
    const size=Math.min(last,l.length-last-1)
    if(size<first*2)return 0
    const a=clamp(center-Math.round(size*.5+last*.25),0,l.length-size-last-1)
    let energy=0
    for(let i=0;i<size;i++)energy+=l[a+i]!**2+r[a+i]!**2
    if(energy<size*gate*gate)return 0
    let running=0,best=0
    for(let tau=1;tau<=last+1;tau++) {
      let distance=0
      for(let i=a;i<a+size;i++)distance+=(l[i]!-l[i+tau]!)**2+(r[i]!-r[i+tau]!)**2
      raw[tau]=distance
      running+=distance
      diff[tau]=running>1e-18?tau*distance/running:1
      const t=tau-1
      if(t<first||diff[t]!>=diff[t-1]!||diff[t]!>diff[tau]!)continue
      if(!best||diff[t]!<diff[best]!)best=t
      if(diff[t]!<.13)break
    }
    if(!best||diff[best]!>.24)return 0
    const x=raw[best-1]!,y=raw[best]!,z=raw[best+1]!
    const d=(x-z)/(2*(x+z-2*y))
    const hz=rate/(best+(Number.isFinite(d)?d:0))
    return hz>=47&&hz<=1400?69+12*Math.log2(hz/440):0
  }
}

function median(values:number[]) {
  values.sort((a,b)=>a-b)
  return ((values[Math.floor(values.length/2)]??0)+(values[Math.floor((values.length-1)/2)]??0))/2
}

function segments(line:Float32Array,hop:number,total:number,attacks:number[]) {
  const notes:PitchBlock[]=[]
  const cut=new Set(attacks.map(a=>Math.round(a/hop)))
  const smooth=line.map((pitch,i)=>{
    const l=line[i-1],r=line[i+1]
    if(l&&r&&Math.abs(l-r)<.7)return pitch?median([l,pitch,r]):(l+r)/2
    return pitch
  })
  let i=0
  while(i<smooth.length) {
    if(!smooth[i]){i++;continue}
    let j=i+1,center=smooth[i]!
    while(smooth[j]) {
      if(j-i>=4&&cut.has(j))break
      const cur=smooth[j]!
      if(Math.abs(cur-center)>.64) {
        const next=smooth[j+1],next2=smooth[j+2]
        if(!next||Math.abs(cur-center)>1.75||next2&&Math.abs(center-(cur+next+next2)/3)>.7)break
      }
      center+=(cur-center)/Math.min(12,j-i+1)
      j++
    }
    if(j-i>=3) {
      const pitch=median(Array.from(smooth.subarray(i,j)))
      notes.push({start:i*hop,end:Math.min(total,j*hop),pitch,target:pitch})
    }
    i=j
  }
  return notes
}

export function* analyzePitch(wave:Wave):AudioJob<Analysis> {
  const {rate,left,right}=wave
  const stride=Math.max(1,Math.round(rate/8300))
  const count=Math.floor(left.length/stride)
  const l=new Float32Array(count),r=new Float32Array(count)
  let peak=0
  for(let j=0;j<count;j++) {
    let x=0,y=0
    for(let k=j*stride;k<(j+1)*stride;k++) {
      x+=left[k]!
      y+=right[k]!
    }
    l[j]=x/stride
    r[j]=y/stride
    peak=Math.max(peak,Math.abs(l[j]!),Math.abs(r[j]!))
    if(j%32768===0)yield .1*j/count
  }
  const hop=Math.max(1,Math.round(rate*.01))
  const line=new Float32Array(Math.ceil(left.length/hop))
  const read=tracker(rate/stride)
  for(let j=0;j<line.length;j++) {
    line[j]=read(l,r,Math.round((j+.5)*hop/stride),Math.max(1e-5,peak*.004))
    if(j%8===0)yield .1+.85*j/line.length
  }
  const attacks=onsetCuts(wave,.54,8192)
  return {blocks:segments(line,hop,left.length,attacks),line,hop,attacks}
}

export function targetPitch(note:PitchBlock,target:number) {
  return {...note,target:clamp(target,Math.max(0,note.pitch-12),Math.min(127,note.pitch+12))}
}
export function snapBlock(note:PitchBlock,root:number,scale:Scale,strength:number,transpose=0) {
  const source=note.pitch+transpose
  let best=0,error=Infinity
  for(let n=0;n<=127;n++)if(inScale(n,root,scale)&&Math.abs(source-n)<error) {
    best=n
    error=Math.abs(source-n)
  }
  return targetPitch(note,note.pitch+(best-source)*clamp(strength,0,1))
}
