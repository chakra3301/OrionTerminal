import { autoTimbre } from './ogunAuto'
import { scheduled, type SetValue } from './audioAutomation'
import { gain, smooth } from './audioNodes'
import { bend, type Motion } from './expression'
import type { Channel } from './model'
import { defaultOgun, ogunIndex, ogunUnits, type OgunParameter, type OgunPatch } from './ogun'
import { ogunCount, ogunCycles, ogunRoot, ogunTime } from './ogunSpectrum'

type Link={param:AudioParam;map:(v:number)=>number}
type Event={time:number;value:number;jump:boolean}
const pitch=(v:number)=>100*ogunUnits(1,v)
const fine=(v:number)=>ogunUnits(2,v)
const level=(v:number)=>v<=.5?(11**(2*v)-1)/10:1+(v-.5)*1.6
export const ogunFilters:BiquadFilterType[]=['allpass','lowpass','lowpass','lowpass','lowpass','highpass','highpass','bandpass','notch','peaking']
export const ogunHz=(v:number)=>20*1000**v

// Continuous pitch, gain and filter automation are shared across the channel.
// The timbre, voice count and envelope are sampled at the start of each note.
export class OgunStrip {
  readonly input:GainNode
  private readonly cents:ConstantSourceNode
  private readonly tuning:ConstantSourceNode
  private readonly freq:ConstantSourceNode
  private readonly q:ConstantSourceNode
  private readonly links=new Map<number,Link>()
  private readonly events=new Map<number,Event[]>()
  private values:number[]
  private closed=false

  constructor(private ctx:BaseAudioContext,c:Channel,target:AudioNode,_bpm:number) {
    this.values=(c.ogun??defaultOgun()).values.slice()
    this.input=gain(ctx,1)
    this.freq=ctx.createConstantSource()
    this.q=ctx.createConstantSource()
    this.cents=ctx.createConstantSource()
    this.tuning=ctx.createConstantSource()
    this.input.connect(target)
    const bind=(i:number,param:AudioParam,map:Link['map'])=>{
      this.links.set(i,{param,map})
      param.value=map(this.values[i]!)
    }
    bind(0,this.input.gain,level)
    bind(1,this.cents.offset,pitch)
    bind(2,this.tuning.offset,fine)
    bind(17,this.freq.offset,v=>Math.min(ctx.sampleRate*.49,ogunHz(v)))
    bind(18,this.q.offset,v=>.5+v*v*12)
    for(const source of [this.cents,this.tuning,this.freq,this.q])source.start()
  }
  trackFilter(f:BiquadFilterNode,src:AudioBufferSourceNode) {
    f.frequency.value=f.Q.value=0
    this.freq.connect(f.frequency)
    this.q.connect(f.Q)
    src.addEventListener('ended',()=>{
      if(!this.closed) {
        this.freq.disconnect(f.frequency)
        this.q.disconnect(f.Q)
      }
    },{once:true})
  }
  update(c:Channel,_bpm:number) {
    const next=(c.ogun??defaultOgun()).values
    for(const [i,link] of this.links)if(this.values[i]!==next[i]){
      smooth(link.param,link.map(next[i]!),false,this.ctx.currentTime)
    }
    this.values=next.slice()
    this.events.clear()
  }
  follow(src:AudioBufferSourceNode) {
    this.cents.connect(src.detune)
    this.tuning.connect(src.detune)
    src.addEventListener('ended',()=>{
      if(!this.closed) {
        this.cents.disconnect(src.detune)
        this.tuning.disconnect(src.detune)
      }
    },{once:true})
  }
  bindings(key:OgunParameter) {
    const i=ogunIndex(key),param=this.links.get(i)
    return {params:param?[param]:undefined,strike:!param||i===1||i===2?this.control(key,true):undefined}
  }
  control(key:OgunParameter,strike=false):SetValue {
    const i=ogunIndex(key),link=this.links.get(i)
    return (value,time,jump)=>{
      if(link&&!strike)scheduled(link.param,link.map(value),time,jump)
      if(!link||i===1||i===2) {
        const list=this.events.get(i)??[]
        if(list.length&&list[list.length-1]!.time>time)list.length=0
        if(list.length>=65536)throw new Error('Reduce Ogun automation density.')
        list.push({time,value,jump})
        this.events.set(i,list)
      }
    }
  }
  snapshot(time:number) {
    const values=this.values.slice()
    for(const [i,list] of this.events) {
      let lo=0,hi=list.length
      while(lo<hi) {
        const j=(lo+hi)>>>1
        if(list[j]!.time>time)hi=j
        else lo=j+1
      }
      const a=list[lo-1],b=list[lo]
      if(a)values[i]=!b||b.jump?a.value:a.value+(b.value-a.value)*(time-a.time)/(b.time-a.time)
    }
    return values
  }
  destroy() {
    if(this.closed)return
    this.closed=true
    for(const n of [this.cents,this.tuning,this.freq,this.q])n.stop()
    for(const n of [this.cents,this.tuning,this.input,this.freq,this.q])n.disconnect()
    this.events.clear()
  }
}

export function ogunChannel(c:Channel,time:number,strip?:OgunStrip) {
  const source=c.ogun??defaultOgun()
  const p=autoTimbre({...source,values:strip?.snapshot(time)??source.values})
  const e=p.envelope
  const release=e?.release??ogunTime(p.values[7]!)
  return {...c,ogun:p,attack:Math.max(c.attack,e?.attack??.001),release:Math.max(c.release,release),
    sampler:{...c.sampler,decay:e?.decay??ogunTime(p.values[6]!)*1.4,sustain:e?.sustain??.06}}
}

type Cache={entries:Map<string,AudioBuffer[]>;allocated:number}
const tables=new WeakMap<BaseAudioContext,Cache>()
const maps=new WeakMap<number[][],number>()
let serial=0
function buffers(ctx:BaseAudioContext,p:OgunPatch,hz:number) {
  let id=maps.get(p.maps)
  if(id===undefined)maps.set(p.maps,id=++serial)
  let cache=tables.get(ctx)
  if(!cache)tables.set(ctx,cache={entries:new Map(),allocated:0})
  // Quantize only the anti-alias mask. Exact pitch is set on each source.
  const top=ctx.sampleRate*.48/hz
  const limit=Math.min(ogunCount(p.richness),Math.floor(2**(Math.floor(4*Math.log2(top))/4)))
  const key=[id,p.richness,p.log,limit,...[3,4,5,8,9,10,11,15].map(i=>ogunUnits(i,p.values[i]!))].join(',')
  const saved=cache.entries.get(key)
  if(saved) {
    cache.entries.delete(key)
    cache.entries.set(key,saved)
    return saved
  }
  const out=ogunCycles(p,limit).map(samples=>{
    const audio=ctx.createBuffer(1,samples.length,ctx.sampleRate)
    audio.getChannelData(0).set(samples)
    return audio
  })
  const bytes=out[0]!.length*12
  // Offline contexts hold all scheduled sources until the export ends.
  if('startRendering' in ctx) {
    if((cache.allocated+=bytes)>160*1024*1024)throw new Error('Render a shorter range or reduce Ogun richness.')
  }
  while(cache.entries.size>=24)cache.entries.delete(cache.entries.keys().next().value!)
  cache.entries.set(key,out)
  return out
}

export function playOgun(ctx:BaseAudioContext,amp:AudioNode,c:Channel,hz:number,start:number,stop:number,
  elapsed:number,duration:number,played:number,motion?:Motion[],strip?:OgunStrip) {
  const p=c.ogun??defaultOgun()
  const v=(i:number)=>p.values[i]!
  const tune=pitch(v(1))+fine(v(2))
  const base=hz*ogunRoot(p.richness)
  const samples=buffers(ctx,p,base*2**(tune/1200))
  const voices=ogunUnits(12,v(12))
  let sink=amp
  const type=ogunUnits(19,v(19))
  const filters:BiquadFilterNode[]=[]
  const stages=[0,1,2,3,4,1,2,1,1,1][type]!
  for(let i=0;i<stages;i++) {
    const f=ctx.createBiquadFilter()
    filters.push(f)
    f.type=ogunFilters[type]!
    f.frequency.value=Math.min(ctx.sampleRate*.49,ogunHz(v(17)))
    f.Q.value=.5+12*v(18)**2
    f.gain.value=5
    f.connect(sink)
    sink=f
  }
  const out:AudioBufferSourceNode[]=[]
  const volume=(p.envelope?.level??1)*(strip?1:level(v(0)))/Math.sqrt(voices)
  const decay=ogunTime(v(6))
  const release=Math.min(stop,start+duration)
  const fade=Math.max(.001,Math.min(ogunTime(v(7)),stop-release))
  for(let part=0;part<voices;part++) {
    const side=voices>1?part/(voices-1)*2-1:0
    const detune=side*v(14)**2*38
    const rate=base*samples[0]!.duration*2**(detune/1200)
    let bus=sink
    if(side&&v(13)) {
      const pan=ctx.createStereoPanner()
      pan.pan.value=side*v(13)
      pan.connect(sink)
      bus=pan
    }
    for(let j=0;j<3;j++) {
      const src=ctx.createBufferSource(),gainNode=gain(ctx,0)
      src.buffer=samples[j]!
      src.loop=true
      src.playbackRate.value=rate
      if(strip)strip.follow(src)
      else src.detune.value=tune
      if(motion)bend(src,motion,start)
      src.connect(gainNode).connect(bus)
      const mix=(t:number)=>{
        const amount=Math.min(1,(elapsed+t-start)/decay)
        return volume*(j===0?1-amount:j===1?amount:0)
      }
      gainNode.gain.setValueAtTime(mix(start),start)
      const done=start+decay-elapsed
      if(done>start&&done<release)gainNode.gain.linearRampToValueAtTime(mix(done),done)
      gainNode.gain.linearRampToValueAtTime(mix(release),release)
      gainNode.gain.linearRampToValueAtTime(j===2?volume:0,release+fade)
      const phase=played*base*2**((tune+detune)/1200)+part*v(16)*.381966
      src.start(start,phase%1*src.buffer.duration)
      src.stop(stop)
      out.push(src)
    }
  }
  if(strip&&out[0])for(const f of filters)strip.trackFilter(f,out[0])
  return out
}
