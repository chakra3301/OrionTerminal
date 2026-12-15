import { afterStep, segment, type Curve } from './curve'
import { clamp } from './model'
import { allFrames, type Samples, type Span, type Wave } from './waveData'
import type { AudioJob } from './wavePitch'

// Use a fixed timebase for copying shapes between selections of any length.
export const units=9600
export const labels={level:'Volume',pan:'Pan',width:'Stereo separation',scratch:'Scratch',mix:'Mix'}
export type Lane=keyof typeof labels
export type Envelopes=Partial<Record<Lane,Curve>>
export const defaultAt=(lane:Lane,x:number)=>lane==='scratch'?x:lane==='mix'?0:.5
export const straight=(lane:Lane):Curve=>[0,1].map(x=>({step:x*units,value:defaultAt(lane,x)}))
export const presets={
  level:['Fade in','Fade out','Duck','Gate','Tremolo'],
  pan:['Left to right','Right to left','Auto-pan'],
  width:['Mono','Open up','Wide to mono'],
  scratch:['Reverse','Stop','Stutter','Backspin'],
  mix:['Blend','Crossfade','Return'],
}
export function preset(name:string):Curve {
  const line=(...values:number[]):Curve=>values.map((value,i)=>({step:units*i/(values.length-1),value}))
  const smooth=(...values:number[]):Curve=>line(...values).map(p=>({...p,shape:'smooth'}))
  switch(name){
    case 'Fade in':return smooth(0,.5)
    case 'Fade out':return smooth(.5,0)
    case 'Duck':return smooth(.5,.08,.34,.5,.5)
    case 'Gate':return line(.5,0,.5,0,.5,0,.5,0,0).map(p=>({...p,shape:'hold'}))
    case 'Tremolo':return smooth(.5,.05,.5,.05,.5,.05,.5,.05,.5)
    case 'Left to right':return line(1,0)
    case 'Right to left':return line(0,1)
    case 'Auto-pan':return smooth(.5,1,0,1,0,1,0,1,.5)
    case 'Mono':return line(1,1)
    case 'Open up':return smooth(1,.25)
    case 'Wide to mono':return smooth(0,1)
    case 'Reverse':return line(1,0)
    case 'Stop':return [{step:0,value:0,shape:'curve',tension:.24},{step:units,value:.31}]
    case 'Stutter':return smooth(0,.3,.13,.3,.13,.43,.26,.6,1)
    case 'Backspin':return smooth(0,.5,.32,.66,.17)
    case 'Blend':return line(.5,.5)
    case 'Crossfade':return line(0,1)
    case 'Return':return smooth(0,1,0)
    default:return []
  }
}

// Sorted reads avoid one binary search per frame and lane on long samples.
function read(points:Curve|undefined,start:number) {
  if(!points?.length)return
  let i=afterStep(points,start)
  return (at:number)=>{
    while(points[i]&&points[i]!.step<=at)i++
    if(!i)return points[0]!.value
    const left=points[i-1]!,right=points[i]
    if(!right)return left.value
    return left.value+(right.value-left.value)*segment(left,(at-left.step)/(right.step-left.step))
  }
}
function interpolate(data:Samples,f:number) {
  const i=Math.floor(f),x=f-i
  const y1=data[i]!
  if(x===0)return y1
  const y0=data[i-1]??y1,y2=data[i+1]??y1,y3=data[i+2]??y2
  return y1+.5*x*((y2-y0)+x*((2*y0-5*y1+4*y2-y3)+x*(3*(y1-y2)+y3-y0)))
}

export function* bakeEnvelopes(source:Wave,lanes:Envelopes,reference?:Wave,[a,b]=allFrames(source)):AudioJob<Wave> {
  const length=source.left.length-1
  if(a<0||b>length+1||b<=a)throw new Error('Select a valid audio range.')
  if(lanes.mix?.length&&(!reference||reference.left.length<=length||reference.rate!==source.rate))
    throw new Error('The mix source must cover the selected audio at the same sample rate.')
  const left=new Float32Array(b-a),right=new Float32Array(b-a)
  const factor=units/Math.max(1,length)
  const at=a*factor
  const level=read(lanes.level,at),pan=read(lanes.pan,at),width=read(lanes.width,at)
  const mix=read(lanes.mix,at),scratch=read(lanes.scratch,at)
  for(let i=a;i<b;i++) {
    if((i&8191)===0)yield (i-a)/(b-a)
    const t=i===length&&length?units:i*factor
    const input=scratch?clamp(scratch(t)*length,0,length):i
    let l=scratch?interpolate(source.left,input):source.left[i]!
    let r=scratch?interpolate(source.right,input):source.right[i]!
    if(width){
      const mid=(l+r)/2,side=(l-r)*(1-width(t))
      l=mid+side
      r=mid-side
    }
    const gain=level?2*level(t):1
    const position=pan?pan(t)*2-1:0
    l*=gain*(1+Math.min(0,position))
    r*=gain*(1-Math.max(0,position))
    if(mix&&reference){
      const value=mix(t)
      l+=(reference.left[i]!-l)*value
      r+=(reference.right[i]!-r)*value
    }
    left[i-a]=l
    right[i-a]=r
  }
  return {left,right,rate:source.rate}
}

type Channel='left'|'right'
export type SamplePoint={i:number;y:number}
export function pencilSample(view:Span,width:number,height:number,ch:Channel,x:number,y:number):SamplePoint {
  const [a,b]=view
  const i=clamp(Math.round(a+x/width*(b-a)),a,b-1)
  return {i,y:clamp(((ch==='left'?.5:1.5)-2*y/height)/.48,-1,1)}
}

export function drawSamples(data:Samples,a:SamplePoint,b:SamplePoint) {
  const sign=a.i>b.i?-1:1
  for(let i=a.i;i!==b.i;i+=sign)data[i]=a.y+(b.y-a.y)*(i-a.i)/(b.i-a.i)
  data[b.i]=b.y
}
