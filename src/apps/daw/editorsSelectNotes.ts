import { clamp, type Note } from './model'
import type { TimeRange } from './audioPlan'

const tick=(t:number)=>Math.round(t*960)
const keys={
  Pitch:(n:Note)=>n.pitch,
  'Pitch class':(n:Note)=>n.pitch%12,
  Length:(n:Note)=>tick(n.length),
  Velocity:(n:Note)=>Math.round(n.velocity*127),
  'Start time':(n:Note)=>tick(n.start),
  Color:(n:Note)=>n.color??0,
}
export type Criterion=keyof typeof keys
export const matchesNotes=Object.keys(keys) as Criterion[]
export function matchingNotes(notes:Note[],selected:Set<string>,kind:Criterion) {
  const key=keys[kind]
  const wanted=new Set<number>()
  for(const n of notes)if(selected.has(n.id))wanted.add(key(n))
  return new Set(notes.filter(n=>wanted.has(key(n))).map(n=>n.id))
}

// A shared pitch with a different note color is a distinct voice. The
// earlier draw order is deliberately kept for two exactly stacked notes.
export function overlappingNotes(notes:Note[],stacked=false) {
  const ordered=[...notes].sort((a,b)=>a.start-b.start||b.length-a.length)
  const result=new Set<string>()
  const until=new Map<string,number>()
  for(const n of ordered) {
    const key=n.channel+'/'+n.pitch+'/'+(n.color??0)+'/'+Number(!!n.slide)
    const end=n.start+n.length
    if(stacked) {
      const slot=key+'/'+Math.round(n.start*1e7)+'/'+Math.round(n.length*1e7)
      if(until.has(slot))result.add(n.id)
      else until.set(slot,end)
    } else {
      const previous=until.get(key)??0
      if(previous>n.start+1e-8)result.add(n.id)
      if(end>previous)until.set(key,end)
    }
  }
  return result
}

export function randomSelection(notes:Note[],before:Set<string>,add:boolean,random=Math.random()) {
  const result=add?new Set(before):new Set<string>()
  const available=add?notes.filter(n=>!before.has(n.id)):notes
  if(available.length)result.add(available[Math.floor(random*available.length)]!.id)
  return result
}

export function trimNotes(notes:Note[],area:TimeRange) {
  const result:Note[]=[]
  for(const n of notes) {
    const from=Math.max(area.start,n.start),to=Math.min(area.end,n.start+n.length)
    if(to-from>=1e-7)result.push({...n,start:from-area.start,length:to-from})
  }
  return result
}

export function noteStretchBounds(notes:Note[]) {
  let start=Infinity,end=0,max=0,min=127
  for(const n of notes) {
    start=Math.min(start,n.start)
    end=Math.max(end,n.start+n.length)
    max=Math.max(max,n.pitch)
    min=Math.min(min,n.pitch)
  }
  if(end<=start)return
  return {start,end,center:127.5-(max+min)/2}
}

export function stretchNotes(notes:Note[],area:TimeRange,target:number,snap=0,quarters=false,tick=1/24) {
  const width=area.end-area.start
  const free=(target-area.start)/width
  const ratio=quarters?Math.max(.25,Math.round(free*4)/4):snap?(Math.round(target/snap)*snap-area.start)/width:free
  const factor=clamp(ratio,Math.min(1,tick/width),Math.max(1,(1e6-area.start)/width))
  if(Math.abs(factor-1)<1e-10)return notes
  return notes.map(n=>({...n,start:area.start+(n.start-area.start)*factor,length:Math.max(1e-7,n.length*factor)}))
}

// Lasso points are in grid pixels, independent of scrolling. Intersect the
// polygon with each pitch once so a large imported score stays inexpensive.
export type PathPoint={x:number;y:number}
export function lassoNotes(notes:Note[],path:PathPoint[],px:number,row:number) {
  const result=new Set<string>()
  if(path.length<3)return result
  const cuts=new Map<number,number[]>()
  for(const n of notes) {
    let line=cuts.get(n.pitch)
    if(!line) {
      line=[]
      const y=(127.5-n.pitch)*row
      for(let i=0;i<path.length;i++) {
        const a=path[i]!,b=path[(i+1)%path.length]!
        if((a.y>y)!==(b.y>y))line.push(a.x+(b.x-a.x)*(y-a.y)/(b.y-a.y))
      }
      line.sort((a,b)=>a-b)
      cuts.set(n.pitch,line)
    }
    for(let i=1;i<line.length;i+=2)if(n.start*px<line[i]!&&(n.start+n.length)*px>line[i-1]!) {
      result.add(n.id)
      break
    }
  }
  return result
}

// When the full register cannot fit, center the densest playable region.
// A wide bass octave or distant slide should not open onto empty space.
export function pianoFocus(pitches:ArrayLike<number>,visible:number) {
  const rows=Math.max(1,Math.min(128,Math.floor(visible)-1))
  let low=127,high=0
  for(let pitch=0;pitch<128;pitch++)if(pitches[pitch]) {
    low=Math.min(low,pitch)
    high=pitch
  }
  if(high<low)return 60
  const center=(high+low)/2
  if(high-low<rows)return center
  let chosen=low,best=0
  for(let start=low;start<=high;start++) {
    if(!pitches[start])continue
    let end=start,total=0
    for(let n=start;n<=high&&n<start+rows;n++)if(pitches[n]) {
      total+=pitches[n]!
      end=n
    }
    const at=(start+end)/2
    if(total>best||total===best&&Math.abs(at-center)<Math.abs(chosen-center)) {
      chosen=at
      best=total
    }
  }
  return chosen
}
