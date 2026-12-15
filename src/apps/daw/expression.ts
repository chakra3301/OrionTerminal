import { clamp, type Note } from './model'
import { hitInfo } from './channelSequence'
import { noteFilter } from './noteFilter'
import { layerOrigin } from './routingLayers'
import { channelBalance, panPair, velocityGain } from './levels'

export interface Motion {
  time:number // seconds from note-on
  cents:number // relative to the anchor key
  gain:number
  pan:number
  x:number
  y:number
}
export type Expression={points:Motion[];release:number}
type Key={note:Note;at:number}
type Group={active:Key[];previous?:Key}

function initial(n:Note):Motion {
  return {time:0,cents:n.fine??0,gain:velocityGain(n.velocity),pan:n.pan??0,x:n.modX??.5,y:n.modY??.5}
}

function blend(a:Motion,b:Motion,amount:number) {
  return {
    time:a.time+(b.time-a.time)*amount,cents:a.cents+(b.cents-a.cents)*amount,
    gain:a.gain+(b.gain-a.gain)*amount,pan:a.pan+(b.pan-a.pan)*amount,
    x:a.x+(b.x-a.x)*amount,y:a.y+(b.y-a.y)*amount,
  }
}

export function motionAt(points:Motion[],time:number):Motion {
  let a=0,b=points.length
  while(a<b) {
    const mid=(a+b)>>>1
    if(points[mid]!.time<=time)a=mid+1
    else b=mid
  }
  const left=points[Math.max(0,a-1)]!,right=points[a]
  return a&&right?blend(left,right,(time-left.time)/(right.time-left.time)):{...left,time}
}

// A slide changes the chord already sounding in its channel and color.
// The top pitch is the reference and the other pitches keep their intervals.
// A later slide takes over at the current offset, including mid-transition.
export function expressions(entries:Key[],seconds:number,result:Map<Note,Expression>) {
  const groups=new Map<string,Group>()
  function path(n:Note) {
    let item=result.get(n)
    if(!item) {
      item={points:[initial(n)],release:n.release??.5}
      result.set(n,item)
    }
    return item.points
  }
  const hasSlides=entries.some(e=>e.note.slide)
  const hasPortamento=entries.some(e=>e.note.portamento)
  let budget=500_000
  for(const key of entries) {
    const {note:n,at}=key
    if(!n.slide&&(n.fine||n.modX!==undefined||n.modY!==undefined||n.release!==undefined))path(n)
    if(!hasSlides&&!hasPortamento)continue
    const id=JSON.stringify([n.channel,n.color??0,layerOrigin(n)])
    let group=groups.get(id)
    if(!group)groups.set(id,group={active:[]})
    if(!n.slide) {
      const prev=group.previous
      if(n.portamento&&prev) {
        const points=path(n)
        const to=points[0]!
        const offset=motionAt(path(prev.note),Math.min(prev.note.length,at-prev.at)*seconds).cents
        points[0]={...to,cents:100*(prev.note.pitch-n.pitch)+offset}
        points.push({...to,time:(hitInfo(n)?.glide??.15)*seconds})
      }
      group.previous=key
      if(hasSlides)group.active.push(key)
      continue
    }
    budget-=group.active.length
    if(budget<0)throw new Error('Too many overlapping slide notes in one pattern.')
    group.active=group.active.filter(e=>e.at+e.note.length>at)
    if(!group.active.length)continue
    let highest=-Infinity
    const targets=group.active.map(e=>{
      const points=path(e.note)
      const last=motionAt(points,(at-e.at)*seconds)
      const key=e.note.pitch*100+last.cents-(e.note.fine??0)
      highest=Math.max(highest,key)
      return {last,points}
    })
    const dest=initial(n)
    for(const {last,points} of targets) {
      while(points.length&&points[points.length-1]!.time>=last.time)points.pop()
      points.push(last,{...dest,time:last.time+n.length*seconds,cents:last.cents+n.pitch*100-highest})
    }
  }
}

const factor=Math.LN2/1200
// Integrate rate over a linear cents glide. Phase and sample offsets after
// seeking must account for the entire bend, even if it ended before the seek.
export function sampleTime(points:Motion[],elapsed:number) {
  let total=0
  for(let i=0;i<points.length;i++) {
    const a=points[i]!,b=points[i+1]
    if(a.time>=elapsed)break
    const dt=Math.min(b?.time??elapsed,elapsed)-a.time
    const exponent=b?factor*(b.cents-a.cents)*dt/(b.time-a.time):0
    total+=dt*Math.exp(a.cents*factor)*(Math.abs(exponent)<1e-9?1:Math.expm1(exponent)/exponent)
  }
  return total
}

export function playbackTime(points:Motion[],samples:number) {
  for(let i=0;i<points.length;i++) {
    const a=points[i]!,b=points[i+1]
    const rate=Math.exp(a.cents*factor)
    if(!b)return a.time+samples/rate
    const dt=b.time-a.time
    const k=factor*(b.cents-a.cents)/dt
    const distance=rate*(Math.abs(k)<1e-10?dt:Math.expm1(k*dt)/k)
    if(samples<=distance)return a.time+(Math.abs(k)<1e-10?samples/rate:Math.log1p(samples*k/rate)/k)
    samples-=distance
  }
  return samples
}

export function motionWindow(expr:Expression,elapsed:number,duration:number) {
  const points=[motionAt(expr.points,elapsed)]
  for(const p of expr.points) {
    if(p.time<=elapsed)continue
    if(p.time>elapsed+duration) {
      points.push(motionAt(expr.points,elapsed+duration))
      break
    }
    points.push(p)
  }
  return points
}

export function bend(source:OscillatorNode|AudioBufferSourceNode,points:Motion[],start:number) {
  const zero=points[0]!.time
  if('playbackRate' in source) {
    const rate=source.playbackRate.value
    for(const p of points) {
      const value=clamp(rate*Math.exp(p.cents*factor),.000001,1024)
      if(p.time===zero)source.playbackRate.setValueAtTime(value,start)
      else source.playbackRate.exponentialRampToValueAtTime(value,start+(p.time-zero))
    }
  } else {
    const detune=source.detune.value
    for(const p of points) {
      if(p.time===zero)source.detune.setValueAtTime(detune+p.cents,start)
      else source.detune.linearRampToValueAtTime(detune+p.cents,start+(p.time-zero))
    }
  }
}

export function modulate(stage:AudioNode,points:Motion[],pan:number,velocity:number,start:number,stop:number,filtered=false) {
  const initial=points[0]!
  const ctx=stage.context
  const first=initial.time
  const ratio=1/Math.max(.000001,velocityGain(velocity))
  if(points.some(p=>Math.abs(p.gain*ratio-1)>1e-8)) {
    const gain=ctx.createGain()
    gain.gain.setValueAtTime(initial.gain*ratio,start)
    for(const p of points.slice(1))gain.gain.linearRampToValueAtTime(p.gain*ratio,start+(p.time-first))
    stage=stage.connect(gain)
  }
  if(!filtered)stage=noteFilter(stage,points,start,stop)
  const stereo=pan||points.some(p=>p.pan)?channelBalance(ctx,stage):undefined
  if(!stereo)return stage
  const set=(param:AudioParam,value:number,at:number)=>{
    if(at===first)param.setValueAtTime(value,start)
    else param.linearRampToValueAtTime(value,start+(at-first))
  }
  const frame=(p:Motion)=>{
    const pair=panPair(clamp(pan+p.pan,-1,1))
    stereo.params.forEach((v,i)=>set(v,pair[i]!,p.time))
  }
  frame(initial)
  for(let i=1;i<points.length;i++) {
    const a=points[i-1]!,b=points[i]!
    const count=Math.ceil(Math.max(1,Math.abs(a.pan-b.pan)*12))
    for(let j=1;j<=count;j++)frame(j===count?b:blend(a,b,j/count))
  }
  return stereo?.output??stage
}
