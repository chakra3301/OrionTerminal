import { gain, smooth } from './audioNodes'
import { scheduled, type SetValue } from './audioAutomation'
import { clamp, type Channel } from './model'
import { defaultFlex, flexFrequency, flexGain, flexIndex, flexPitch, flexMode, type FlexParameter } from './flex'
import { flexLayerGain } from './flexProfile'

type Link={param:AudioParam;map:(v:number)=>number}
type Knot={time:number;value:number;jump:boolean}

// Shared by live and offline playback. Time-varying synth and effect
// controls stay on the audio graph. Envelope settings are sampled at key-on.
export class FlexStrip {
  readonly input:GainNode
  private readonly pitch:ConstantSourceNode
  private readonly spread:ConstantSourceNode[]
  private readonly layers:ConstantSourceNode[]
  private readonly links=new Map<number,Link[]>()
  private readonly events=new Map<number,Knot[]>()
  private readonly sources:AudioScheduledSourceNode[]=[]
  private readonly nodes:AudioNode[]=[]
  private values:number[]
  private mode:ReturnType<typeof flexMode>
  private tone:BiquadFilterNode
  private main:BiquadFilterNode
  private bpm=120

  constructor(private ctx:BaseAudioContext,c:Channel,target:AudioNode,bpm:number){
    this.values=(c.flex??defaultFlex()).values.slice()
    this.mode=flexMode(c.flex??defaultFlex())
    this.bpm=bpm
    function hz(n:number) {return Math.min(ctx.sampleRate*.49,flexFrequency(n))}
    const node=<T extends AudioNode>(n:T)=>{this.nodes.push(n);return n}
    const g=(v=1)=>node(gain(ctx,v))
    const biquad=(type:BiquadFilterType,frequency:number)=>{
      const f=node(ctx.createBiquadFilter())
      f.type=type
      f.frequency.value=frequency
      f.Q.value=-2
      return f
    }
    const mod=(rate:number)=>{
      const osc=node(ctx.createOscillator())
      osc.frequency.value=rate
      osc.start()
      this.sources.push(osc)
      return osc
    }
    const cv=(i:number,scale:(x:number)=>number)=>{
      const n=node(ctx.createConstantSource())
      this.bind(i,n.offset,scale)
      n.start()
      this.sources.push(n)
      return n
    }
    this.pitch=cv(39,x=>100*flexPitch(x))
    this.layers=[10,11,12].map(i=>cv(i,flexLayerGain))
    this.spread=[cv(15,x=>-20*x),cv(15,x=>20*x)]
    const vibrato=g(0)
    mod(4.8).connect(vibrato).connect(this.pitch.offset)
    this.bind(17,vibrato.gain,x=>(this.mode==='techno'?17:44)*x*x)

    this.input=g()
    const tone=this.tone=biquad(this.mode==='vowel'?'highpass':'lowpass',5200)
    const main=this.main=biquad(tone.type,4500)
    const color=biquad('highshelf',1500),accent=biquad('peaking',1200)
    accent.Q.value=1.65
    this.input.connect(tone).connect(color).connect(accent).connect(main)
    this.bind(10,tone.frequency,x=>this.mode==='midi'?hz(1):this.mode==='vowel'?hz(x*(.13+.8*x)):hz(.63+.37*x))
    this.bind(11,color.gain,x=>this.mode==='midi'?0:this.mode==='techno'?4*x:this.mode==='vowel'?-2*x:12*x)
    this.bind(11,accent.frequency,x=>460*4**x)
    this.bind(11,accent.gain,x=>this.mode==='vowel'?3*x:0)
    this.bind(12,this.input.gain,x=>this.mode==='vowel'?1+1.6*x**4:1)
    this.bind(18,main.frequency,x=>hz(this.mode==='vowel'?Math.max(0,(x-.5)*2*x):Math.min(1,x*1.36+.14)))
    this.bind(19,main.Q,x=>18*x-6)

    const sum=g(),bypass=g(),filtered=g()
    main.connect(bypass).connect(sum)
    filtered.connect(sum)
    this.bind(40,bypass.gain,x=>x<.5?1:0)
    this.bind(40,filtered.gain,x=>x<.5?0:1)
    const kinds:BiquadFilterType[]=['lowpass','highpass','bandpass','notch','allpass']
    kinds.forEach((kind,i)=>{
      const f=biquad(kind,8000),level=g()
      main.connect(f).connect(level).connect(filtered)
      this.bind(21,f.frequency,hz)
      this.bind(22,f.Q,x=>i<2?Math.max(-3,18*x-6):.5+10*x*x)
      this.bind(23,level.gain,x=>{
        const k=Math.round(31*x)
        return i===(k<6?0:k<12?1:k===12||k===14||k===18?2:k===13?3:4)?1:0
      })
    })

    const mix=g()
    sum.connect(mix)
    const echo=node(ctx.createDelay(1.7))
    const feedback=g(),echoSend=g(),echoLevel=g(),echoLP=biquad('lowpass',4000)
    sum.connect(echoSend).connect(echo).connect(echoLP).connect(feedback).connect(echo)
    const echoPan=node(ctx.createStereoPanner())
    echoLP.connect(echoPan).connect(echoLevel).connect(mix)
    this.bind(37,echoSend.gain,x=>x<.5?0:1)
    this.bind(25,echoLevel.gain,x=>x*.83)
    this.bind(26,echo.delayTime,x=>Math.min(1.64,60/this.bpm*4*x+.002))
    this.bind(27,feedback.gain,x=>.85*x)
    const echoMod=g(),echoPanMod=g(),lfo=mod(.43)
    lfo.connect(echoMod).connect(echo.delayTime)
    lfo.connect(echoPanMod).connect(echoPan.pan)
    this.bind(28,echoMod.gain,x=>.002*x)
    this.bind(24,echoPanMod.gain,x=>x<.17?0:x<.5?.25:.95)
    this.bind(29,echoLP.frequency,x=>hz(.39+.61*x))

    // Three detuned, damped feedback lines give a short stereo room.
    const room=g(),wet=g(),roomSwitch=g(),extra=g()
    sum.connect(roomSwitch).connect(room)
    sum.connect(extra).connect(room)
    const roomLfo=mod(.4),roomMod=g()
    roomLfo.connect(roomMod)
    this.bind(12,extra.gain,x=>this.mode==='general'?x*.75:0)
    this.bind(38,roomSwitch.gain,x=>x<.5?0:1)
    this.bind(30,wet.gain,x=>x*.27)
    this.bind(33,roomMod.gain,x=>.0015*x)
    this.bind(34,roomLfo.frequency,x=>.11+2*x)
    for(const [i,t] of [.0271,.0379,.0443].entries()){
      const delay=node(ctx.createDelay(.12)),pan=node(ctx.createStereoPanner())
      const damp=biquad('lowpass',4000),back=g()
      pan.pan.value=(i-1)*.82
      room.connect(delay).connect(damp).connect(back).connect(delay)
      damp.connect(pan).connect(wet)
      roomMod.connect(delay.delayTime)
      this.bind(31,back.gain,x=>.25+.68*x)
      this.bind(32,delay.delayTime,x=>t*(.65+1.65*x))
      this.bind(44,damp.frequency,x=>hz(.45+.51*x))
    }
    wet.connect(mix)

    const pre=g(),out=g(),dry=g(),hot=g(),drive=g(),normal=g()
    const shaper=node(ctx.createWaveShaper())
    const curve=new Float32Array(2049)
    for(let k=0;k<curve.length;k++)curve[k]=.86*Math.tanh(1.22*(k/1024-1))
    shaper.curve=curve
    mix.connect(pre).connect(dry).connect(out)
    pre.connect(drive).connect(shaper).connect(normal).connect(hot).connect(out)
    const enabled=g(),disabled=g(),direct=g()
    out.connect(enabled).connect(target)
    mix.connect(direct).connect(disabled).connect(target)
    this.bind(35,pre.gain,flexGain)
    this.bind(36,out.gain)
    this.bind(36,disabled.gain)
    this.bind(41,enabled.gain,x=>x>=.5?1:0)
    // Limiter bypass also bypasses its gain stages.
    this.bind(41,direct.gain,x=>x<.5?1:0)
    this.bind(42,dry.gain,x=>1-x)
    this.bind(42,hot.gain)
    this.bind(43,drive.gain,x=>1+3*x)
    this.bind(43,normal.gain,x=>1/(1+1.8*x))
  }

  private bind(i:number,param:AudioParam,map=(v:number)=>v) {
    const links=this.links.get(i)??[]
    links.push({param,map})
    this.links.set(i,links)
    param.value=map(this.values[i]!)
  }

  update(c:Channel,bpm:number) {
    const next=(c.flex??defaultFlex()).values
    const mode=flexMode(c.flex??defaultFlex())
    const tempo=bpm!==this.bpm,changed=mode!==this.mode
    this.mode=mode
    if(changed)this.main.type=this.tone.type=mode==='vowel'?'highpass':'lowpass'
    this.bpm=bpm
    for(const [i,links] of this.links)if(this.values[i]!==next[i]||tempo&&i===26||changed&&i>=10&&i<=18){
      for(const {param,map} of links)smooth(param,map(next[i]!),false,this.ctx.currentTime)
    }
    this.values=next.slice()
    this.events.clear()
  }

  // The first three GM macros are independent layers. Keep the controls
  // connected for held notes, including layers initially faded to zero.
  layer(o:OscillatorNode,index:number,level:AudioParam){
    const source=this.layers[index]!
    level.value=0
    source.connect(level)
    o.addEventListener('ended',()=>{if(this.nodes.length)source.disconnect(level)},{once:true})
  }

  follow(o:OscillatorNode,side:number) {
    const spread=side?this.spread[side>0?1:0]:undefined
    this.pitch.connect(o.detune)
    spread?.connect(o.detune)
    o.addEventListener('ended',()=>{
      if(this.nodes.length){
        this.pitch.disconnect(o.detune)
        spread?.disconnect(o.detune)
      }
    },{once:true})
  }

  private perNote(index:number) {
    return index<10||[11,12,13,14,16,18,20].includes(index)
  }
  bindings(key:FlexParameter) {
    const index=flexIndex(key)
    return {params:this.links.get(index),strike:this.perNote(index)?this.control(key,true):undefined}
  }
  control(key:FlexParameter,strike=false):SetValue {
    const index=flexIndex(key),links=this.links.get(index)
    return (value,time,jump)=>{
      if(!strike)for(const link of links??[])scheduled(link.param,link.map(value),time,jump)
      if(this.perNote(index)) {
        const events=this.events.get(index)??[]
        if(events.length&&events[events.length-1]!.time>time)events.length=0
        if(events.length>8192)events.splice(0,4096)
        events.push({value,time,jump})
        this.events.set(index,events)
      }
    }
  }

  snapshot(at:number) {
    const result=this.values.slice()
    for(const [i,ev] of this.events){
      let a=0,b=ev.length
      while(a<b) {const m=(a+b)>>>1;if(ev[m]!.time<=at)a=m+1;else b=m}
      const left=ev[a-1],right=ev[a]
      if(left)result[i]=!right||right.jump?left.value:
        left.value+(right.value-left.value)*clamp((at-left.time)/(right.time-left.time),0,1)
    }
    return result
  }

  destroy(){
    this.sources.forEach(n=>n.stop())
    this.nodes.forEach(n=>n.disconnect())
    this.nodes.length=this.sources.length=0
    this.events.clear()
  }
}
