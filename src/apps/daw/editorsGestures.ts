import { clamp, type Note } from './model'
import { endOf, quantize, rowOf, split, transform, type Item } from './editorsTimeline'

type Point={row:number;time:number}
type Align=(item:Item,step:number)=>number
function boundary(item:Item,at:number,align?:Align){
  if(!align||at<=item.start||at>=endOf(item))return at
  const matched=align(item,at)
  return matched>item.start+1e-7&&matched<endOf(item)-1e-7?matched:at
}
export function slices(items:Item[],a:Point,b:Point,snap:number,diagonal:boolean,length:(i:Item)=>number,grid=quantize,trim=false,align?:Align) {
  const low=Math.min(a.row,b.row),high=Math.max(a.row,b.row)
  const result:Item[]=[]
  for(const item of items) {
    const row=rowOf(item)
    if(row<low||row>high)continue
    const fraction=diagonal&&a.row!==b.row?(row-a.row)/(b.row-a.row):0
    const at=grid(a.time+(b.time-a.time)*fraction,snap)
    const parts=split(item,boundary(item,at,align),length(item))
    if(parts.length!==2)continue
    if(!trim)result.push(...parts)
    else result.push(parts[0]!.length>=parts[1]!.length?parts[0]!:{...parts[1]!,id:item.id})
  }
  return result
}

// Ripple the opposite boundary in source time. The edge under the pointer
// stays attached to the same material, unlike ordinary non-destructive trim.
export function ripple(item:Item,dx:number,edge:'left'|'right',period:number,tick=1/24) {
  if('pitch' in item)return item
  const min=Math.min(tick,item.length)
  if(edge==='left') {
    const start=clamp(item.start+dx,Math.max(0,endOf(item)-1_000_000),Math.min(1_000_000,endOf(item)-min))
    return {...transform(item,item.start-start,'right',period,min),start}
  }
  const shift=clamp(dx,min-item.length,1_000_000-item.length)
  const amount=period&&'pattern' in item?shift:clamp(shift,(item.offset??0)-1_000_000,item.offset??0)
  return transform(transform(item,amount,'right',period,min),amount,'slip',period,min)
}

// Rescale clip placement around the first start, preserving all source
// offsets, lengths and internal automation. Alt locks to quarter ratios.
export function rescaleClips(items:Item[],anchor:number,edge:number,target:number,quarters:boolean) {
  if(edge<=anchor)return items
  const raw=(target-anchor)/(edge-anchor)
  let last=anchor
  for(const item of items)last=Math.max(last,item.start)
  const maximum=last===anchor?Infinity:(1_000_000-anchor)/(last-anchor)
  const ratio=clamp(quarters?Math.round(raw*4)/4:raw,quarters?.25:1/1024,maximum)
  return items.map(i=>({...i,start:anchor+(i.start-anchor)*ratio}))
}

// Shift-paint replaces notes in the new span. A held note entering the
// painted area is shortened at the boundary without changing its expression.
export function monoPaint(notes:Note[],channel:string,start:number,end:number) {
  const remaining:Note[]=[]
  for(const n of notes) {
    if(n.channel!==channel||n.start>=end||endOf(n)<=start)remaining.push(n)
    else if(start-n.start>=1e-7)remaining.push({...n,length:start-n.start})
  }
  return remaining
}

export function paintCells(first:Point,last:Point,origin:number,unit:number) {
  const index=(p:Point)=>Math.floor((p.time-origin)/unit+1e-9)
  const begin=index(first)
  const end=clamp(index(last),begin-4096,begin+4096)
  const steps=Math.abs(end-begin)
  return Array.from({length:steps||1},(_,i)=>{
    const slot=steps?begin+(i+1)*Math.sign(end-begin):begin
    const fraction=steps?(i+1)/steps:1
    const row=Math.round(first.row+(last.row-first.row)*fraction)
    return {slot,time:origin+slot*unit,row}
  })
}

export type SpliceAction='split'|'isolate'|'remove'
export function spliceSelection(items:Item[],area:{start:number;end:number},action:SpliceAction,length:(i:Item)=>number,align?:Align) {
  const next:Item[]=[]
  const clear=new Set<string>()
  const selected=new Set<string>()
  const range=area.end>area.start
  for(const item of items) {
    if(item.start>=area.end-1e-7||endOf(item)<=area.start+1e-7)continue
    let start=boundary(item,area.start,align),end=range?boundary(item,area.end,align):start
    if(range&&end-start<1e-7){start=area.start;end=area.end}
    const period=length(item)
    const parts=[]
    let inner=item
    if(item.start<start-1e-7) {
      const [a,b]=split(item,start,period)
      parts.push(a!)
      inner=b!
    }
    if(range&&endOf(inner)>end+1e-7) {
      const [a,b]=split(inner,end,period)
      inner=a!
      parts.push(b!)
    }
    if(action!=='remove')selected.add(inner.id)
    if(action!=='isolate')for(const part of parts) {
      next.push(part)
      if(!range||action==='remove')selected.add(part.id)
    }
    if(parts.length||action==='remove') {
      clear.add(item.id)
      if(action!=='remove')next.push(inner)
    }
  }
  return {next,clear,selected}
}
