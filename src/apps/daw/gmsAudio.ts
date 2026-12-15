import { gain, smooth } from './audioNodes'
import { scheduled, type SetValue } from './audioAutomation'
import { bend, type Motion } from './expression'
import { clamp, type Channel } from './model'
import { defaultGms, gmsAttack, gmsCoarse, gmsCutoff, gmsDecay, gmsIndex, gmsLevel, gmsOctave,
  gmsOutput, gmsPitch, gmsRelease, gmsVoices, type GmsParameter } from './gms'
import { GmsEffects } from './gmsEffects'
import { gmsNoise, gmsPeriodic } from './gmsTones'
import { channelBalance } from './levels'

type Point={time:number;value:number;jump:boolean}
type Link={node:AudioParam;map:(v:number)=>number}
type Source=OscillatorNode|AudioBufferSourceNode

// GMS has two independently automatable level controls. The filter follows
// each playing note in cents, which keeps keyboard tracking independent.
export class GmsStrip {
  readonly input:GainNode
  private readonly level:GainNode
  private readonly volume:GainNode
  private readonly pan:ReturnType<typeof channelBalance>
  private readonly effects:GmsEffects
  private readonly links=new Map<number,Link[]>()
  private readonly events=new Map<number,Point[]>()
  private readonly modulation=new Map<number,ConstantSourceNode>()
  private values:number[]
  private closed=false
  bpm:number
  constructor(private ctx:BaseAudioContext,ch:Channel,target:AudioNode,bpm:number) {
    this.bpm=bpm
    this.input=gain(ctx,1)
    this.volume=gain(ctx,1)
    this.level=gain(ctx,1)
    this.input.connect(this.level)
    this.effects=new GmsEffects(ctx,this.level,this.volume)
    this.pan=channelBalance(ctx,this.volume,0)
    this.pan.output.connect(target)
    this.values=(ch.gms??defaultGms()).values.slice()
    const bind=(i:number,node:AudioParam,map:Link['map'])=>{
      const controls=this.links.get(i)??[]
      controls.push({node,map})
      this.links.set(i,controls)
      node.value=map(this.values[i]!)
    }
    bind(0,this.volume.gain,gmsOutput)
    bind(8,this.level.gain,gmsLevel)
    bind(1,this.pan.params[0]!,v=>2-2*v)
    bind(1,this.pan.params[1]!,v=>2*v)
    const signal=(i:number,map:Link['map'])=>{
      const n=ctx.createConstantSource()
      bind(i,n.offset,map)
      this.modulation.set(i,n)
      n.start()
    }
    signal(2,v=>gmsPitch(v)*100)
    signal(44,v=>gmsOctave(v)*1200)
    signal(12,v=>1200*Math.log2(gmsCutoff(v)/440))
    signal(13,v=>-3+v*16)
    for(const i of [55,57,59]){
      signal(i,v=>gmsCoarse(v)*100)
      signal(i+1,v=>(v-.5)*100)
    }
    this.effects.update(this.values,bpm)
  }
  attach(source:Source,node:AudioParam,...indices:number[]) {
    for(const i of indices)this.modulation.get(i)!.connect(node)
    source.addEventListener('ended',()=>{
      if(!this.closed)for(const i of indices)this.modulation.get(i)!.disconnect(node)
    },{once:true})
  }
  update(ch:Channel,bpm:number) {
    const next=(ch.gms??defaultGms()).values
    for(const [i,links] of this.links)if(this.values[i]!==next[i]){
      for(const {node,map} of links)smooth(node,map(next[i]!),false,this.ctx.currentTime)
    }
    this.bpm=bpm
    this.values=next.slice()
    this.effects.update(next,bpm)
    this.events.clear()
  }
  bindings(key:GmsParameter) {
    const links=this.links.get(gmsIndex(key))
    return links?{params:links.map(({node,map})=>({param:node,map}))}:{strike:this.control(key)}
  }
  control(key:GmsParameter):SetValue {
    const index=gmsIndex(key)
    return (value,time,jump)=>{
      const links=this.links.get(index)
      if(links){
        for(const {node,map} of links)scheduled(node,map(value),time,jump)
        return
      }
      const list=this.events.get(index)??[]
      if(list.length&&list.at(-1)!.time>time)list.length=0
      if(list.length>=65536)throw new Error('Reduce the GMS automation density.')
      list.push({value,time,jump})
      this.events.set(index,list)
    }
  }
  snapshot(time:number) {
    const values=this.values.slice()
    for(const [index,list] of this.events){
      let lo=0,hi=list.length
      while(lo<hi){
        const mid=(lo+hi)>>>1
        if(list[mid]!.time>time)hi=mid
        else lo=mid+1
      }
      const a=list[lo-1],b=list[lo]
      if(a)values[index]=!b||b.jump?a.value:a.value+(b.value-a.value)*(time-a.time)/(b.time-a.time)
    }
    return values
  }
  destroy() {
    if(this.closed)return
    this.closed=true
    this.effects.reset()
    for(const src of this.modulation.values()){src.stop();src.disconnect()}
    for(const node of [this.input,this.level,this.volume,this.pan.output])node.disconnect()
    this.events.clear()
  }
}

export function gmsChannel(c:Channel,time:number,strip?:GmsStrip) {
  const source=c.gms??defaultGms()
  const gms={...source,values:strip?.snapshot(time)??source.values}
  // The voice host handles live release and a short safety fade. A second
  // gain stage below supplies the native curved envelope within this span.
  return {...c,gms,release:Math.max(c.release,6*gmsRelease(gms.values[7]!))}
}

export function gmsEnvelope(values:number[],t:number){
  const attack=gmsAttack(values[4]!)
  if(t<attack)return (Math.max(t,0)/attack)**2
  const sustain=values[6]!
  return (sustain+(1-sustain)*Math.exp((attack-t)/(2*gmsDecay(values[5]!))))**2
}

const depths=[9200,14,1500,2100]
function modulator(ctx:BaseAudioContext,v:(i:number)=>number,start:number,stop:number,elapsed:number,
  bpm:number,out:Source[]) {
  const sends=new Map<number,GainNode>()
  const channel=(i:number)=>{
    const index=Math.round(v(i)*3)
    let node=sends.get(index)
    if(!node){node=gain(ctx,depths[index]!);sends.set(index,node)}
    return node
  }
  for(const bank of [0,1]){
    const amount=v(16+bank)*(v(18+bank)>.5?-1:1)
    if(amount){
      const src=ctx.createConstantSource()
      const attack=gmsAttack(v(20+bank)),decay=gmsDecay(v(22+bank))
      const peak=start+Math.max(0,attack-elapsed)
      src.offset.setValueAtTime(amount*(elapsed<attack?elapsed/attack:Math.exp((attack-elapsed)/decay)),start)
      if(peak>start)src.offset.linearRampToValueAtTime(amount,peak)
      src.offset.setTargetAtTime(0,peak,decay)
      src.connect(channel(24+bank))
      src.start(start);src.stop(stop)
      // This modulator is not an audible source. Its stop is nevertheless
      // tied to the note end so a long gate cannot outlive a stopped voice.
      out[0]?.addEventListener('ended',()=>src.stop(),{once:true})
    }
    const level=v(28+bank)*(v(30+bank)>.5?-1:1)
    if(!level)continue
    const shape=Math.round(v(32+bank)*3)
    const osc=ctx.createOscillator()
    const rate=v(34+bank),sync=Math.round(v(36+bank)*2)
    const hz=sync?bpm/60*2**(Math.round(rate*6)-3)/(sync===2?4:1):.12*200**rate
    const wave=['Sine','Triangle','Saw','Square'][shape]!
    const phase=hz*(v(26+bank)>.5?elapsed:start)
    osc.frequency.value=hz
    osc.setPeriodicWave(gmsPeriodic(ctx,wave,phase,0))
    osc.connect(gain(ctx,level*(shape?.5:1))).connect(channel(38+bank))
    osc.start(start);osc.stop(stop)
    out.push(osc)
  }
  return sends
}

export function playGms(ctx:BaseAudioContext,amp:AudioNode,c:Channel,hz:number,start:number,stop:number,
  elapsed:number,duration:number,played:number,motion?:Motion[],strip?:GmsStrip) {
  const p=c.gms??defaultGms()
  const v=(i:number)=>p.values[i]!
  const out:Source[]=[]
  const voices=gmsVoices(v(41))
  const length=Math.max(0,Math.min(stop-start,duration))
  const tail=gmsRelease(v(7))
  const level=strip?1:gmsLevel(v(8))*gmsOutput(v(0))
  const envelope=gain(ctx,0)
  const mix=(t:number)=>level*gmsEnvelope(p.values,t+elapsed)
  envelope.gain.setValueAtTime(mix(0),start)
  const attack=Math.max(0,gmsAttack(v(4))-elapsed)
  if(attack>0)for(let i=1;i<=8;i++){
    const t=i*Math.min(length,attack)/8
    envelope.gain.linearRampToValueAtTime(mix(t),start+t)
  }
  if(attack<length){
    const decay=Math.min(length-attack,8*gmsDecay(v(5)))
    for(let i=1;i<=16;i++){
      const t=attack+decay*(i/16)**2
      envelope.gain.linearRampToValueAtTime(mix(t),start+t)
    }
  }
  envelope.gain.setValueAtTime(mix(length),start+length)
  envelope.gain.setTargetAtTime(0,start+length,tail)
  if(!strip&&v(1)!==.5){
    const pan=channelBalance(ctx,envelope,0)
    pan.params[0]!.value=2*(1-v(1))
    pan.params[1]!.value=2*v(1)
    pan.output.connect(amp)
  } else envelope.connect(amp)

  const filter=ctx.createBiquadFilter()
  filter.type=(['lowpass','bandpass','highpass'] as const)[Math.round(2*v(15))]!
  filter.frequency.value=440*(v(14)>.5?hz/440:1)
  filter.Q.value=0
  const attenuation=gain(ctx,1/(1+6.5*v(13)))
  filter.connect(attenuation).connect(envelope)
  if(!strip){
    filter.detune.value=1200*Math.log2(gmsCutoff(v(12))/440)
    filter.Q.value=filter.type==='bandpass'?.5+9*v(13):-3+16*v(13)
  }
  const mode=Math.round(v(51)*4)==1?1:v(51)>=.375?2:0
  const sync=mode===0?v(50):0
  const first=(1-v(48)**2)*(1-v(49)**2)
  const second=v(48)**2*(1-v(49)**2)*(v(47)>.5?-1:1)
  const mix3=[first,second,v(49)**2]
  const noise=v(45)**2
  const cents=(gmsPitch(v(2))+12*gmsOctave(v(44)))*100
  const pitch=(i:number)=>gmsCoarse(v(i))*100+100*(v(i+1)-.5)
  const oscillators:OscillatorNode[]=[]
  for(let voice=0;voice<voices;voice++){
    const side=voices===1?0:2*voice/(voices-1)-1
    const detune=side*96*v(42)**2
    let bus:AudioNode=filter
    if(side&&v(43)||v(40)>.5){
      const pan=ctx.createStereoPanner()
      pan.pan.value=clamp(side*v(43)+(v(40)>.5?.15*(voice%2?1:-1):0),-1,1)
      pan.connect(filter)
      bus=pan
    }
    const osc:(OscillatorNode|undefined)[]=[]
    const phase=voice*v(52)*.618034
    for(let i=0;i<3;i++){
      const amount=mix3[i]!*(1-noise)
      if(!amount&&!(i===1&&mode&&v(50)))continue
      const j=55+2*i
      const src=ctx.createOscillator()
      const tone=pitch(j)
      const initial=played*hz*2**((cents+tone+detune)/1200)
      const offset=i===1?v(46)+(v(53)>.5?0:start*.73):0
      src.setPeriodicWave(gmsPeriodic(ctx,p.waves[i]!,phase+initial+offset,i===0?sync:0))
      src.frequency.value=hz
      src.detune.value=detune
      if(strip)strip.attach(src,src.detune,2,44,j,j+1)
      else src.detune.value+=cents+tone
      if(motion)bend(src,motion,start)
      osc[i]=src
      out.push(src)
      oscillators.push(src)
    }
    for(const [i,src] of osc.entries())if(src){
      const amp=gain(ctx,mix3[i]!*(1-noise)/Math.sqrt(voices))
      const other=osc[1]
      if(!i&&other&&mode&&v(50)){
        const depth=v(50)
        if(mode===1)other.connect(gain(ctx,depth**2*hz*5)).connect(src.frequency)
        else {
          const ring=gain(ctx,1-depth)
          other.connect(gain(ctx,depth)).connect(ring.gain)
          src.connect(ring).connect(amp)
        }
      }
      if(i||!other||mode!==2||!v(50))src.connect(amp)
      amp.connect(bus)
      src.start(start);src.stop(stop)
    }
  }
  if(noise||!out.length){
    const src=ctx.createBufferSource()
    src.buffer=gmsNoise(ctx)
    src.loop=true
    src.connect(gain(ctx,noise)).connect(filter)
    src.start(start,played%1);src.stop(stop)
    out.push(src)
  }
  if(strip){
    strip.attach(out[0]!,filter.detune,12)
    strip.attach(out[0]!,filter.Q,13)
  }
  const mods=modulator(ctx,v,start,stop,elapsed,strip?.bpm??120,out)
  mods.get(0)?.connect(filter.detune)
  mods.get(1)?.connect(filter.Q)
  for(const osc of oscillators){
    mods.get(2)?.connect(osc.detune)
    mods.get(3)?.connect(osc.detune)
  }
  return out
}
