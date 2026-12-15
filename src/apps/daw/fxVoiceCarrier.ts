import type { ReadDial } from './fxStudioDsp'

// Two unequal resonances from pass-through impulse responses. Preserve
// independent L/R phase, and hard bypass at each fully open end stop.
export function makeVoiceFilter(rate:number,high:boolean){
  const u=new Float64Array(4),v=new Float64Array(4)
  const gain=new Float64Array(2),a=new Float64Array(2),b=new Float64Array(2)
  const s=high?-2:2
  let previous=-1,bypass=false
  return {
    tune(knob:number){
      if(knob===previous)return
      previous=knob
      bypass=high?knob<=0:knob>=65536
      if(bypass){u.fill(0);v.fill(0);return}
      const h=Math.tan(Math.PI*Math.min(.47,40*375**(knob/65536)/rate))
      for(let i=0;i<2;i++){
        const d=h/(i?1.40254:.52975),g=1/(1+h*h+d)
        gain[i]=(high?1:h*h)*g
        a[i]=2*(1-h*h)*g
        b[i]=(d-1-h*h)*g
      }
    },
    step(x:number,ch:number){
      if(bypass)return x
      for(let j=0;j<2;j++){
        const i=ch*2+j
        const value=gain[j]!*x
        x=value+u[i]!
        u[i]=s*value+a[j]!*x+v[i]!
        v[i]=value+b[j]!*x
      }
      return x
    },
  }
}

// Synthesized carriers, no sample or native preset dependencies. Saw, pulse
// and held chord gains follow isolated carrier measurements. The remaining
// timbres use detuned pairs, phase modulation and moving combs at measured
// carrier ratios, with two slots per key for click-free chord changes.
export function makeVoiceCarrier(rate:number){
  const tau=2*Math.PI
  const frac=(x:number)=>x-Math.floor(x)
  const sin=(q:number)=>Math.sin(q*tau)
  const edge=(q:number,h:number)=>q<h?(1-q/h)**2:q>1-h?-(((q-1)/h+1)**2):0
  const saw=(phase:number,h:number)=>{
    if(h>=.499)return 0
    const q=frac(phase)
    return 1-2*q-edge(q,h)
  }
  const pulse=(phase:number,h:number,w=.5)=>{
    if(h>=.499)return 0
    const q=frac(phase)
    return (q<w?1:-1)+(1-2*w)-edge(q,h)+edge(frac(q+1-w),h)
  }
  let seed=204813
  const noise=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/2147483648-1}
  const brass=(z:number)=>Math.tanh(2*sin(z+.36*sin(z*5)))
  const band=(z:number)=>sin(8*z+.25*sin(z))
  const organ=(s:number)=>.57*(sin(s)+sin(3*s)+.54*sin(2*s))
  const stack=Array.from({length:16},()=>({note:-1,age:0,offset:0,level:0,step:0,mode:0,down:false}))
  const attack=1-Math.exp(-1/(.038*rate)),release=Math.exp(-1/(.007*rate))
  return (p:ReadDial,l:Float32Array,r:Float32Array,n:number)=>{
    const count=Math.max(0,Math.min(8,Math.round(p('voices'))))
    const offset=rate*(count>1?-2:6)/44100
    const mode=Math.round(p('wave'))
    l.fill(0,0,n);r.fill(0,0,n)
    for(const slot of stack)slot.down=false
    if(mode!==27)for(let i=0;i<count;i++){
      const note=p('note'+i)
      let voice=stack[0]!,min=Infinity
      for(const slot of stack){
        if(slot.down)continue
        if(slot.note===note&&slot.mode===mode){voice=slot;break}
        if(slot.level<min){voice=slot;min=slot.level}
      }
      if(voice.note!==note||voice.mode!==mode){
        voice.age=voice.level=0
        // Latch the start phase so adding a key never retunes held voices.
        voice.offset=offset
        voice.note=note
        voice.mode=mode
        // Here note 60 is concert C3, measured at 130.813 Hz.
        voice.step=Math.min(.42,440*2**((note-81)/12)/rate)
      }
      voice.down=true
    }
    for(const slot of stack){
      if(slot.note<0)continue
      let env=slot.level
      const step=slot.step
      for(let i=0;i<n;i++){
        const t=slot.age/rate,q=(slot.age+slot.offset)*step
        let left=0,right=0
        switch(slot.mode){
          case 0:left=right=saw(q,step);break
          case 1:left=right=pulse(q,step);break
          case 2:left=right=noise();break
          case 3:left=right=sin(q+Math.min(.47,.025/step)*sin(2*q));break
          case 4:{
            const w=.38+.26*sin(t*.94)
            left=.62*pulse(q,step,w)+.4*saw(q*.5,step*.5)
            right=.62*pulse(q*1.003,step,.76-w)+.4*saw(q*.5,step*.5)
            break
          }
          case 5:
          case 15:{
            const detune=.007*sin(.45*t)
            const drive=slot.mode===5?1.25:1
            const core=.8*saw(q*.5,step*.5)
            left=drive*(core+pulse(q*(.495+detune),step*.5)*.8)
            right=drive*(core+pulse(q*(.505-detune),step*.5)*.8)
            break
          }
          case 6:{
            const flutter=.52*sin(5*t)+.064*sin(12.5*t)
            left=.78*saw(q+flutter,step)
            right=.78*saw(q+flutter+.22*sin(3*t),step)
            break
          }
          case 7:{
            const a=pulse(q*.993,step),b=pulse(q*1.006,step)
            left=.91*a+.39*b;right=.91*b+.39*a
            break
          }
          case 8:{
            left=.65*(brass(2*q)+brass(2.48*q))
            right=.65*(brass(2.015*q)+brass(2.5*q))
            break
          }
          case 9:{
            const root=.47*pulse(q*.5,step*.5)
            left=root+band(q*1.006);right=root+band(q*.996)
            break
          }
          case 10:{
            const shift=.02*sin(.28*t)
            left=1.55*(saw(q,step)-saw(q+.015+shift,step))
            right=1.55*(saw(q+.17,step)-saw(q+.185-shift,step))
            break
          }
          case 11:
          case 18:{
            const osc=slot.mode===11?pulse:saw
            const d=.46*sin(.41*t)+.08*sin(1.15*t)
            left=.94*osc(q+d,step)
            right=.94*osc(q+.33-d,step)
            break
          }
          case 12:{
            const d=.18*sin(1.6*t)
            const a=saw(.5*q+d,step*.5)
            left=a+.78*pulse(.503*q-d,step*.5)
            right=a+.78*pulse(.496*q+2*d,step*.5)
            break
          }
          case 13:{
            const s=3*q+.15*sin(t*5)
            left=.7*(pulse(s*1.015,3*step)+pulse(s*.981,3*step))
            right=.7*(pulse(s*1.01,3*step)+pulse(s*.983,3*step))
            break
          }
          case 14:{
            const a=12*q+.82*sin(10*t)
            left=.45*sin(a)
            right=.45*sin(a+.17*sin(3*t))
            break
          }
          case 16:{
            left=organ(q*3.993)+.12*saw(q,step)
            right=organ(q*4.008)+.12*saw(q,step)
            break
          }
          case 17:
          case 24:{
            const layered=slot.mode===24
            const osc=layered?pulse:saw
            const base=layered?q*3:2*q,h=step*(layered?3:2)
            const a=osc(q*.982,step)+osc(base*.989,h)+osc(q,step)
            const b=osc(q*1.018,step)+osc(base*1.008,h)+osc(q,step)
            left=.37*a+.12*b
            right=.37*b+.12*a
            break
          }
          case 19:{
            const z=5.2*q+.91*sin(.483*q)+1.44*sin(.4*t)
            left=sin(z);right=sin(z+.26*sin(.231*q))
            break
          }
          case 20:{
            const base=.88*saw(2*q,step*2)
            left=base*(.64+.35*sin(.25*q))
            right=base*(.64+.35*sin(.25*q+.1))
            break
          }
          case 21:{
            const bend=1.28*sin(3.25*t)
            left=.86*sin(.15*q+bend+.32*sin(9.8*q))
            right=.86*sin(.13*q-bend+.32*sin(10.2*q))
            break
          }
          case 22:{
            const root=.6*saw(q*.5,step*.5)
            left=root+.6*pulse(.25*q,step*.25)+.55*pulse(q*1.003,step)
            right=root+.6*pulse(.253*q,step*.25)+.55*pulse(q*.997,step)
            break
          }
          case 23:{
            const f=Math.min(56,.31/step)
            left=.48*sin(q*f+2.4*sin(q))
            right=.48*sin(q*f+.19*sin(3*t)+2.4*sin(q))
            break
          }
          case 25:{
            left=.69*saw(.25*q,step*.25)+.48*saw(q*1.5,step*1.5)
            right=.69*saw(.25*q+.458,step*.25)+.48*saw(q*2,step*2)
            break
          }
          case 26:{
            const pan=1.45*sin(.42*t)
            const s=.79*saw(q,step)
            left=s*Math.cos(pan)
            right=s*Math.sin(pan)
            break
          }
        }
        env=slot.down?env+attack*(1-env):env*release
        slot.age++
        const a=.174*env
        l[i]=l[i]!+a*left
        r[i]=r[i]!+a*right
      }
      slot.level=env
      if(!slot.down&&env<1e-5){slot.note=-1;slot.level=0}
    }
  }
}
