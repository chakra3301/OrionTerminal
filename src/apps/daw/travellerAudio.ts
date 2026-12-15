import type { Channel } from './model'
import { scratchPhrase, type ScratchPhrase, type ScratchPoint } from './traveller'

const unit=(v:number)=>Math.max(0,Math.min(1,v))
const cubic=(p:number,q:number,t:number)=>t*(3*(1-t)*((1-t)*p+t*q)+t*t)

// Segment type and handles are on the point beginning each segment.
function segment(a:ScratchPoint,b:ScratchPoint,x:number) {
  const t=(x-a.x)/(b.x-a.x)
  let k=t
  switch(a.shape){
    case 2:k=.5-.5*Math.cos(t*Math.PI);break
    case 3:{
      const left=unit(3*(a.rightX??.042)/(b.x-a.x))
      const right=unit(1+3*(b.leftX??-.042)/(b.x-a.x))
      let lo=0,hi=1
      for(let n=0;n<16;n++){
        const m=(lo+hi)*.5
        if(cubic(left,right,m)<t)lo=m
        else hi=m
      }
      const u=(lo+hi)*.5,v=1-u
      return unit(v*v*v*a.y+3*v*u*(v*(a.y+3*(a.rightY??0))+u*(b.y+3*(b.leftY??0)))+u*u*u*b.y)
    }
    case 4:k=Math.sin(t*Math.PI*.5);break
    case 5:k=1-Math.cos(t*Math.PI*.5);break
    case 6:{
      // The tension handle is the curve height at half the segment time.
      const m=Math.max(.00001,Math.min(.99999,a.tension))
      const exponent=2*Math.log((1-m)/m)
      k=Math.abs(exponent)<1e-7?t:Math.expm1(t*exponent)/Math.expm1(exponent)
      break
    }
  }
  return unit(a.y+(b.y-a.y)*k)
}
export function scratchCurve(points:ScratchPoint[]){
  let i=0
  return (x:number)=>{
    if(x<points[i]!.x)i=0
    while(i+1<points.length&&points[i+1]!.x<=x)i++
    const a=points[i]!,b=points[i+1]
    return !b||x<=a.x?unit(a.y):segment(a,b,x)
  }
}

// FL stores note-synced scratch length in quarter notes (four sixteenths
// per unit at default meter). Absolute speed uses the selected region only.
export function scratchSeconds(s:ScratchPhrase,duration:number,bpm:number) {
  return s.absolute?duration*(s.end-s.start)/s.speed:60*s.steps/bpm
}
type Cached={source:AudioBuffer;key:string;audio:AudioBuffer}
const cache=new WeakMap<BaseAudioContext,Cached[]>()
const frames=8*1024*1024
const size=(b:AudioBuffer)=>b.length*b.numberOfChannels

// Rubber-band motion can reverse within one note. Evaluate both splines
// against source frames and cache only bounded, context-local PCM results.
export function prepareTraveller(ctx:BaseAudioContext,buffer:AudioBuffer,ch:Channel,pitch:number,bpm:number){
  if(!ch.traveller||pitch<0||pitch>=120)return
  const s=ch.traveller.keys[Math.round(pitch)]??scratchPhrase()
  const seconds=scratchSeconds(s,buffer.duration,bpm)
  if(!Number.isFinite(seconds)||seconds<=0)return
  const key=JSON.stringify([bpm,s])
  const list=cache.get(ctx)??[]
  const index=list.findIndex(row=>row.source===buffer&&row.key===key)
  if(index>=0){
    const row=list.splice(index,1)[0]!
    list.push(row)
    return row.audio
  }
  const channels=Math.min(2,buffer.numberOfChannels)
  const length=Math.max(1,Math.round(seconds*ctx.sampleRate))
  if(length*channels>frames)throw new Error('Shorten the scratch phrase or increase its speed.')
  let used=list.reduce((total,row)=>total+size(row.audio),0)
  while(list.length&&(list.length>=64||used+length*channels>frames))used-=size(list.shift()!.audio)
  const audio=ctx.createBuffer(channels,length,ctx.sampleRate)
  const src=Array.from({length:channels},(_,c)=>buffer.getChannelData(c))
  const out=Array.from({length:channels},(_,c)=>audio.getChannelData(c))
  const path=scratchCurve(s.path),level=scratchCurve(s.level)
  const attack=s.attack*ctx.sampleRate/1000
  let gate=0
  const smooth=1/(.01*ctx.sampleRate)
  let gain=s.gates[0]!.on?1:0
  for(let frame=0;frame<length;frame++){
    const t=frame/length
    while(gate+1<s.gates.length&&s.gates[gate+1]!.x<=t)gate++
    gain=unit(gain+(s.gates[gate]!.on?smooth:-smooth))
    const amplitude=gain*level(t)*(frame<attack?frame/attack:1)
    if(!amplitude)continue
    const position=(s.start+(s.end-s.start)*path(t))*(buffer.length-1)
    const a=Math.max(0,Math.min(buffer.length-1,Math.floor(position))),b=Math.min(buffer.length-1,a+1)
    for(let c=0;c<channels;c++){
      const x=src[c]![a]!
      out[c]![frame]=amplitude*(x+(src[c]![b]!-x)*(position-a))
    }
  }
  list.push({source:buffer,key,audio})
  cache.set(ctx,list)
  return audio
}
