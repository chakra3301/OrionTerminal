import { loopStep, type PlaybackSpan } from './audioPlan'
import type { MidiSink, TimedMidi } from './midiOutDevices'

export const tick=0xf8,start=0xfa,resume=0xfb,stop=0xfc,pointer=0xf2
const clockRate=6 // 24 pulses per quarter, 6 per sixteenth
export function packClock(bytes:number[]){
  const [status=0,a=0,b=0]=bytes
  if(!bytes.every(Number.isInteger)||(status===pointer?
    bytes.length!==3||a<0||a>127||b<0||b>127:
    bytes.length!==1||![tick,start,resume,stop].includes(status)))
    throw new Error('Unsupported clock message.')
  return 0x10000000|status<<16|a<<8|b
}

export type ClockFrame={
  token:number;at:(step:number)=>number;step:(time:number)=>number;end:number
  span:PlaybackSpan;loop:boolean
}

// Align to the audio render timeline. Work in absolute ticks and query both
// sides of the clock so a loop, tempo ramp or fader edit never rounds each
// interval independently. Skip late pulses after a stall instead of bursting.
export function clockSender(sink:MidiSink){
  let token:number|undefined,last=-Infinity,base=NaN
  function reset(){
    if(token!==undefined)sink.panic()
    token=undefined
    last=-Infinity
    base=NaN
  }
  function pump(frame:ClockFrame|undefined,now=performance.now()){
    if(token!==frame?.token)reset()
    if(!frame)return
    // Browser output timestamps can wobble by several milliseconds even on
    // a steady render clock. Filter that jitter without smoothing a real
    // seek, tempo jump or wrapped loop. Never accumulate tick durations.
    const measured=frame.at(frame.span.start)
    const delta=measured-base
    base=Math.abs(delta)<12?base+delta*.08:measured
    const correction=base-measured
    const horizon=now+128
    const next=Math.max(now-24,last+.01)
    const first=frame.step(next-correction)
    if(!Number.isFinite(first))return
    let pulse=Math.ceil(first*clockRate-1e-7)
    const events:TimedMidi[]=[]
    for(let i=0;i<36;i++,pulse++){
      const step=pulse/clockRate
      if(step>=frame.end-1e-8)break
      const when=frame.at(step)+correction
      if(!Number.isFinite(when)||when>horizon)break
      if(when<=last+Math.min(4,(frame.at(step+1/clockRate)+correction-when)*.35))continue
      const at=Math.max(when,now)
      if(token===undefined){
        token=frame.token
        const position=Math.floor(loopStep(step,frame.span,frame.loop)+1e-7)
        if(position>0){
          // MIDI song position is a 14-bit count of sixteenths.
          events.push({at,bytes:[pointer,position&127,(position>>7)&127]},{at,bytes:[resume]})
        }else events.push({at,bytes:[start]})
      }
      events.push({at,bytes:[tick]})
      last=when
    }
    if(events.length)sink.send(events)
  }
  return {pump,reset,close:()=>{reset();sink.close()}}
}

export function clockPhase(frame:ClockFrame,expected:number,at:number){
  const actual=frame.step(at)
  const a=loopStep(actual,frame.span,frame.loop),e=loopStep(expected,frame.span,frame.loop)
  const first=frame.span.repeat??frame.span.start
  const n=frame.span.end-first
  let error=e-a
  if(frame.loop&&e>=first&&a>=first&&Math.abs(error)>n*.5)error-=Math.sign(error)*n
  return error
}

type Host={
  start:(position:number,bpm?:number)=>number|undefined
  pause:()=>void
  tempo:(bpm:number)=>void
  frame:()=>ClockFrame|undefined
  playing:()=>boolean
}
export type Timing=(word:number,at:number)=>void

// Follow Start / Continue / Stop and Song Position, even on devices that
// transmit timing continuously. Only transport messages can start playback.
export function clockFollower(host:Host,offset:()=>number=()=>0){
  let bpm:number|undefined
  let running=false,next=0,lastTick=-Infinity,lastMessage=-Infinity,expected=0,count=0
  const stamps:number[]=[]
  function reset(){
    running=false
    count=0
    stamps.length=0
    bpm=undefined
    lastMessage=lastTick=-Infinity
  }
  function launch(at:number,position:number){
    const from=host.start(position,bpm)
    running=from!==undefined
    count=0
    expected=from??position
    next=expected
    lastMessage=at
  }
  function halt(){
    if(running&&host.playing())host.pause()
    running=false
  }
  function receive(word:number,at:number){
    if(!Number.isFinite(at))return
    const status=word>>16
    if(status===stop){halt();return}
    if(status===pointer){
      next=(word>>8&127)+128*(word&127)
      if(running)launch(at,next)
      return
    }
    if(status===start||status===resume){
      launch(at,status===start?0:next)
      return
    }
    if(status!==tick)return
    if(at-lastTick>550||at<lastTick){stamps.length=0;bpm=undefined}
    lastMessage=lastTick=at
    stamps.push(at)
    if(stamps.length>25)stamps.shift()
    if(stamps.length>=4){
      const n=stamps.length-1
      const tempo=(beats:number)=>2500*beats/(at-stamps[n-beats]!)
      const slow=tempo(n),fast=tempo(Math.min(6,n))
      const measured=Math.abs(fast-slow)>slow*.045?fast:slow
      if(measured>=10&&measured<=522) {
        const value=bpm===undefined||Math.abs(bpm-measured)>bpm*.045?measured:bpm+(measured-bpm)*.25
        bpm=Math.round(value*1000)/1000
      }
    }
    if(!running)return
    if(!host.playing()){running=false;return}
    const position=expected+count++/clockRate
    next=position+1/clockRate
    if(!bpm||count%6!==0)return
    const frame=host.frame()
    if(!frame)return
    // A bounded phase correction avoids hard seeks and retriggering notes
    // on jittery USB devices. Errors below 2 ms are within a render quantum.
    const error=clockPhase(frame,position,at-offset())
    const drift=Math.abs(error)*15/bpm<.002?0:Math.max(-.08,Math.min(.08,error*12/bpm))
    host.tempo(Math.min(522,Math.max(10,bpm*(1+drift))))
  }
  function check(now:number){
    if(running&&!host.playing())running=false
    if(now-lastMessage>750){
      if(running){halt();reset();return false}
      reset()
    }
    return true
  }
  return {receive,check,halt,get bpm(){return bpm},get running(){return running}}
}

// Keep only two bars at 4/4. Read by the open settings panel at display
// rate, independently of React and the transmission callback.
export function clockMonitor() {
  const times:number[]=[]
  let pulses=0,last='Waiting',position:number|undefined
  function clear(){times.length=0;pulses=0;position=undefined;last='Waiting'}
  function observe(word:number,at:number){
    switch(word>>16){
      case pointer:position=(word>>8&127)+128*(word&127);last='Position';break
      case start:clear();position=0;last='Start';break
      case resume:last='Continue';times.length=0;break
      case stop:last='Stop';break
      case tick:
        if(at-(times.at(-1)??at)>550)times.length=0
        if(at<(times.at(-1)??at))return
        if(last==='Waiting')last='Clock'
        times.push(at)
        if(times.length>193)times.shift()
        pulses++
        break
    }
  }
  function read(){
    const values=times.slice(1).map((time,i)=>time-times[i]!)
    const tail=values.slice(-24),mean=tail.reduce((a,b)=>a+b,0)/(tail.length||1)
    const deviation=tail.length?Math.max(...tail.map(v=>Math.abs(v-mean))):0
    return {values,pulses,last,position,bpm:mean?2500/mean:0,mean,deviation}
  }
  return {read,clear,observe}
}
