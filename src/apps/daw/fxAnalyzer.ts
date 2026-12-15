import type { Processor } from './fxAudio'
import type { Effect } from './model'

type Source={rate:number; samples:(left:Float32Array<ArrayBuffer>,right:Float32Array<ArrayBuffer>)=>void}
// Keep the meter attached to its own slot before downstream inserts, sends
// and faders. No global mixer index, so concurrent projects cannot collide.
const sources=new WeakMap<Effect,Source>()
export const analyzerSource=(fx:Effect)=>sources.get(fx)
export const analyzerSize=4096
export function analyze(ctx:BaseAudioContext,input:AudioNode,output:AudioNode,dry:AudioNode):Processor{
  input.connect(dry)
  input.connect(output)
  if(!('resume' in ctx)||'startRendering' in ctx)return {update(){}}
  const split=ctx.createChannelSplitter(2)
  input.connect(split)
  const side=(index:number)=>{
    const tap=ctx.createAnalyser()
    tap.fftSize=analyzerSize
    split.connect(tap,index)
    return tap
  }
  const left=side(0),right=side(1)
  const source:Source={rate:ctx.sampleRate,samples:(x,y)=>{
    left.getFloatTimeDomainData(x)
    right.getFloatTimeDomainData(y)
  }}
  let current:Effect|undefined
  function release(){
    if(current&&sources.get(current)===source)sources.delete(current)
    current=undefined
  }
  return {update(){},watch(fx){
    if(current!==fx){release();current=fx;sources.set(fx,source)}
  },dispose(){release();split.disconnect()}}
}

// Radix-two spectrum, shared by the stereo and scrolling displays. Switch
// between a rectangular and Hann window with coherent gain correction.
export function spectrum(n=analyzerSize){
  const tau=2*Math.PI
  const cos=Float64Array.from({length:n},(_,i)=>Math.cos(i*tau/n))
  const sin=Float64Array.from({length:n},(_,i)=>-Math.sin(i*tau/n))
  const rev=Uint32Array.from({length:n},(_,i)=>{
    let b=0
    for(let j=1;j<n;j*=2){b=b*2+(i&1);i>>=1}
    return b
  })
  const re=new Float64Array(n),im=new Float64Array(n)
  return (x:Float32Array,out:Float32Array,hann:boolean)=>{
    for(let i=0;i<n;i++){
      const j=rev[i]!
      re[i]=x[j]!*(hann?1-cos[j]!:1)
      im[i]=0
    }
    for(let stride=1;stride<n;stride*=2){
      for(let i=0;i<n;i+=2*stride){
        for(let k=0;k<stride;k++){
          const j=i+k,q=j+stride,t=k*n/(2*stride)
          const u=cos[t]!*re[q]! - sin[t]!*im[q]!
          const v=cos[t]!*im[q]! + sin[t]!*re[q]!
          re[q]=re[j]! - u; im[q]=im[j]! - v
          re[j]=re[j]! + u; im[j]=im[j]! + v
        }
      }
    }
    for(let i=0;i<out.length;i++)out[i]=Math.hypot(re[i]!,im[i]!)*(i?2:1)/n
  }
}
