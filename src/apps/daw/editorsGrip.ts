import { clamp, type Note } from './model'
import { endOf, type Item } from './editorsTimeline'

const same=(a:number,b:number)=>Math.abs(a-b)<1e-7
const related=(a:Note,b:Note)=>a.channel===b.channel&&(a.color??0)===(b.color??0)&&!!a.slide===!!b.slide
const tone=(n:Note)=>n.pitch+':'+(n.fine??0)

export function neighborGlue(notes:Item[],hit:Note,side:'left'|'right'){
  const right=side==='right'
  const other=notes.find((n):n is Note=>'pitch' in n&&n.id!==hit.id&&related(n,hit)&&tone(n)===tone(hit)&&
    !!n.muted===!!hit.muted&&(right?same(n.start,endOf(hit)):same(endOf(n),hit.start)))
  if(!other||hit.length+other.length>1_000_000)return
  return {
    note:{...right?hit:other,length:hit.length+other.length},
    remove:new Set([right?other.id:hit.id]),
  }
}

// Resize all equal-duration voices of a chord, and keep any contiguous
// matching notes glued to their shared boundary. Never resize a ghost or an
// unrelated octave just because it happens to end on the same grid line.
export function jointResize(notes:Item[],hit:Note,side:'left'|'right',tick=1/24){
  const right=side==='right'
  const chord=notes.filter((n):n is Note=>'pitch' in n&&related(n,hit)&&same(n.start,hit.start)&&same(n.length,hit.length))
  const pitches=new Set(chord.map(tone))
  const next=notes.filter((n):n is Note=>'pitch' in n&&related(n,hit)&&pitches.has(tone(n))&&
    (right?same(n.start,endOf(hit)):same(endOf(n),hit.start)))
  if(!chord.length||chord.length+next.length<2)return
  const before=right?chord:next,after=right?next:chord
  let low=-(right?endOf(hit):hit.start),high=1_000_000+(right?-endOf(hit):-hit.start)
  for(const n of before){
    low=Math.max(low,Math.min(n.length,tick)-n.length)
    high=Math.min(high,1_000_000-n.length)
  }
  for(const n of after){
    low=Math.max(low,n.length-1_000_000,-n.start)
    high=Math.min(high,n.length-Math.min(n.length,tick))
  }
  return (dx:number)=>{
    const delta=clamp(dx,low,high)
    return [...before.map(n=>({...n,length:n.length+delta})),...after.map(n=>({...n,start:n.start+delta,length:n.length-delta}))]
  }
}

export function cycleArticulation(notes:Item[]):Item[]{
  return notes.map(n=>'pitch' in n?
    {...n,slide:!n.slide&&!n.portamento||undefined,portamento:!!n.slide||undefined}:n)
}

// Pointer capture can disappear when a floating editor is closed mid-hold.
export function gripTimer(node:Element,pointer:number,fire:()=>void,repeat=false) {
  let timer=0
  const stop=()=>clearTimeout(timer)
  const run=()=>{
    if(!node.isConnected||!node.hasPointerCapture(pointer)||!document.hasFocus())return
    fire()
    if(repeat)timer=window.setTimeout(run,660)
  }
  timer=window.setTimeout(run,520)
  return stop
}
