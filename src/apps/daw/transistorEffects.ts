import { gain } from './audioNodes'
export function connect<T extends AudioNode>(from:AudioNode,to:T):T {from.connect(to);return to}
export type AcidLink=(index:number,param:AudioParam,convert:(x:number)=>number)=>void

export function delaySeconds(x:number,sync:boolean,bpm:number){
  return sync?Math.min(1.95,15*Math.max(1,Math.round(16*x*x))/bpm):.03+.88*x*x
}

// One post-mix graph for the bank, independent of the number of triggered
// steps. Decay and feedback are bounded, even on a fully open native knob.
export function transistorEffects(ctx:BaseAudioContext,input:GainNode,target:AudioNode,values:number[],
  tempo:()=>number,bind:AcidLink,enabled:Set<number>){
  const nodes:AudioNode[]=[]
  const keep=<T extends AudioNode>(node:T)=>{nodes.push(node);return node}
  const level=(n=1)=>keep(gain(ctx,n))
  const filter=(high:boolean)=>{
    const f=keep(ctx.createBiquadFilter())
    f.type=high?'highpass':'lowpass'
    f.Q.value=-3
    return f
  }
  const on=(v:number)=>v>=.5?1:0
  const active=(index:number)=>values[index]!>=.5||enabled.has(index)
  let bus=input
  const section=(index:number)=>{
    const output=level(),dry=connect(bus,level()),wet=level()
    dry.connect(output)
    wet.connect(output)
    bind(index,dry.gain,v=>1-on(v))
    bind(index,wet.gain,on)
    return {wet,output}
  }
  if(active(27)){
    const {wet,output}=section(27)
    const hp=connect(bus,filter(true))
    bind(28,hp.frequency,x=>18*48**x)
    const drive=connect(hp,level())
    bind(29,drive.gain,x=>1+140*x**3)
    const clip=connect(drive,keep(ctx.createWaveShaper()))
    clip.curve=Float32Array.from({length:2049},(_,i)=>Math.tanh((i/1024-1)*2.4)*.52)
    const tone=connect(clip,filter(false))
    bind(30,tone.frequency,x=>320*38**x)
    const final=connect(tone,level())
    bind(31,final.gain,x=>.07*16**x)
    final.connect(wet)
    bus=output
  }
  if(active(32)){
    const {wet,output}=section(32)
    const echoes=keep(ctx.createChannelMerger(2))
    let sync=values[33]!>=.5
    let length=values[35]!
    const main=keep(ctx.createDelay(2))
    bind(33,main.delayTime,x=>delaySeconds(length,sync=x>=.5,tempo()))
    bind(35,main.delayTime,x=>delaySeconds(length=x,sync,tempo()))
    bus.connect(main)
    const low=connect(main,filter(false))
    bind(38,low.frequency,x=>450*32**x)
    const feedback=connect(low,level())
    bind(37,feedback.gain,x=>x*.91)
    feedback.connect(main)
    const tap=keep(ctx.createDelay(.75))
    bind(36,tap.delayTime,x=>.65*x*x)
    low.connect(tap)
    for(const side of [0,1]){
      const pan=level()
      bind(39,pan.gain,x=>side?2*x:2-2*x)
      ;(side?tap:low).connect(pan).connect(echoes,0,side)
    }
    const amount=connect(echoes,level())
    bind(34,amount.gain,x=>x*.63)
    amount.connect(wet)
    bus.connect(wet)
    bus=output
  }
  if(active(14)){
    const {wet,output}=section(14)
    const dry=connect(bus,level())
    bind(24,dry.gain,x=>x===0?0:10**(.9*(x-1)))
    dry.connect(wet)
    const hp=connect(bus,filter(true)),lp=connect(hp,filter(false))
    bind(15,hp.frequency,x=>30*35**x)
    bind(16,lp.frequency,x=>450*40**x)
    const pre=connect(lp,keep(ctx.createDelay(.2)))
    bind(17,pre.delayTime,x=>.005+.18*x*x)
    const feedback=connect(pre,level())
    bind(18,feedback.gain,x=>x*.83)
    feedback.connect(pre)
    const early=connect(pre,level())
    bind(25,early.gain,x=>x*x*.39)
    early.connect(wet)
    const mix=level()
    for(let j=0;j<4;j++){
      const offset=connect(pre,keep(ctx.createDelay(.128)))
      bind(19,offset.delayTime,x=>(.027+.0077*j)*(.58+1.6*x))
      const comb=connect(offset,filter(false))
      bind(22,comb.frequency,x=>600*25**(1-x))
      const decay=connect(comb,level())
      bind(21,decay.gain,x=>.16+.77*Math.sqrt(x))
      decay.connect(offset)
      const diffuse=connect(comb,keep(ctx.createBiquadFilter()))
      diffuse.type='allpass'
      bind(20,diffuse.frequency,x=>380+x*(1200+j*500))
      const pan=connect(diffuse,keep(ctx.createStereoPanner()))
      bind(23,pan.pan,x=>(j%2?1:-1)*x)
      pan.connect(mix)
    }
    bind(26,mix.gain,x=>.44*x*x)
    mix.connect(wet)
    bus=output
  }
  bus.connect(target)
  return ()=>{input.disconnect();for(const node of nodes)node.disconnect()}
}
