import { clamp, uid, type Note } from './model'
import { outputLength, warpAt, type Tune } from './waveWarp'
import type { PitchBlock } from './wavePitch'
import type { Wave } from './waveData'

export const neutral={variation:100,transition:0,vibrato:0,rateHz:5.5,gain:0}
export type Expression=Partial<typeof neutral>
export type Modulation=keyof Expression
export function hasMotion(n:PitchBlock) {
  return n.target!==n.pitch||!!n.gain||!!n.vibrato||!!n.transition||(n.variation??100)!==100
}

function tracked(tune:Tune,frame:number,n:PitchBlock) {
  const trace=tune.contour
  if(!trace)return n.pitch
  const index=frame/trace.hop-.5
  const at=Math.floor(index)
  const left=trace.line[at],right=trace.line[at+1]
  if(!left||!right)return left||right||n.pitch
  if(Math.abs(left-right)>1.5)return index-at<.5?left:right
  return left+(right-left)*(index-at)
}
function smooth(t:number) {
  return t*t*(3-2*t)
}

// Evaluate the same curve for the overlay and the synthesis grains. Pitch
// tracking lives in source time, while the vibrato oscillator runs in output
// time, so stretching a word will not change the requested vibrato rate.
export function contourAt(tune:Tune,index:number,frame:number,rate:number,out:number) {
  const n=tune.blocks[index]
  if(!n||n.start>frame||n.end<=frame)return {shift:tune.transpose,gain:1}
  const pitch=tracked(tune,frame,n)
  const drift=clamp(pitch-n.pitch,-4,4)
  let shift=n.target-n.pitch+drift*((n.variation??100)*.01-1)
  if(n.vibrato) {
    const t=(out-warpAt(tune.markers,n.start))/rate
    const remain=(warpAt(tune.markers,n.end)-out)/rate
    const fade=clamp(Math.min(t,remain)/.028,0,1)
    shift+=n.vibrato/100*Math.sin(2*Math.PI*(n.rateHz??5.5)*t)*fade
  }
  const prev=tune.blocks[index-1],next=tune.blocks[index+1]
  const into=Math.max(n.transition??0,prev?.transition??0)*rate/2000
  const away=Math.max(n.transition??0,next?.transition??0)*rate/2000
  if(prev&&into&&n.start-prev.end<rate*.025) {
    const width=Math.min(into,(n.end-n.start)/2)
    if(frame<n.start+width)shift+=(prev.target-n.target)*.5*smooth(1-(frame-n.start)/width)
  }
  if(next&&away&&next.start-n.end<rate*.025) {
    const width=Math.min(away,(n.end-n.start)/2)
    if(frame>n.end-width)shift+=(next.target-n.target)*.5*smooth(1-(n.end-frame)/width)
  }
  return {shift:tune.transpose+clamp(shift,-18,18),gain:n.gain?10**(n.gain/20):1}
}

// Convert detected monophonic regions, not short analysis hops, to a score.
// Preserve edited note centers, warp timing and loudness relative to the
// strongest note. The host assigns the destination channel.
export function melodyScore(tune:Tune,wave:Wave,bpm:number,channel:string) {
  const factor=bpm/(15*wave.rate)
  const length=clamp(outputLength(tune.markers)*factor,1/1024,1_000_000)
  const levels=tune.blocks.map(n=>{
    let energy=0
    for(let i=n.start;i<n.end;i++)energy+=wave.left[i]!**2+wave.right[i]!**2
    return Math.sqrt(energy/(2*Math.max(1,n.end-n.start)))*10**((n.gain??0)/20)
  })
  const loudest=levels.reduce((a,b)=>Math.max(a,b),1e-7)
  const notes:Note[]=tune.blocks.map((n,i)=>{
    const exact=clamp(n.target+tune.transpose,0,127)
    const pitch=Math.round(exact),fine=Math.round(100*(exact-pitch))
    const start=clamp(warpAt(tune.markers,n.start)*factor,0,length-1e-7)
    const end=clamp(warpAt(tune.markers,n.end)*factor,start+1e-7,length)
    return {id:uid(),channel,pitch,...(fine?{fine}:{}),start,length:Math.max(1e-7,end-start),
      velocity:.16+.72*Math.sqrt(levels[i]!/loudest)}
  })
  return {notes,length}
}
