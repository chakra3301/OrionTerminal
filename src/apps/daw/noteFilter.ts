import { fastCoefficients } from './oscFilter'
import { workletUrl } from './workletUrl'
import { clamp } from './model'
import type { Motion } from './expression'

// Fitted to isolated left/right impulse responses. The two note controls set
// the feedforward and feedback independently. At 44.1 kHz the response is
// a / (1 + (a - 1 - r) z^-1 + r z^-2), with exact bypass at the midpoint.
export function noteCoefficients(x:number,y:number,rate=44100) {
  return fastCoefficients(Math.min(1,x*2),Math.max(0,y-.5)*254/128,rate)
}

const loaded=new WeakSet<BaseAudioContext>()
const requested=new WeakMap<BaseAudioContext,Promise<void>>()
const processor='orion-note-xy'
const source=`
class NoteFilter extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [{name:"a",defaultValue:1},{name:"r",defaultValue:0}]
  }
  constructor(options) {
    super()
    this.before=new Float64Array(2)
    this.last=new Float64Array(2)
    this.stop=options.processorOptions.stop
  }
  process([input],[output],params) {
    if(currentTime>this.stop || !output.length)return false
    const {a,r}=params
    for(let side=0;side<output.length;++side) {
      const src=input[side]||input[0]
      const dest=output[side]
      let prev=this.last[side],before=this.before[side]
      for(let i=0;i<dest.length;++i) {
        const f=a.length===1?a[0]:a[i]
        const feedback=r.length===1?r[0]:r[i]
        const value=(src?src[i]:0)*f+(1+feedback-f)*prev-feedback*before
        before=prev
        prev=Math.min(256,Math.max(-256,value))
        dest[i]=prev
      }
      this.last[side]=prev
      this.before[side]=before
    }
    return true
  }
}
registerProcessor("orion-note-xy",NoteFilter)
`

export function prepareMotion(ctx:BaseAudioContext) {
  if(!ctx.audioWorklet||typeof AudioWorkletNode!=='function')return
  let pending=requested.get(ctx)
  if(!pending) {
    const url=workletUrl(source)
    pending=ctx.audioWorklet.addModule(url).then(()=>{loaded.add(ctx)}).catch(()=>{}).finally(()=>URL.revokeObjectURL(url))
    requested.set(ctx,pending)
  }
  return pending
}

export function noteFilter(stage:AudioNode,points:Motion[],start:number,stop:number) {
  const first=points[0]!
  if(!points.some(p=>p.x<.5||p.y>.5))return stage
  const ctx=stage.context
  const changing=points.some(p=>p.x!==first.x||p.y!==first.y)
  const initial=noteCoefficients(first.x,first.y,ctx.sampleRate)
  if(!changing) {
    const {a,r}=initial
    if(!a) {
      const mute=ctx.createGain()
      mute.gain.value=0
      return stage.connect(mute)
    }
    return stage.connect(ctx.createIIRFilter([a],[1,a-1-r,r]))
  }
  const node=loaded.has(ctx)?new AudioWorkletNode(ctx,processor,{
    outputChannelCount:[2],processorOptions:{stop:stop+.05},parameterData:initial,
  }):undefined
  const fallback=node?undefined:ctx.createBiquadFilter()
  function frame(x:number,y:number,time:number) {
    const {a,r}=noteCoefficients(x,y,ctx.sampleRate)
    const set=(p:AudioParam,value:number)=>{
      if(time===first.time)p.setValueAtTime(value,start)
      else p.linearRampToValueAtTime(value,start+(time-first.time))
    }
    if(node) {
      set(node.parameters.get('a')!,a)
      set(node.parameters.get('r')!,r)
    } else if(fallback) {
      // Some embedded offline contexts cannot instantiate AudioWorklet.
      const angle=Math.acos(clamp(1-a/(1+r),-1,1))
      const q=Math.max(.0001,Math.sin(angle)*(1+r)/(2*(1-r)))
      set(fallback.frequency,a===1&&!r?ctx.sampleRate/2:angle*ctx.sampleRate/(2*Math.PI))
      set(fallback.Q,20*Math.log10(q))
    }
  }
  frame(first.x,first.y,first.time)
  for(let i=1;i<points.length;i++) {
    const a=points[i-1]!,b=points[i]!
    const n=Math.max(1,Math.ceil(Math.max(Math.abs(a.x-b.x),Math.abs(a.y-b.y))*96))
    for(let j=1;j<=n;j++)frame(a.x+(b.x-a.x)*j/n,a.y+(b.y-a.y)*j/n,a.time+(b.time-a.time)*j/n)
  }
  return stage.connect(node??fallback!)
}
