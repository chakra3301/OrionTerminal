import { impulseLength } from './fxImpulse'
import { songLength, type Effect, type Mode, type Project } from './model'
import { tempoMap } from './tempo'

export const maxActiveEffects=512
export const maxDelayBytes=192*1024*1024
// A room synthesized by the worklet runs a fixed diffusion network. The
// Web Audio fallback uses stereo convolution with a generated impulse and
// carries the same cost as the general impulse processor.
export const roomBudget=64
export function roomCost(fx:Effect,worklet=true){
  if(fx.type==='reverb')return worklet&&fx.params?.native===1?1:2
  if(fx.type==='convolver')return 2
  return 0
}

// Storage reserved by the delay lines, independent of the current tap
// times. Include the offset lines that let left and right echoes diverge
// without accumulating offset every time they feed back.
export const chamberBytes=(rate:number)=>22*rate+4096

// FM returns sleep before their first input and after the tail falls
// silent. Count overlapping instruments, including the loop seam, when
// the total exceeds the playback limit. Reserve memory for all channels
// regardless. A layered rack can start children indirectly, so use the
// conservative total there, or if a heavily repeated score exceeds budget.
export function fmRoomPeak(p:Project,mode:Mode,tails:Map<string,number>){
  if(p.layers?.length)return tails.size
  const rows=new Map<string,{channels:Set<string>;through:number}>()
  let peak=0
  for(const pattern of p.patterns){
    const channels=new Set<string>()
    let through=0
    for(const n of pattern.notes)if(!n.muted&&tails.has(n.channel)){
      channels.add(n.channel)
      through=Math.max(through,n.start+n.length)
    }
    if(channels.size)rows.set(pattern.id,{channels,through})
    if(mode==='pattern')peak=Math.max(peak,channels.size)
  }
  if(mode==='pattern')return peak
  const clock=tempoMap(p),duration=clock.time(songLength(p))
  const clips=p.clips.filter(c=>!c.muted&&rows.has(c.pattern)).sort((a,b)=>a.start-b.start)
  const active=new Map<string,number>()
  let budget=500_000
  for(const shift of [-duration,0])for(const c of clips){
    const row=rows.get(c.pattern)!
    budget-=active.size+row.channels.size
    if(budget<0)return tails.size
    const start=shift+clock.time(c.start)
    const end=shift+clock.time(c.start+(p.triggerPatterns?Math.max(c.length,row.through):c.length))
    for(const [key,until] of active)if(until<=start)active.delete(key)
    for(const key of row.channels)active.set(key,Math.max(active.get(key)??-Infinity,end+tails.get(key)!))
    peak=Math.max(peak,active.size)
  }
  return peak
}

export function effectDelayBytes(fx:Effect,rate:number,worklet=true){
  const p=fx.params
  switch(fx.type){
    case 'delay':return 8*(p?.native===1&&worklet?Math.min(480000,Math.ceil(rate*8.5+8)):4*rate)
    case 'delay1':return 8*(Math.ceil(rate*8)+1)
    case 'delay3':return 8*(Math.ceil(rate*12.016)+8)
    case 'delaybank':{
      let active=0
      for(let i=0;i<8;i++)if(p?.['bank'+i+'on']??(i===0))active++
      const hz=p?.oversample?rate*2:rate
      return 8*active*(Math.min(384000,Math.ceil(hz*4))+Math.ceil(hz*.5)+2)
    }
    case 'reverb':{
      if(p?.native===1&&worklet)return chamberBytes(rate)
      // Generated impulse and browser copy, plus stereo predelay.
      const decay=p?.decay??(.34+2.5*fx.amount)
      return 8*rate*(.25+2*decay)
    }
    case 'convolver':{
      if(fx.impulsePath)return 8*.51*rate
      const duration=impulseLength(fx.impulse,p?.space??0,p?.time??1)
      return 8*rate*(.51+(p?.irPdc??0)/44100+2*duration)
    }
    case 'limiter':return p?.native===1?24*rate+8192:0
    // Four independent stereo bands with peak, time and RMS histories
    // plus the double-length stereo dry path.
    case 'maximus':return 28*rate*Float32Array.BYTES_PER_ELEMENT+65552
    case 'luxeverb':return 42*rate+4096
    case 'transporter':return Math.min(960000,Math.ceil(rate*16))*8
    case 'pitcher':return 40*2**Math.ceil(Math.log2(rate*.1+32))+32768
    case 'grossbeat':return 8*(Math.min(768000,Math.ceil(rate*12))+40)+131216
    default:return 0
  }
}
