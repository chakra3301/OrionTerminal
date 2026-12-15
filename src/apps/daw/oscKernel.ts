import type { Motion } from './expression'
import type { OscState } from './oscStrip'
import type { makeTone, Tone } from './oscTone'
import type { filterPair } from './oscFilter'
import type { modulationEngine } from './oscEnvelope'

export interface ModVoice{
  state:OscState
  tone?:Tone
  motion?:Motion[]
  elapsed:number
  when:number
  end:number
  gate:number
  pitchOnly?:boolean
  envelope:boolean
}

// One source per voice. An oscillator takes channel bend in cents. A
// sampler takes stereo audio with pitch sent separately to buffer.detune
// to keep the sample's decoded data in the browser audio engine.
export function oscKernel(rate:number,s:ModVoice,filter:ReturnType<typeof filterPair>,
  mod:ReturnType<typeof modulationEngine>,tone?:ReturnType<typeof makeTone>){
  const {state,when,elapsed,motion,pitchOnly}=s,values=state.values
  const first=Math.round(rate*when),stop=Math.round(rate*s.end)
  let cursor=1,done=false,mode=-1
  const clamp=(x:number)=>Math.max(0,Math.min(1,x))
  function message(data:{state?:OscState;gate?:number;done?:boolean}){
    if(data.done){done=true;return}
    if(data.gate!==undefined)mod.release(elapsed+data.gate-when)
    if(data.state){
      const next=data.state
      state.invert=next.invert
      state.am=next.am
      mod.setTempo(next.bpm)
      for(let i=0;i<5;i++)values[23+17*i]=next.values[23+17*i]!
    }
  }
  function run(start:number,src:Float32Array[],out:Float32Array[],offset=0,until=out[0]?.length??0){
    if(done||!out.length||start>=stop)return false
    const n=Math.min(until,stop-start)
    let pos=Math.max(offset,first-start)
    if(n<=pos)return true
    tone?.update()
    const left=out[0]!,right=out[1]!,raw=src[0],other=src[1]??raw
    const hasPitch=!!(values[92]||values[102])
    if(mode<0)mode=values[113]!
    while(pos<n){
      const t=elapsed+(start+pos-first)/rate
      let dx=0,dy=0
      if(motion?.length){
        const at=motion[0]!.time+t-elapsed
        while(cursor<motion.length&&at>=motion[cursor]!.time)cursor++
        const a=motion[cursor-1]!,b=motion[cursor]
        const r=b?(at-a.time)/Math.max(.0000001,b.time-a.time):0
        dx=2*(a.x+(b?b.x-a.x:0)*r-.5)
        dy=(a.y+(b?b.y-a.y:0)*r-.5)*254/128
      }
      const lim=Math.min(n,pos+16)
      const cents=hasPitch?mod.envelope(4,t)+mod.lfo(4,t):0
      if(pitchOnly){
        left.fill(cents,pos,lim)
        pos=lim
        continue
      }
      const x=clamp(values[110]!/256+dx+mod.envelope(2,t)+mod.lfo(2,t))
      const y=clamp(values[111]!/256+dy+mod.envelope(3,t)+mod.lfo(3,t))
      filter.set(mode,x,y)
      for(;pos<lim;pos++){
        const time=elapsed+(start+pos-first)/rate
        const pan=values[34]?(clamp(.5+.5*mod.lfo(0,time))*Math.PI/2):0
        const gain=(s.envelope?mod.envelope(1,time):1)*(1+mod.lfo(1,time))
        const wheel=raw?.[pos]??0
        const p=tone&&cents+wheel!==0?2**((cents+wheel)/1200):1
        const l=tone?tone.run(0,p):wheel
        const r=tone?tone.run(1,p):other?.[pos]??0
        left[pos]=filter.run(l,0)*gain*(values[34]?Math.SQRT2*Math.cos(pan):1)
        right[pos]=filter.run(r,1)*gain*(values[34]?Math.SQRT2*Math.sin(pan):1)
      }
    }
    return true
  }
  return {message,run}
}
