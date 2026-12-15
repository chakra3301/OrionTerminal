import { clamp } from './model'
import { spectrumAnalyzer } from './waveDraw'
import { type Samples, type Wave } from './waveData'
import type { AudioJob } from './wavePitch'

export type SourceImage={left:Float32Array;right:Float32Array;bins:Uint8Array;rows:number}
export type SourceDisplay=SourceImage&{mode:'Stereo'|'Spectral';sample:string}
export function* imageOf(wave:Wave):AudioJob<SourceImage>{
  const length=wave.left.length
  const cols=clamp(Math.ceil(length/128),256,2048),rows=80
  const left=new Float32Array(cols),right=new Float32Array(cols),bins=new Uint8Array(cols*rows)
  const bin=Int16Array.from({length:rows+1},(_,y)=>Math.round(511*(1-y/rows)**2))
  const analyze=spectrumAnalyzer(wave)
  function peak(channel:Samples,a:number,b:number){
    let max=0
    for(let i=a;i<b;i++)max=Math.max(max,Math.abs(channel[i]!))
    return max
  }
  for(let x=0;x<cols;x++){
    if(x%32===0)yield x/cols
    const a=Math.floor(x*length/cols),b=Math.max(a+1,Math.floor((x+1)*length/cols))
    left[x]=peak(wave.left,a,b)
    right[x]=peak(wave.right,a,b)
    const levels=analyze(Math.floor((a+b)/2))
    for(let y=0;y<rows;y++){
      let high=-96
      for(let k=bin[y+1]!;k<=bin[y]!;k++)high=Math.max(high,levels[k]!)
      bins[x*rows+y]=clamp(Math.round((high+90)*255/90),0,255)
    }
  }
  return {left,right,bins,rows}
}
