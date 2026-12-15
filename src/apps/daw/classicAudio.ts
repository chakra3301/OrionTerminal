import { scheduled, type SetValue } from './audioAutomation'
import { gain, smooth } from './audioNodes'
import { makePoiDelay } from './classicDelay'
import { isLegacy } from './classicLegacy'
import { legacyLevel, legacyTail, legacyVolume, playLegacy } from './classicLegacyAudio'
import { isAnalog } from './classicAnalog'
import { analogLevel, analogRelease, analogVolume, keplerRelease, playAnalog } from './classicOscillators'
import { classicIndex, defaultClassic, isClassic, type ClassicParameter, type ClassicPatch } from './classicSynth'
import { bend, type Motion } from './expression'
import { type Channel } from './model'
import { playStrings, playToxic, toxicRelease } from './classicVoices'

type Point={time:number;value:number;jump:boolean}
type Link={param:AudioParam;map:(x:number)=>number}
const patch=(c:Channel)=>c.classic??defaultClassic(isClassic(c.voice)?c.voice:'boobass')

export function bassBandDb(i:number,x:number) {
  const u=2*x-1
  if(i===0)return (u>0?14.8:12.2)*u+Math.min(0,u)**3*10
  if(i===1)return 7.8*u+Math.min(0,u)**3*13
  return (u<0?6:9)*u
}
export const classicVolume=(x:number,kind:string)=>x===0?0:10**((kind==='sakura'?x>.5?1.8:5:3)*(x-.5))

// Host strips own the continuous output controls. Oscillator parameters
// without a shared AudioParam are sampled at the beginning of each note.
export class ClassicStrip {
  readonly input:GainNode
  readonly kind:ClassicPatch['kind']
  private params=new Map<number,Link>()
  private events=new Map<number,Point[]>()
  private values:number[]
  private nodes:AudioNode[]=[]
  private stopDelay?:()=>void
  constructor(private ctx:BaseAudioContext,ch:Channel,target:AudioNode,private bpm=120) {
    const p=patch(ch)
    this.kind=p.kind
    this.values=p.values.slice()
    this.input=gain(ctx,1)
    this.nodes.push(this.input)
    let last:AudioNode=this.input
    if(p.kind==='boobass'){
      for(const [i,freq] of [194,413,1810].entries()){
        const node=ctx.createBiquadFilter()
        node.type=i===0?'lowshelf':'peaking'
        node.frequency.value=freq
        node.Q.value=i===1?.42:.56
        this.nodes.push(node)
        this.params.set(i,{param:node.gain,map:x=>bassBandDb(i,x)})
        last=last.connect(node)
      }
    }else if(isLegacy(p.kind)){
      const k=p.kind,index=legacyLevel(k)
      if(index>=0)this.params.set(index,{param:this.input.gain,map:x=>legacyVolume(k,x)})
    }else if(isAnalog(p.kind))this.params.set(analogLevel(p.kind),{param:this.input.gain,map:x=>analogVolume(p.kind,x)})
    else this.params.set(0,{param:this.input.gain,map:x=>classicVolume(x,p.kind)})
    if(p.kind==='poizone')this.stopDelay=makePoiDelay(ctx,this.input,target,this.params,this.nodes,()=>this.bpm)
    for(const [i,link] of this.params)link.param.value=link.map(this.values[i]!)
    last.connect(target)
  }
  update(ch:Channel,bpm=this.bpm){
    const next=patch(ch).values
    const sync=this.kind==='poizone'&&this.bpm!==bpm
    this.bpm=bpm
    for(const [i,link] of this.params)if(this.values[i]!==next[i]||sync&&(i===32||i===33))
      smooth(link.param,link.map(next[i]!),false,this.ctx.currentTime)
    this.values=next.slice()
    this.events.clear()
  }
  bindings(key:ClassicParameter) {
    const param=this.params.get(classicIndex(key))
    return param?{params:[param]}:{strike:this.control(key)}
  }
  control(key:ClassicParameter):SetValue {
    const i=classicIndex(key)
    return (value,time,jump)=>{
      const link=this.params.get(i)
      if(link){scheduled(link.param,link.map(value),time,jump);return}
      const list=this.events.get(i)??[]
      if(list.length&&list.at(-1)!.time>time)list.length=0
      if(list.length>=65536)throw new Error('Reduce instrument automation density.')
      list.push({time,value,jump})
      this.events.set(i,list)
    }
  }
  snapshot(time:number){
    const values=this.values.slice()
    for(const [index,points] of this.events){
      let lo=0,hi=points.length
      while(lo<hi){
        const mid=(lo+hi)>>>1
        if(points[mid]!.time>time)hi=mid
        else lo=mid+1
      }
      const a=points[lo-1],b=points[lo]
      if(a)values[index]=!b||b.jump?a.value:a.value+(b.value-a.value)*(time-a.time)/(b.time-a.time)
    }
    return values
  }
  destroy(){this.stopDelay?.();this.stopDelay=undefined;for(const node of this.nodes)node.disconnect();this.events.clear()}
}
export function classicChannel(c:Channel,time:number,strip?:ClassicStrip):Channel {
  const p=patch(c)
  const classic={...p,values:strip?.snapshot(time)??p.values}
  const v=classic.values
  const tail=isLegacy(p.kind)?legacyTail(classic):p.kind==='kepler'?v[25]!>=.5?.012:6*keplerRelease(v[29]!):
    p.kind==='poizone'?6*analogRelease(v[25]!):p.kind==='sawer'?6*(.02+analogRelease(v[5]!)):
    p.kind==='boobass'?.015:p.kind==='sakura'?.05+2.8*v[43]!**3:6*toxicRelease(v[6]!)
  return {...c,classic,release:Math.max(tail,c.release)}
}

type Source=OscillatorNode|AudioBufferSourceNode
export type ClassicNote={
  ctx:BaseAudioContext;out:AudioNode;patch:ClassicPatch
  hz:number;start:number;stop:number;duration:number;elapsed:number;played:number
  motion?:Motion[]
}
// A vibrating electric bass string has an asymmetric pick position and a
// pickup-dependent harmonic null. Its upper harmonics die away more quickly.
export const bassFundamental=(hz:number)=>hz*.25*1.003
function playBass({ctx,out,hz,start,stop,elapsed,played,motion}:ClassicNote) {
  const sources:Source[]=[]
  const fundamental=bassFundamental(hz)
  for(let j=1;j<=9;j++){
    const freq=fundamental*j*Math.sqrt(1+.00008*j*j)
    if(freq>ctx.sampleRate*.45)continue
    const osc=ctx.createOscillator()
    const env=gain(ctx,0)
    const pick=Math.sin(j*.43)
    const pickup=.4+.6*Math.cos(.18*j)
    const level=.158*pick*pickup/(1+.061*j*j)*Math.min(1,1200/freq)
    const decay=1/(.58+.16*j+.085*j*j)
    const attack=.0012
    const amount=(t:number)=>level*Math.min(1,t/attack)*Math.exp(-t/decay)
    env.gain.setValueAtTime(amount(elapsed),start)
    const top=Math.max(0,attack-elapsed)
    if(top>0)env.gain.linearRampToValueAtTime(amount(attack),start+top)
    env.gain.setTargetAtTime(0,start+top,decay)
    const phase=2*Math.PI*played*freq+.2*(j-1)
    osc.setPeriodicWave(ctx.createPeriodicWave([0,Math.sin(phase)],[0,Math.cos(phase)],{disableNormalization:true}))
    osc.frequency.value=freq
    osc.detune.setValueAtTime(15*Math.exp(-elapsed*55),start)
    osc.detune.setTargetAtTime(0,start,.018)
    if(motion)bend(osc,motion,start)
    osc.connect(env).connect(out)
    osc.start(start)
    osc.stop(stop)
    sources.push(osc)
  }
  return sources
}

export function playClassic(ctx:BaseAudioContext,amp:AudioNode,c:Channel,hz:number,start:number,stop:number,
  elapsed:number,duration:number,played:number,motion?:Motion[],strip?:ClassicStrip) {
  const p=patch(c)
  const out=strip||p.kind==='boobass'?amp:gain(ctx,isLegacy(p.kind)?
    legacyVolume(p.kind,p.values[legacyLevel(p.kind)]!):isAnalog(p.kind)?
    analogVolume(p.kind,p.values[analogLevel(p.kind)]!):classicVolume(p.values[0]!,p.kind))
  if(out!==amp)out.connect(amp)
  const note={ctx,out,patch:p,hz,start,stop,duration,elapsed,played,motion}
  if(isLegacy(p.kind))return playLegacy(note)
  if(isAnalog(p.kind))return playAnalog(note)
  return p.kind==='boobass'?playBass(note):p.kind==='sakura'?playStrings(note):playToxic(note)
}
