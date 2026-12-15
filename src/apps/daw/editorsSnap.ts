import type { MeterMap } from './editorsMeter'

export type LocalSnap='Main'|'Line'|'Cell'|'Events'|'Markers'|number
type Edge={id:string;start:number;length:number}

// Use the same thresholds as the score renderer at low zoom. A larger
// time scale exposes finer divisions, down to the current project tick.
export function lineInterval(px:number,piano:boolean,beat:number,bar:number,ticks:number) {
  if(!Number.isFinite(px)||px<=0)return bar
  let size=Math.min(1,beat)
  while(size*px>=22&&size*.5*ticks>=1)size*=.5
  if(size*px>=(piano?3:5))return size
  if(beat*px>=3)return beat
  return bar*2**Math.max(0,Math.ceil(Math.log2(3/(bar*px))))
}

export function eventEdges(groups:(Edge[]|undefined)[],exclude?:Set<string>) {
  const edges=new Set<number>()
  for(const group of groups)if(group)for(const item of group) {
    if(exclude?.has(item.id))continue
    edges.add(item.start)
    edges.add(item.start+item.length)
  }
  return [...edges].sort((a,b)=>a-b)
}

export function nearEdge(points:number[],time:number,tolerance=Infinity) {
  let lo=0,hi=points.length
  while(lo<hi) {
    const mid=(lo+hi)>>>1
    if(points[mid]!<time)lo=mid+1
    else hi=mid
  }
  const left=points[lo-1],right=points[lo]
  const step=left===undefined||right!==undefined&&right-time<=time-left?right:left
  return step!==undefined&&Math.abs(step-time)<=tolerance?step:undefined
}

export function snapGrid(base:MeterMap,local:LocalSnap,main:number,px:number,piano:boolean,points:number[]) {
  const adaptive=local==='Line'||local==='Cell'
  const magnetic=local==='Events'||local==='Markers'
  const tick=1/base.ticksPerStep
  const size=(beat:number,bar:number)=>lineInterval(px,piano,beat,bar,base.ticksPerStep)
  const first=base.meters[0]!
  const step=typeof local==='number'?local:adaptive?size(first.beat,first.bar):magnetic?main||tick:main
  function interval(time:number,snap:number) {
    if(!snap||!adaptive)return base.interval(time,snap)
    const meter=base.at(time)
    return size(meter.beat,meter.bar)
  }
  const distance=9/px
  const edge=(time:number)=>magnetic?nearEdge(points,time,distance):undefined
  function quantize(time:number,snap:number,floor=false) {
    if(!snap)return base.quantize(time,0)
    if(magnetic)return edge(time)??base.quantize(time,0)
    if(!adaptive)return base.quantize(time,snap,floor)
    const meter=base.at(time)
    const span=size(meter.beat,meter.bar)
    // At distant zoom levels a visible line can represent multiple bars.
    // Reset its phase at each signature change, including shortened bars.
    const section=span>meter.bar?base.sections(Math.max(0,time),Math.max(0,time)+span)[0]:undefined
    const origin=section?.start??meter.start
    const left=origin+Math.floor((time-origin)/span+1e-8)*span
    const right=Math.min(left+span,section?.end??meter.next)
    return local==='Cell'||time<(left+right)/2?left:right
  }
  const map=adaptive||magnetic?{...base,interval,quantize}:base
  // Keep relative offsets for normal grid edits. Line, Cell and magnetic
  // modes snap absolute positions. A moved clip may align either edge.
  function delta(start:number,change:number,quantum:number,end?:number) {
    if(!quantum)return base.quantize(change,0)
    if(Math.abs(change)<1e-8)return 0
    if(magnetic) {
      const left=edge(start+change),right=end===undefined?undefined:edge(end+change)
      if(right!==undefined&&end!==undefined&&(left===undefined||Math.abs(right-end-change)<Math.abs(left-start-change)))
        return right-end
      return left!==undefined?left-start:base.quantize(change,0)
    }
    if(adaptive)return quantize(start+change,quantum)-start
    return Math.round(change/quantum)*quantum
  }
  return {map,step,delta,edge,magnetic,adaptive}
}
