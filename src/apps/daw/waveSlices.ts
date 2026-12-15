import { allFrames, audibleSpan, peakOf, regionOf, zeroCrossing, type Operation, type Region, type Span, type Wave } from './waveData'

export const maxSlices = 64

export function cutList(positions:number[], total:number) {
  return [...new Set(positions.map(Math.round).filter(n=>n>0 && n<total))].sort((a,b)=>a-b).slice(0,maxSlices-1)
}

export function equalCuts(wave:Wave,count:number) {
  const n=Math.min(Math.round(count),wave.left.length,maxSlices)
  return cutList(Array.from({length:n-1},(_,i)=>(i+1)*wave.left.length/n),wave.left.length)
}

export function slices(wave:Wave,cuts:number[]):Span[] {
  const points=[0,...cutList(cuts,wave.left.length),wave.left.length]
  return points.slice(1).map((end,i)=>[points[i]!,end])
}

// Short stereo RMS windows track attacks even in a compressed drum loop. Compare
// with a rolling envelope and discard nearby weaker attacks from the same hit.
export function onsetCuts(wave:Wave,sensitivity:number,limit=maxSlices-1) {
  const {left,right,rate}=wave
  const peak=peakOf(wave)
  if (peak<1e-5) return []
  const size=Math.max(1,Math.round(.004*rate))
  const spacing=(.115-.09*sensitivity)*rate
  const threshold=peak*(.065-.06*sensitivity)
  const candidates:{frame:number;strength:number}[]=[]
  let envelope=0
  for (let start=0; start<left.length; start+=size) {
    const end=Math.min(left.length,start+size)
    let sum=0
    for (let i=start;i<end;i++) sum+=left[i]!**2+right[i]!**2
    const rms=Math.sqrt(sum/(end-start)/2)
    const strength=rms-envelope*(2.1-sensitivity*.95)
    if (strength>threshold && start>=spacing && start<left.length-spacing) candidates.push({frame:start,strength})
    envelope=Math.max(rms,envelope*.9)
  }
  candidates.sort((a,b)=>b.strength-a.strength)
  const cuts:number[]=[]
  const buckets=new Map<number,number>()
  for (const {frame} of candidates) {
    let aligned=zeroCrossing(wave,frame)
    // Recenter an isolated attack on its first audible sample. This keeps
    // short hits pinned even when a time warp changes the following decay.
    const amplitude=(k:number)=>Math.max(Math.abs(left[k]!),Math.abs(right[k]!))
    let max=0
    for(let i=frame;i<frame+size;i++)max=Math.max(max,amplitude(i))
    const edge=max*.05
    let pos=frame-size
    while(pos<frame+size&&amplitude(pos)<edge)pos++
    if(pos>frame-size&&pos<frame+size)aligned=pos
    const slot=Math.floor(aligned/spacing)
    if([slot-1,slot,slot+1].some(k=>Math.abs((buckets.get(k)??-Infinity)-aligned)<spacing))continue
    cuts.push(aligned)
    buckets.set(slot,aligned)
    if (cuts.length>=limit)break
  }
  return cuts.sort((a,b)=>a-b)
}

// Markers follow the same sample boundaries through ordinary waveform edits.
export function moveCuts(previous:Region, next:Region, op:Operation) {
  const cuts=previous.cuts
  if (!cuts?.length) return next
  const newTotal=next.wave.left.length
  const delta=newTotal-previous.wave.left.length
  const bounds=op==='trim'?audibleSpan(previous.wave):
    op==='cut'||op==='paste'||op==='insertSilence'?previous.selection:regionOf(previous)
  const [a,b]=bounds
  const mapped=cuts.map(pos=>{
    if (op==='trim'||op==='crop')return pos-a
    if (op==='insertSilence')return pos>=a?pos+delta:pos
    if (pos<a)return pos
    if (op==='reverse')return pos>b?pos:a+b-pos
    if (pos>=b)return pos+delta
    if (op==='speed')return pos+(pos-a)*delta/(b-a)
    if (op==='cut'||op==='paste')return pos===a?a:0
    return pos
  })
  return {...next,cuts:cutList(mapped,newTotal)}
}

export function sliceAt(wave:Wave,cuts:number[],position:number) {
  return slices(wave,cuts).find(([a,b])=>a<=position && position<b) ?? allFrames(wave)
}
