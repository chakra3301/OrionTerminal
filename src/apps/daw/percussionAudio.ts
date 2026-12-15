import { type SetValue } from './audioAutomation'
import { clamp, type Channel } from './model'
import { panPair } from './levels'
import { defaultPercussion, isPercussion, percussionIndex, type PercussionParameter } from './percussion'
import { synthesizePercussion } from './percussionVoice'

type Point={time:number;value:number;jump:boolean}
type Bank={bytes:number;buffers:Map<string,AudioBuffer>}
const cache=new WeakMap<BaseAudioContext,Bank>()
const limit=16*1024*1024

// Hit-based engines sample their settings at each attack. A scheduled
// automation curve is interpolated in control space, independently per pad.
export class PercussionStrip {
  readonly input:GainNode
  private events=new Map<number,Point[]>()
  constructor(ctx:BaseAudioContext,_ch:Channel,target:AudioNode,_bpm?:number){
    this.input=ctx.createGain()
    this.input.connect(target)
  }
  update(_ch:Channel,_bpm?:number){this.events.clear()}
  control(key:PercussionParameter):SetValue {
    const index=percussionIndex(key)
    return (value,time,jump)=>{
      const list=this.events.get(index)??[]
      if(list.length&&list.at(-1)!.time>time)list.length=0
      if(list.length>=65536)throw new Error('Reduce percussion automation density.')
      list.push({time,value,jump})
      this.events.set(index,list)
    }
  }
  snapshot(slot:number,values:number[],time:number){
    if(!this.events.size)return values
    return values.map((v,i)=>{
      const list=this.events.get(slot*64+i)
      if(!list)return v
      let lo=0,hi=list.length
      while(lo<hi) {
        const m=(lo+hi)>>>1
        if(list[m]!.time>time)hi=m
        else lo=m+1
      }
      const a=list[lo-1],b=list[lo]
      if(!a)return v
      return !b||b.jump?a.value:a.value+(b.value-a.value)*(time-a.time)/(b.time-a.time)
    })
  }
  destroy(){this.input.disconnect();this.events.clear()}
}

export function preparePercussion(ctx:BaseAudioContext,ch:Channel,pitch:number,velocity:number,start:number,
  strip?:PercussionStrip,duration=2) {
  if(!isPercussion(ch.voice))return
  const p=ch.percussion??defaultPercussion(ch.voice)
  const slot=p.pads?p.pads.findIndex(a=>a.key===pitch):0
  const index=slot
  if(p.kind==='drumaxx'&&slot<0)return
  const pad=p.pads?.[index]
  if(p.pads&&(!pad||pad.mute||!pad.solo&&p.pads.some(a=>a.solo)))return
  const source=pad?.values??p.values
  let values=strip?.snapshot(index,source,start)??source
  if(p.kind==='drumsynth'&&values[37]){
    const target=Math.round(values[34]!*119)
    const morph=p.pads?.[target]?.values
    if(target!==index&&morph){
      const mix=values[37]!
      const next=strip?.snapshot(target,morph,start)??morph
      values=values.map((v,i)=>i<34?v+(next[i]!-v)*mix:v)
    }
  }
  const pan=pad?.pan!==undefined?2*pad.pan-1:p.kind==='drumsynth'?2*values[1]!-1:0
  const level=p.kind==='drumaxx'?(p.values[1]!*2)*(pad?.level??.5)*.4:1
  const speed=2**(clamp(ch.tune+(ch.sampler?.fine??0)/100,-48,48)/12)
  const gate=p.kind!=='bassdrum'?clamp(duration*speed,.001,4):4
  const hit=clamp(Math.round(velocity*128),1,128)/128
  const key=[p.kind,p.kind==='fruitkick'?pitch:0,pan,level,hit,Math.round(gate*1000),p.noise,...values].join(':')
  const bank=cache.get(ctx)??{bytes:0,buffers:new Map<string,AudioBuffer>()}
  let buffer=bank.buffers.get(key)
  if(!buffer){
    const rate=Math.min(48000,ctx.sampleRate)
    const data=synthesizePercussion(p.kind,values,rate,hit,gate,p.noise,pitch)
    const pair=pan?panPair(pan):[1]
    buffer=ctx.createBuffer(pair.length,data.length,rate)
    pair.forEach((weight,i)=>{
      const samples=buffer!.getChannelData(i)
      for(let j=0;j<data.length;j++)samples[j]=data[j]!*level*weight
    })
    bank.bytes+=4*data.length*pair.length
    while(bank.buffers.size&&(bank.bytes>limit||bank.buffers.size>=192)){
      const id=bank.buffers.keys().next().value!
      const prev=bank.buffers.get(id)!
      bank.bytes-=4*prev.length*prev.numberOfChannels
      bank.buffers.delete(id)
    }
    cache.set(ctx,bank)
  } else bank.buffers.delete(key)
  bank.buffers.set(key,buffer)
  return {buffer,speed}
}
