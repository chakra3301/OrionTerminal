import type { DawAudio } from './audio'
import { stereoFrame } from './waveFft'
import type { Wave } from './waveData'
import { vizClamp } from './visualizer'

const size=2048
const bands=128
export type VisualSignal={bands:Float32Array;wave:Float32Array;side:Float32Array;level:number;bass:number;high:number;peak:number}
const blank=():VisualSignal=>({bands:new Float32Array(bands),wave:new Float32Array(512),side:new Float32Array(512),level:0,bass:0,high:0,peak:0})
export const silence=blank()

// Live meters and offline frames use the same log-spaced, phase-safe
// stereo spectrum. Time constants stay in seconds when video FPS changes.
export class VisualMeter {
  readonly state=blank()
  private fft=stereoFrame(size)
  private last=-1
  read(data:Wave,center:number,seconds:number){
    const f=this.fft.analyze(data,center),s=this.state
    const reset=seconds<this.last||seconds-this.last>.5||this.last<0
    const dt=reset?1:Math.max(0,seconds-this.last)
    this.last=seconds
    const decay=reset?0:Math.exp(-dt*11)
    const near=(old:number,n:number)=>Math.max(n,old*decay+n*(1-decay))
    let low=0,high=0
    for(let i=0;i<bands;i++){
      const hz=28*670**(i/bands)
      const k=hz*size/data.rate,start=Math.floor(k),w=k-start
      let power=(f[start]??0)*(1-w)+(f[start+1]??0)*w
      const stop=Math.min(f.length,Math.ceil(k*670**(1/bands)))
      for(let n=start+1;n<stop;n++)power=Math.max(power,f[n]!)
      const compressed=vizClamp(1+Math.log10(Math.max(1e-10,power))/6.2)
      s.bands[i]=near(s.bands[i]!,compressed)
      if(hz<175)low=Math.max(low,power)
      if(hz>2200)high=Math.max(high,power)
    }
    let peak=0,power=0
    for(let i=0;i<s.wave.length;i++){
      const at=center+2*i-s.wave.length
      const l=data.left[at]??0,r=data.right[at]??0
      s.wave[i]=(l+r)/2
      s.side[i]=(l-r)/2
      peak=Math.max(peak,Math.abs(l),Math.abs(r))
      power+=l*l+r*r
    }
    s.bass=near(s.bass,vizClamp(Math.sqrt(low)*2.4))
    s.high=near(s.high,vizClamp(Math.sqrt(high)*7))
    s.level=near(s.level,vizClamp(Math.sqrt(power/(2*s.wave.length))*2))
    s.peak=near(s.peak,vizClamp(peak))
    return s
  }
}

export class LiveSpectrum{
  private taps=new Map<number,{input:GainNode;split:ChannelSplitterNode;meter:VisualMeter;nodes:AnalyserNode[];data:Wave}>()
  constructor(private audio:DawAudio,private insert:number,private slot:number){}
  private release(key:number){
    const t=this.taps.get(key)
    if(!t)return
    this.taps.delete(key)
    try{t.input.disconnect(t.split)}catch{/* mixer already disposed */}
    t.split.disconnect()
    for(const node of t.nodes)node.disconnect()
  }
  read(keys:Set<number>,seconds:number){
    const output=new Map<number,VisualSignal>()
    for(const i of this.taps.keys())if(!keys.has(i))this.release(i)
    for(const key of keys){
      const input=key>0?this.audio.tap(key):this.audio.tap(this.insert,this.slot)??this.audio.tap(this.insert)
      let t=this.taps.get(key)
      if(t?.input!==input){this.release(key);t=undefined}
      if(!input||this.taps.size>=16&&!t)continue
      if(!t){
        const ctx=input.context
        const split=ctx.createChannelSplitter(2)
        const nodes=[0,1].map(i=>{
          const analyzer=ctx.createAnalyser()
          analyzer.fftSize=size
          split.connect(analyzer,i)
          return analyzer
        })
        input.connect(split)
        t={input,split,nodes,meter:new VisualMeter(),data:{rate:ctx.sampleRate,left:new Float32Array(size),right:new Float32Array(size)}}
        this.taps.set(key,t)
      }
      t.nodes[0]!.getFloatTimeDomainData(t.data.left)
      t.nodes[1]!.getFloatTimeDomainData(t.data.right)
      output.set(key,t.meter.read(t.data,size/2,seconds))
    }
    return output
  }
  destroy(){for(const key of this.taps.keys())this.release(key)}
}
