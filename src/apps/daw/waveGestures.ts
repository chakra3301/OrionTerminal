import { clamp } from './model'
import { fitView, modify, type Region, type Span, type Wave } from './waveData'
import { moveCuts } from './waveSlices'

export type Paste = 'insert'|'replace'|'mix'|'splice'

// A splice uses the actual selection. In Edison replace/mix use clipboard
// duration, even for a single-frame selection or a cursor near the tail.
export function pasteAudio(region:Region, audio:Wave|undefined, mode:Paste):Region {
  if(!audio)throw new Error('Copy or cut some audio first.')
  const {wave,selection:[a,b]}=region
  const end=Math.min(wave.left.length,a+audio.left.length)
  const source:Region={...region,selection:[a,mode==='insert'?a:mode==='splice'?b:end]}
  const result=modify(source,'paste',0,audio)
  if(mode!=='mix')return moveCuts(source,result,'paste')
  for(let i=a;i<end;i++){
    result.wave.left[i]=wave.left[i]!+result.wave.left[i]!
    result.wave.right[i]=wave.right[i]!+result.wave.right[i]!
  }
  return {...result,cuts:region.cuts}
}

export function revealFrame(view:Span, frame:number, total:number):Span {
  if(frame>=view[0]&&frame<=view[1])return view
  const span=view[1]-view[0]
  const x=frame-span*(frame<view[0]?.12:.88)
  return fitView([x,x+span],total)
}

export function stepSelection(selection:Span, anchor:number|undefined, delta:number, total:number) {
  const [a,b]=selection
  const tail=anchor===undefined?delta<0?a:b:anchor===a?b:a
  const pos=clamp(tail+delta,0,total)
  const fixed=anchor??pos
  return {selection:[Math.min(fixed,pos),Math.max(fixed,pos)] as Span,pos}
}

// Read only the audible window, keeping scrub memory independent of WAV size.
// Adjacent Hann grains at half-width intervals sum to unity at steady speed.
export function scrubGrain(wave:Wave,center:number,backwards:boolean,outputL:Float32Array,outputR:Float32Array) {
  const half=outputL.length/2,step=backwards?-1:1
  for(let j=0;j<outputL.length;j++){
    const i=Math.round(center+(j-half)*step)
    const g=.5-.5*Math.cos(Math.PI*j/half)
    outputL[j]=(wave.left[i]??0)*g
    outputR[j]=(wave.right[i]??0)*g
  }
}

export function startScrub(ctx:AudioContext,wave:Wave,frame:()=>number) {
  const out=ctx.createGain()
  out.gain.value=.48
  out.connect(ctx.destination)
  const half=Math.max(12,Math.round(.024*wave.rate)),interval=half/wave.rate
  let time=ctx.currentTime,prev=frame(),backwards=false
  const tick=()=>{
    if(ctx.state!=='running')return
    const now=ctx.currentTime
    time=Math.max(time,now)
    if(time>now+.016)return
    const at=frame()
    if(prev!==at)backwards=at<prev
    const data=ctx.createBuffer(2,2*half,wave.rate)
    scrubGrain(wave,at,backwards,data.getChannelData(0),data.getChannelData(1))
    const voice=ctx.createBufferSource()
    voice.buffer=data
    voice.connect(out)
    voice.start(time)
    time+=interval
    prev=at
  }
  tick()
  const timer=setInterval(tick,10)
  return ()=>{
    clearInterval(timer)
    out.gain.setTargetAtTime(0,ctx.currentTime,.003)
    setTimeout(()=>out.disconnect(),22)
  }
}
