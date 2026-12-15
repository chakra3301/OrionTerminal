import { gain, smooth } from './audioNodes'
import { scheduled, type SetValue } from './audioAutomation'
import { bend, type Motion } from './expression'
import { clamp, type Channel } from './model'
import { defaultPhrase, defaultTransistor, transistorIndex, transistorTone, type BassPhrase, type TransistorParameter } from './transistor'
import { connect, transistorEffects } from './transistorEffects'

type Link={param:AudioParam;map:(x:number)=>number}
type Point={value:number;time:number;jump:boolean}
const get=(ch:Channel)=>ch.transistor??defaultTransistor()
export const bassPitch=(normalized:number)=>24*(normalized-.5)
export const bassCutoff=(x:number,engine=1)=>engine===1?20*130**x:engine===2?51*39**x:34*80**x
const inputPitch=(x:number)=>bassPitch(x)*100
const cutoffControl=(x:number)=>x-.5
const resonance=(x:number)=>-3+16*x
const highPass=(x:number)=>18+183*x*x
const switches=[14,27,32]

export class TransistorStrip {
  readonly input:GainNode
  private values:number[]
  private tempo:number
  private fx=new Map<number,Link[]>()
  private enabled=new Set<number>()
  private links=new Map<number,{signal:ConstantSourceNode;map:(x:number)=>number}>()
  private events=new Map<number,Point[]>()
  private reset?:()=>void
  private closed=false
  constructor(private ctx:BaseAudioContext,ch:Channel,private target:AudioNode,bpm:number){
    this.tempo=bpm
    this.values=transistorTone(get(ch)).values.slice()
    this.input=gain(ctx,1)
    const signal=(index:number,map:(x:number)=>number)=>{
      const source=ctx.createConstantSource()
      source.offset.value=map(this.values[index]!)
      this.links.set(index,{signal:source,map})
      source.start()
    }
    signal(0,inputPitch)
    signal(2,cutoffControl)
    signal(4,resonance)
    signal(9,highPass)
    signal(8,x=>x)
    for(const i of switches)if(this.values[i]!>=.5)this.enabled.add(i)
    this.effects()
  }
  private effects(){
    this.reset?.()
    this.fx.clear()
    this.reset=transistorEffects(this.ctx,this.input,this.target,this.values,()=>this.tempo,
      (index,param,map)=>{
        const links=this.fx.get(index)??[]
        links.push({param,map})
        this.fx.set(index,links)
        param.value=map(this.values[index]!)
      },this.enabled)
  }
  update(channel:Channel,bpm:number){
    const next=transistorTone(get(channel)).values
    let rebuild=false
    for(const index of switches)if(next[index]!>=.5&&!this.enabled.has(index)){
      this.enabled.add(index)
      rebuild=true
    }
    const time=this.ctx.currentTime
    const resync=this.tempo!==bpm
    this.tempo=bpm
    for(const [index,{signal,map}] of this.links)if(next[index]!==this.values[index])
      smooth(signal.offset,map(next[index]!),false,time)
    if(!rebuild)for(const [index,links] of this.fx){
      if(next[index]!==this.values[index]||resync&&index===35)
        for(const link of links)smooth(link.param,link.map(next[index]!),false,time)
    }
    this.events.clear()
    this.values=next.slice()
    if(rebuild)this.effects()
  }
  bindings(key:TransistorParameter) {
    const i=transistorIndex(key)
    const ctrl=this.links.get(i)
    const params=ctrl?[{param:ctrl.signal.offset,map:ctrl.map}]:this.fx.get(i)
    return params?{params}:{strike:this.control(key)}
  }
  control(key:TransistorParameter):SetValue {
    const i=transistorIndex(key)
    const group=i>=32&&i<40?32:i>=27&&i<32?27:i>=14&&i<27?14:undefined
    if(group!==undefined&&!this.enabled.has(group)){
      this.enabled.add(group)
      this.effects()
    }
    return (value,time,jump)=>{
      const ctrl=this.links.get(i)
      if(ctrl){scheduled(ctrl.signal.offset,ctrl.map(value),time,jump);return}
      const fx=this.fx.get(i)
      if(fx){
        for(const link of fx)scheduled(link.param,link.map(value),time,jump)
        return
      }
      const events=this.events.get(i)??[]
      if(events.length&&events.at(-1)!.time>time)events.length=0
      if(events.length>=65536)throw new Error('Reduce Transistor Bass automation density.')
      events.push({time,value,jump})
      this.events.set(i,events)
    }
  }
  snapshot(time:number,source:number[]){
    const v=source.slice()
    for(const [i,events] of this.events){
      let lo=0,hi=events.length
      while(lo<hi){
        const mid=(lo+hi)>>>1
        if(events[mid]!.time>time)lo=mid+1
        else hi=mid
      }
      const a=events[lo-1],b=events[lo]
      if(a)v[i]=!b||b.jump?a.value:a.value+(b.value-a.value)*(time-a.time)/(b.time-a.time)
    }
    return v
  }
  attach(source:OscillatorNode,index:number,param:AudioParam,amount=1){
    const link=this.links.get(index)!.signal
    const scale=amount!==1?gain(this.ctx,amount):undefined
    if(scale)link.connect(scale).connect(param)
    else link.connect(param)
    source.addEventListener('ended',()=>{
      if(this.closed)return
      if(scale){link.disconnect(scale);scale.disconnect()}
      else link.disconnect(param)
    },{once:true})
  }
  destroy(){
    if(this.closed)return
    this.closed=true
    this.reset?.()
    for(const {signal} of this.links.values()){signal.stop();signal.disconnect()}
    this.events.clear()
  }
}

export function phraseEvents(phrase:BassPhrase,bpm:number,elapsed:number,duration:number){
  const seconds=15/clamp(bpm,10,522)
  const at=(k:number)=>(k+(k%phrase.length%2)*phrase.swing*.5)*seconds
  const out:{start:number;end:number;pitch:number;from?:number;accent:boolean;legato:boolean}[]=[]
  const first=Math.max(0,Math.floor(elapsed/seconds)-1)
  const last=Math.ceil((elapsed+duration)/seconds)
  if(last-first>65536)throw new Error('Shorten the held Transistor Bass sequence.')
  for(let k=first;k<last;k++){
    const start=at(k)
    const prev=phrase.steps[(k+phrase.length-1)%phrase.length]!
    const step=phrase.steps[k%phrase.length]!
    const next=phrase.steps[(k+1)%phrase.length]!
    if(!step.gate||start>=elapsed+duration)continue
    const legato=step.slide&&next.gate
    const end=start+(at(k+1)-start)*(legato?1:Math.max(.02,phrase.gate))
    if(end<=elapsed)continue
    out.push({start,end,pitch:step.pitch,from:k&&prev.gate&&prev.slide?prev.pitch:undefined,accent:step.accent,legato})
  }
  return out
}

// The native step sequencer retriggers a single oscillator and keeps the
// filter open across a slide. Reuse one graph for an entire held pattern.
export function playTransistor(ctx:BaseAudioContext,amp:AudioNode,c:Channel,hz:number,pitch:number,velocity:number,
  start:number,stop:number,elapsed:number,duration:number,_played:number,bpm:number,motion?:Motion[],strip?:TransistorStrip){
  const p=get(c)
  const key=p.sequencer?clamp(Math.round(pitch),0,127):p.selected
  const program=p.programs[key]!
  const values=transistorTone(p,key).values
  const v=strip?.snapshot(start,values)??values
  const controls=key===p.selected?strip:undefined
  const osc=ctx.createOscillator()
  const saw=v[1]!
  const real=new Float32Array(129),imag=new Float32Array(129)
  const width=.5+.46*v[11]!
  const pwm=saw<.999&&v[13]!>.0001
  for(let h=1;h<imag.length;h++){
    const phase=2*Math.PI*h*width
    imag[h]=(saw+(1-saw)*(1-Math.cos(phase)))*2/(Math.PI*h)
    real[h]=(1-saw)*2*Math.sin(phase)/(Math.PI*h)
  }
  if(pwm)osc.type='sawtooth'
  else osc.setPeriodicWave(ctx.createPeriodicWave(real,imag,{disableNormalization:true}))
  if(controls)controls.attach(osc,0,osc.detune)
  else osc.detune.value=inputPitch(v[0]!)
  if(motion)bend(osc,motion,start)
  const hp=connect(osc,ctx.createBiquadFilter())
  if(pwm){
    // A pulse is the difference between two sawtooths. Modulate their
    // phase difference without moving the fundamental oscillator.
    const delay=connect(osc,ctx.createDelay(.25))
    const period=1/Math.max(5,hz*.25*2**(bassPitch(v[0]!)/12))
    delay.delayTime.value=period*width
    const lfo=ctx.createOscillator()
    lfo.frequency.value=.1*200**v[12]!
    const modulation=connect(lfo,gain(ctx,period*Math.min(width,1-width)*.95*v[13]!))
    modulation.connect(delay.delayTime)
    delay.connect(gain(ctx,saw-1)).connect(hp)
    lfo.start(start)
    lfo.stop(stop)
    osc.addEventListener('ended',()=>{lfo.stop();modulation.disconnect();delay.disconnect()},{once:true})
  }
  hp.type='highpass'
  hp.Q.value=-3
  hp.frequency.value=controls?0:highPass(v[9]!)
  if(controls)controls.attach(osc,9,hp.frequency)
  const low=connect(hp,ctx.createBiquadFilter())
  const roll=connect(low,ctx.createBiquadFilter())
  low.type=roll.type='lowpass'
  roll.Q.value=-3
  low.Q.value=controls?0:resonance(v[4]!)
  if(controls)controls.attach(osc,4,low.Q)
  const octaves=1200*Math.log2(bassCutoff(1,p.engine)/bassCutoff(0,p.engine))
  for(const filter of [low,roll]){
    filter.frequency.value=bassCutoff(controls?.5:v[2]!,p.engine)*(filter===low?1:1.55)
    if(controls)controls.attach(osc,2,filter.detune,octaves)
  }
  const level=connect(roll,gain(ctx,0))
  if(controls){
    const output=connect(level,gain(ctx,0))
    controls.attach(osc,8,output.gain)
    output.connect(amp)
  }else level.connect(amp)
  const base=p.sequencer?hz*2**((program.transpose-pitch)/12)*.25:hz*.25
  const notes=p.sequencer?phraseEvents(p.phrases[program.phrase]??defaultPhrase(),bpm,elapsed,duration):
    [{start:0,end:elapsed+duration,pitch:0,accent:velocity*128>=109.5,legato:true,from:undefined}]
  const gainAt=(controls?1:v[8]!)*(.3-.12*v[4]!)*(p.engine===1?1.21:1)
  const attack=.0005+.006*v[40]!
  const freq=(note:number)=>clamp(base*2**(note/12),5,ctx.sampleRate*.42)
  for(const n of notes){
    const delay=Math.max(0,elapsed-n.start)
    const t=start+Math.max(0,n.start-elapsed)
    const end=Math.min(stop,start+n.end-elapsed)
    if(t>=end)continue
    const slide=n.from!==undefined
    const accent=n.accent?v[7]!:0
    const oscHz=freq(n.pitch)
    const glide=Math.min(.052,(end-t)*.8)
    if(n.from!==undefined&&delay<glide) {
      osc.frequency.setValueAtTime(freq(n.from+(n.pitch-n.from)*delay/glide),t)
      osc.frequency.exponentialRampToValueAtTime(oscHz,t+glide-delay)
    }else osc.frequency.setValueAtTime(oscHz,t)
    const track=(v[3]!-.5)*2400*Math.log2(oscHz/65.40639)
    const sweep=(slide?0:1)*(v[5]!*4800+accent*1900)
    const decay=.038+.16*v[10]!+(n.accent?0:.55*v[6]!**2)
    for(const filter of [low,roll]){
      const rest=track-1450*v[5]!
      filter.detune.setValueAtTime(rest+sweep*Math.exp(-delay/decay),t)
      filter.detune.setTargetAtTime(rest,t,decay)
    }
    const rate=1.25+v[5]!**2*2.4+accent*4
    const a=gainAt*(1+accent*1.5)*Math.exp(-delay*rate)
    const crest=Math.min(t+attack,t+(end-t)*.4)
    level.gain.setValueAtTime(slide||delay?a:0,t)
    level.gain.linearRampToValueAtTime(a,crest)
    level.gain.setTargetAtTime(0,crest,1/rate)
    if(!n.legato)level.gain.setTargetAtTime(0,Math.max(crest,end-.002),.0015+.002*v[40]!)
  }
  osc.start(start)
  osc.stop(stop)
  return [osc]
}
