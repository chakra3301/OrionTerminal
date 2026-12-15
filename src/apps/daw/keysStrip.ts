import { gain, smooth } from './audioNodes'
import { scheduled, type SetValue } from './audioAutomation'
import { clamp, type Channel } from './model'
import { defaultKeys, keysIndex, type KeysParameter } from './keysSettings'

type Link={param:AudioParam;map:(v:number)=>number}
type Point={time:number;value:number;jump:boolean}
export const keysLfo=(x:number)=>.125*100**x
export const keysRelease=(x:number)=>.026*195**x
export const keysDecay=(x:number)=>x<=0?Infinity:.28*90**x

export class KeysStrip {
  readonly input:GainNode
  private readonly pitch:ConstantSourceNode
  private readonly osc:OscillatorNode
  private readonly links=new Map<number,Link[]>()
  private readonly events=new Map<number,Point[]>()
  private readonly nodes:AudioNode[]=[]
  private values:number[]

  constructor(private ctx:BaseAudioContext,c:Channel,target:AudioNode){
    this.values=(c.piano??defaultKeys()).values.slice()
    const node=<T extends AudioNode>(n:T)=>{this.nodes.push(n);return n}
    const amp=(v=1)=>node(gain(ctx,v))
    const bind=(index:number,param:AudioParam,map:Link['map'])=>{
      const links=this.links.get(index)??[]
      links.push({param,map})
      this.links.set(index,links)
      param.value=map(this.values[index]!)
    }

    this.pitch=node(ctx.createConstantSource())
    bind(8,this.pitch.offset,x=>200*x-100)
    this.pitch.start()
    this.input=amp()
    this.input.channelCount=2
    this.input.channelCountMode='explicit'
    const bright=node(ctx.createBiquadFilter())
    bright.type='highshelf'
    bright.frequency.value=3100
    bind(11,bright.gain,x=>24*x-12)
    const sum=amp(),dry=amp(),saturated=amp()
    this.input.connect(bright).connect(dry).connect(sum)
    const drive=node(ctx.createWaveShaper())
    const curve=Float32Array.from({length:4097},(_,i)=>.72*Math.tanh((i/2048-1)*3.6))
    drive.curve=curve
    bright.connect(drive).connect(saturated).connect(sum)
    bind(14,dry.gain,x=>1-x)
    bind(14,saturated.gain,x=>x)

    const splitter=node(ctx.createChannelSplitter(2)),merger=node(ctx.createChannelMerger(2))
    sum.connect(splitter)
    this.osc=node(ctx.createOscillator())
    bind(13,this.osc.frequency,keysLfo)
    this.osc.start()
    for(let i=0;i<2;i++) {
      const level=amp(),mod=amp()
      splitter.connect(level,i).connect(merger,0,i)
      this.osc.connect(mod).connect(level.gain)
      // Left of center the LFOs are out of phase. Right of center both sides pulse together.
      bind(12,level.gain,x=>1-.5*Math.max(0,x*2-1))
      bind(12,mod.gain,x=>x<.5?(i?1:-1)*(.5-x)*2:x-.5)
      const air=amp(),early=node(ctx.createDelay(.05))
      early.delayTime.value=i?.0173:.0118
      splitter.connect(early,1-i).connect(air).connect(merger,0,i)
      bind(7,air.gain,x=>Math.max(0,x-.5)*.44)
    }
    merger.connect(target)
  }

  tune(s:OscillatorNode|AudioBufferSourceNode){
    this.pitch.connect(s.detune)
    s.addEventListener('ended',()=>{
      if(this.nodes.length)this.pitch.disconnect(s.detune)
    },{once:true})
  }

  update(c:Channel){
    const values=(c.piano??defaultKeys()).values
    for(let i=0;i<values.length;i++) {
      if(values[i]===this.values[i])continue
      for(const link of this.links.get(i)??[])smooth(link.param,link.map(values[i]!),false,this.ctx.currentTime)
      this.events.delete(i)
      this.values[i]=values[i]!
    }
  }

  bindings(key:KeysParameter) {
    const i=keysIndex(key)
    return {params:this.links.get(i),strike:[8,11,12,13,14].includes(i)?undefined:this.control(key,true)}
  }
  control(key:KeysParameter,strike=false):SetValue {
    const i=keysIndex(key)
    return (value,time,jump)=>{
      if(!strike)for(const link of this.links.get(i)??[])scheduled(link.param,link.map(value),time,jump)
      if([8,11,12,13,14].includes(i))return
      const points=this.events.get(i)??[]
      if(points.length&&points[points.length-1]!.time>time)points.length=0
      if(points.length>=65536)points.splice(0,32768)
      points.push({time,value,jump})
      this.events.set(i,points)
    }
  }

  at(time:number){
    const values=this.values.slice()
    for(const [i,points] of this.events) {
      let lo=0,hi=points.length
      while(lo<hi){
        const m=(lo+hi)>>>1
        if(points[m]!.time<=time)lo=m+1
        else hi=m
      }
      const a=points[lo-1],b=points[lo]
      if(a)values[i]=!b||b.jump?a.value:a.value+(b.value-a.value)*clamp((time-a.time)/(b.time-a.time),0,1)
    }
    return values
  }

  destroy(){
    this.pitch.stop()
    this.osc.stop()
    for(const n of this.nodes)n.disconnect()
    this.nodes.length=0
    this.events.clear()
  }
}
