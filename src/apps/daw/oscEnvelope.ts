import type { oscTime } from './oscControls'

// FL tension bends the entire segment before the decay hits the sustain
// floor. A positive tension on decay or release keeps the level high.
export function tension(t:number,knob:number){
  if(t<=0||t>=1||!knob)return Math.max(0,Math.min(1,t))
  const k=-Math.sign(knob)*Math.abs(knob/128)**1.5*6.4
  return Math.expm1(k*t)/Math.expm1(k)
}

export function modulationEngine(
  dial:number[],bpm:number,gate:number,start:number,elapsed:number,
  seconds:typeof oscTime,bend:typeof tension,
){
  const releasePoint=new Float64Array(5).fill(-1)
  const age=new Float64Array(5),phase=new Uint8Array(5),progress=new Float64Array(5)
  const floor=new Float64Array(5)
  const on=new Uint8Array(5)
  const span=(i:number,scale:number)=>seconds(dial[i]!)*scale
  let sync=120/bpm
  function setTempo(b:number){sync=120/b}
  function release(t:number){gate=Math.min(gate,t)}
  function envelope(row:number,t:number){
    const i=23+17*row
    if(!dial[i+1]){
      // Enabling an envelope on a running voice starts its decay from
      // the open gate. Do not rewind voices to a newly edited delay.
      age[row]=t;on[row]=2
      return row===1?1:0
    }
    if(on[row]===2){
      phase[row]=2;progress[row]=0;releasePoint[row]=-1
    }
    on[row]=1
    const scale=dial[i]!&1?sync:1
    let dt=Math.max(0,Math.min(t,gate)-age[row]!)
    age[row]=t
    let level=releasePoint[row]!
    if(level<0){
      // Consume part of a segment with the duration in effect at this
      // instant. Moving a knob cannot restart an already completed stage.
      let stage=phase[row]!,p=progress[row]!
      while(stage<4){
        const length=span(i+2+stage,scale)
        const timed=stage===0||stage===2
        const remaining=timed?Math.max(0,length-p):(1-p)*length
        if(dt<remaining){
          p+=timed?dt:dt/length
          break
        }
        dt-=remaining
        if(stage===3)floor[row]=dial[i+6]!/128
        stage++
        p=0
      }
      if(stage===0)level=0
      else if(stage===1)level=bend(p,dial[i+14]!)
      else if(stage===2)level=1
      else if(stage===3){
        level=bend(1-p,dial[i+15]!)
        if(level<=dial[i+6]!/128){stage=4;floor[row]=level=dial[i+6]!/128}
      }else level=floor[row]!
      phase[row]=stage;progress[row]=p
      if(t>=gate)releasePoint[row]=level
    }
    if(t>=gate){
      const r=span(i+7,scale)
      level*=r?bend(1-(t-gate)/r,dial[i+16]!):0
    }
    return row===1?level:level*dial[i+8]!/(row===4?1:128)
  }
  function lfo(row:number,t:number){
    const i=23+17*row
    const depth=dial[i+11]!
    if(!depth)return 0
    const flags=dial[i]!,scale=flags&2?sync:1
    const x=t-span(i+9,scale)
    if(x<0)return 0
    const period=Math.max(.0001,span(i+12,scale))
    const cycles=(flags&32?start+t-elapsed:x)/period
    const f=cycles-Math.floor(cycles),shape=dial[i+13]!
    const wave=shape===2?(f<.5?1:-1):shape===1?1-4*Math.abs(((f+.25)%1)-.5):Math.sin(f*2*Math.PI)
    const attack=span(i+10,scale)
    const fade=attack>0?Math.min(1,x/attack):1
    return fade*depth*wave/(row===4?1:row===0?64:128)
  }
  return {envelope,lfo,release,setTempo}
}
