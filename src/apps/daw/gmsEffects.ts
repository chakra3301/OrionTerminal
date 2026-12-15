import { gain } from './audioNodes'
import { gmsCutoff } from './gms'

// One effects bus per instrument. A glue latch is a sustained effect.
// Static XY positions are honored. The independent pad LFOs remain stored
// for exchange, without changing the external Playlist controllers.
export class GmsEffects {
  private readonly nodes:AudioNode[]=[]
  private readonly sources:OscillatorNode[]=[]
  private key=''
  constructor(private ctx:BaseAudioContext,readonly input:AudioNode,readonly output:AudioNode){}
  update(values:number[],bpm:number) {
    const settings=[bpm,...values.slice(117,137),...values.slice(147,157),...values.slice(206)].join(',')
    if(settings===this.key)return
    this.reset()
    this.key=settings
    const ctx=this.ctx
    let bus=this.input
    const retain=<T extends AudioNode>(node:T)=>{this.nodes.push(node);return node}
    const level=(v:number)=>retain(gain(ctx,v))
    const filter=(type:BiquadFilterType,freq:number,q:number)=>{
      const f=retain(ctx.createBiquadFilter())
      f.type=type
      f.frequency.value=Math.min(ctx.sampleRate*.48,freq)
      f.Q.value=q
      return f
    }
    const lfo=(freq:number,amount:number,target:AudioParam)=>{
      const osc=retain(ctx.createOscillator())
      osc.frequency.value=freq
      osc.connect(level(amount)).connect(target)
      osc.start()
      this.sources.push(osc)
    }
    for(let i=0;i<10;i++) {
      if(values[147+i]!<.5)continue
      const x=values[117+i]!,y=values[127+i]!
      if(i<=1) {
        const n=retain(ctx.createWaveShaper())
        const steps=2**Math.round(2+10*(1-x))
        n.curve=Float32Array.from({length:2049},(_,k)=>{
          const v=k/1024-1
          return i?Math.round(v*steps)/steps:Math.tanh(v*(1+38*x*x))
        })
        n.oversample='2x'
        bus=bus.connect(n).connect(filter('lowpass',gmsCutoff(y),-2))
      } else if(i===2||i===6||i===7) {
        const out=bus.connect(level(1))
        const times=i===2?[.004]:i===6?[Math.min(1,45/bpm)]:[.047,.073,.089]
        for(const time of times){
          const delay=retain(ctx.createDelay(1))
          delay.delayTime.value=time
          const wet=bus.connect(delay).connect(filter('lowpass',i===6?400+12400*y:8500,-3))
          const feedback=i===7?.3+.55*x:i===6?.8*x:.73*y
          wet.connect(level(feedback)).connect(delay)
          wet.connect(level(i===2?.5:i===6?.6*x:.32*y)).connect(out)
          if(i===2)lfo(.3,.0038*x,delay.delayTime)
        }
        bus=out
      } else if(i===3) {
        const dry=bus.connect(level(.75))
        let wet=bus
        for(let j=0;j<4;j++) {
          const f=filter('allpass',320*(1+j),.5+y*1.5)
          lfo(.35,x*1800,f.detune)
          wet=wet.connect(f)
        }
        wet.connect(level(.6)).connect(dry)
        bus=dry
      } else if(i===4||i===5){
        bus=bus.connect(filter(i===4?'lowpass':'highpass',gmsCutoff(x),-3+15*y))
      } else if(i===8){
        const pan=retain(ctx.createStereoPanner())
        pan.pan.value=x*2-1
        bus=bus.connect(pan)
      } else {
        const depth=.5*y
        const gate=level(1-depth)
        lfo(bpm/60*(x<.333?4:x<.666?2:1),depth,gate.gain)
        bus=bus.connect(gate)
      }
    }
    if(values[206]!>=.5)[60,220,1500,8000,12000].forEach((hz,i)=>{
      const f=filter('peaking',hz,.8)
      f.gain.value=24*(values[207+i]!-.5)
      bus=bus.connect(f)
    })
    bus.connect(this.output)
  }
  reset() {
    this.input.disconnect()
    for(const source of this.sources)source.stop()
    for(const node of this.nodes)node.disconnect()
    this.sources.length=this.nodes.length=0
    this.key=''
  }
}
