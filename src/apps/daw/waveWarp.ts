import { clamp } from './model'
import { maxFrames, modify, regionOf, type Region, type Wave } from './waveData'
import { cutList } from './waveSlices'
import type { PitchBlock } from './wavePitch'

// All positions are PCM frames. Endpoints are pinned to input and output
// boundaries, so forward and inverse maps also work after a length change.
export type Marker={source:number;out:number;role?:'shift'|'groove'|'downbeat'}
export type Tune={blocks:PitchBlock[];markers:Marker[];transpose:number;contour?:{line:Float32Array;hop:number}}
export const outputLength=(markers:Marker[])=>markers[markers.length-1]!.out
export function straight(total:number,interior:number[]=[]) {
  const frames=new Set([0,total,...interior.filter(n=>n>0&&n<total)])
  return Array.from(frames).sort((a,b)=>a-b).map(source=>({source,out:source}))
}

export function warpAt(points:Marker[],frame:number,inverse=false) {
  const x=inverse?'out':'source',y=inverse?'source':'out'
  let low=0,high=points.length-1
  while(high-low>1) {
    const mid=(low+high)>>1
    if(points[mid]![x]<=frame)low=mid
    else high=mid
  }
  const a=points[low]!,b=points[high]!
  return a[y]+(b[y]-a[y])*clamp((frame-a[x])/(b[x]-a[x]),0,1)
}

export function addMarker(points:Marker[],frame:number) {
  const out=Math.round(frame)
  const source=Math.round(warpAt(points,out,true))
  if(points.some(m=>m.source===source||m.out===out))return points
  return [...points,{source,out}].sort((a,b)=>a.source-b.source)
}

export function moveMarker(points:Marker[],i:number,frame:number,gap=1) {
  const current=points[i]!
  if(i<1||i>=points.length-1)return points
  const low=Math.min(current.out,points[i-1]!.out+gap)
  const high=Math.max(current.out,points[i+1]!.out-gap)
  const out=clamp(Math.round(frame),low,high)
  return points.map((m,k)=>k===i?{...m,out}:m)
}

export function stretchTo(points:Marker[],length:number,limit=maxFrames) {
  length=Math.round(length)
  if(!Number.isSafeInteger(length)||length<points.length-1||length>limit)
    throw new Error('Choose a length that fits every marker and the 96 MiB sample limit.')
  const ratio=length/outputLength(points)
  let last=-1
  return points.map(({source,out,role},i)=>{
    last=clamp(Math.round(out*ratio),last+1,length-(points.length-1-i))
    return role?{source,out:last,role}:{source,out:last}
  })
}

// Resolve collisions by keeping the hit closest to a grid line. A marker
// skipped by the grid stays in place, so fast grace notes keep their order.
export function alignMarkers(points:Marker[],step:number,gap:number) {
  let origin=0
  const moves=new Map<number,number>()
  for(let i=1;i<points.length-1;i++) {
    const out=points[i]!.out
    if(points[i]!.role==='downbeat'){origin=out;continue}
    const target=origin+Math.round((out-origin)/step)*step
    if(target<points[i-1]!.out+gap||target>points[i+1]!.out-gap)continue
    const prev=moves.get(target)
    if(!prev||Math.abs(points[prev]!.out-target)>Math.abs(out-target))moves.set(target,i)
  }
  const result=points.slice()
  for(const [out,i] of moves)result[i]={...points[i]!,out:Math.round(out)}
  return result
}

export function insertTuned(region:Region,rendered:Wave,markers:Marker[]):Region {
  const [a,b]=regionOf(region)
  const delta=rendered.left.length-(b-a)
  const result=a===0&&b===region.wave.left.length?{wave:rendered,selection:[0,rendered.left.length] as [number,number]}
    :modify({...region,selection:[a,b]},'paste',0,rendered)
  if(region.selection[0]===region.selection[1])result.selection=[0,0]
  if(region.cuts?.length)result.cuts=cutList(region.cuts.map(frame=>
    frame<a?frame:frame>=b?frame+delta:a+warpAt(markers,frame-a)),result.wave.left.length)
  return result
}
