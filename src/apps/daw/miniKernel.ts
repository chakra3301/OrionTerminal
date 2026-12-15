// The realtime worklet and the offline fallback both run these kernels.
// Keep the functions self-contained, with all tables passed in explicitly.
export type MiniNote={
  key:number; pitch:number; velocity:number; seed:number; initial:number
  elapsed:number; phaseTime:number; age:number; bpm:number
}

export function miniTable() {
  // Smooth the ramp on both sides of the step. This gives broad low
  // harmonics and a softer high shelf than a textbook sawtooth.
  const table=new Float32Array(4097)
  const slope=2.65*Math.PI
  for(let i=0;i<=4096;i++) {
    const x=i/2048-1
    table[i]=x-.57*Math.sinh(slope*x)/Math.sinh(slope)
  }
  return table
}

export function miniTone(rate:number,note:MiniNote,table:Float32Array,
  timing:(index:number,v:number)=>number,period:(v:number)=>number) {
  const phases=new Float64Array(8)
  let seed=note.seed
  const random=()=>{
    seed=(Math.imul(1664525,seed)+1013904223)>>>0
    return seed/4294967296
  }
  const frac=(x:number)=>x-Math.floor(x)
  const saw=(x:number,dt:number)=>{
    if(dt>=.5)return 0
    x=frac(x)
    const i=x*4096,k=Math.floor(i)
    const a=table[k]!
    let y=a+(table[k+1]!-a)*(i-k)
    // Polynomial band-limited step around the wrap point.
    if(x<dt)y+=.43*(1-x/dt)**2
    else if(x>1-dt)y-=.43*((1-x)/dt-1)**2
    return y
  }
  const state=new Float64Array(8)
  const last=new Float64Array(2)
  const highPass=new Float64Array(2)
  const dc=Math.exp(-2*Math.PI*35/rate)
  function filter(x:number,side:number,g:number,k:number) {
    // Delay-free feedback around four trapezoidal one-pole sections.
    const a=side*4
    const sum=(1-g)*(((state[a]!*g+state[a+1]!)*g+state[a+2]!)*g+state[a+3]!)
    let y=(x-k*sum)/(1+k*g*g*g*g)
    for(let i=a;i<a+4;i++) {
      const z=state[i]!,v=(y-z)*g
      y=v+z
      state[i]=y+v
    }
    const hp=dc*(y-last[side]!+highPass[side]!)
    highPass[side]=hp
    last[side]=y
    return hp
  }

  const seedPhase=random()
  for(let i=0;i<8;i++)phases[i]=i?random():seedPhase
  let lfo=0,time=note.elapsed,first=true,held=true,off=0,offFilter=0
  let detune=note.initial
  let age=note.age+note.elapsed
  const t=1/rate
  const limit=(v:number)=>Math.max(0,Math.min(1,v))
  const envelope=(attack:number,decay:number,level:number)=>{
    if(age<attack)return -4*Math.expm1(Math.log(.75)*age/attack)
    return level+(1-level)*Math.exp((attack-age)/decay)
  }

  return function run(p:readonly number[],left:Float32Array,right:Float32Array,
    start:number,end:number,bend?:Float32Array,gate?:Float32Array) {
    const mode=Math.round(p[5]!*9)
    const key=note.key+Math.round((p[1]!-.5)*24)
    const base=440*2**((key-69)/12)/rate
    const glide=timing(2,p[2]!)
    const slide=glide>0?Math.exp(-t/glide):0
    const noise=p[7]!*p[7]!*.391
    const lfoShape=Math.round(2*p[17]!)
    const dest=Math.round(2*p[18]!)
    const amount=2*p[20]!-1
    const wheel=p[43]!*p[4]!
    const speed=note.bpm/60/period(p[19]!)*(p[3]!>=.5?1+wheel*4:1)
    const attack=timing(21,p[21]!),decay=timing(22,p[22]!),release=timing(24,p[24]!)
    const filterAttack=timing(12,p[12]!),filterDecay=timing(13,p[13]!),filterRelease=timing(15,p[15]!)
    const cutoff=16*1250**p[8]! * 2**(p[10]!*(note.pitch-48)/12+
      p[11]!*14*(note.velocity*128/127-.5)+(p[3]!<.5?wheel*10:0))
    const envDepth=(p[16]!-.5)*20
    const resonance=p[9]!
    const step=(x:number)=>2**((Math.round((x-.5)*24)+.075)/12)
    if(first) {
      lfo=frac(note.elapsed*speed)
      const f=note.phaseTime*base*rate
      const m=p[6]!
      for(let i=0;i<8;i++) {
        const ratio=mode===5?1+(i-4)*.0125*m:i===0?1:mode<5?step(m):
          i===1?(mode===8?.5:1.5)*(1-.01*m):2*(1+.01*m)
        phases[i]=frac(phases[i]!+ratio*f)
      }
      first=false
    }
    for(let i=start;i<end;i++) {
      if(held&&gate&&gate[gate.length===1?0:i]!<.5) {
        held=false
        off=envelope(attack,decay,p[23]!)
        offFilter=envelope(filterAttack,filterDecay,p[14]!)
        age=0
      }
      const a=held?envelope(attack,decay,p[23]!):off*Math.exp(-age/release)
      const env=held?envelope(filterAttack,filterDecay,p[14]!):offFilter*Math.exp(-age/filterRelease)
      const wave=lfoShape===0?Math.sin(2*Math.PI*lfo):lfoShape===1?1-2*lfo:lfo<.5?1:-1
      const m=limit(p[6]!+(dest===2?amount*wave:0))
      const cents=(bend?bend[bend.length===1?0:i]!:0)+detune+(dest===1?1200*amount*Math.abs(amount)*wave:0)
      const dt=Math.min(.5,base*(cents?2**(cents/1200):1))
      const angle=phases[0]!
      let x=0
      if(mode===5) {
        for(let j=0;j<8;j++) {
          const delta=dt*(1+(j-4)*.0125*m)
          const z=saw(phases[j]!,delta)*.5
          x+=z
          phases[j]=frac(phases[j]!+delta)
        }
      } else {
        const primary=saw(angle,dt)
        phases[0]=frac(angle+dt)
        if(mode===0||mode===2) {
          const pulse=m===0||m===1?0:primary-saw(angle+m,dt)
          x=mode===0?primary+pulse:pulse
        } else if(mode===6) {
          // A bank of six equal ramps with half a cycle of phase spread
          // per step generates the characteristic moving partial nulls.
          x=primary*.5
          for(let j=1;j<6;j++)x+=saw(angle+j*m*.5,dt)*.5
        } else if(mode===7) {
          x=primary+saw(angle+m,dt)
        } else {
          const spread=mode>=8
          const other=dt*(spread?(mode===8?.5:1.5)*(1-.01*m):step(m))
          const second=saw(phases[1]!,other)
          x=primary+second
          if(mode===3||mode===4)x-=saw(angle+.5,dt)
          if(mode===4)x-=saw(phases[1]!+.5,other)
          phases[1]=frac(phases[1]!+other)
          if(spread) {
            const octave=dt*2*(1+.01*m)
            x+=saw(phases[2]!,octave)
            phases[2]=frac(phases[2]!+octave)
          }
        }
      }
      const randomLevel=noise*(2*random()-1)
      const filterHz=cutoff*2**(env*envDepth+(dest===0?wave*amount*10:0))
      const freq=Math.min(.46*rate,20000,Math.max(16,filterHz))
      const dark=1/(1+(freq/138)**2)
      const z=Math.tan(Math.PI*Math.min(.46,freq*(1+(.026+.12*dark)*(1-resonance))/rate))
      const g=z/(1+z)
      const floor=.14/(1+(freq/768)**2)
      const k=Math.min(3.755,3.91*resonance+(floor-1.17*resonance)*(1-resonance))
      const level=a*Math.min(1,time*1400)
      const input=(x*.279+randomLevel)*(1-.55*dark*(1-resonance))
      const l=filter(input,0,g,k)
      left[i]=right[i]=Math.max(-4,Math.min(4,l))*level
      lfo=frac(lfo+speed*t)
      detune*=slide
      age+=t
      time+=t
    }
  }
}
