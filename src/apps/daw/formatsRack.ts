import type { LoopPoint, Note, Pattern, RackLoop } from './model'
import { isRackHit, pointFor } from './rackLoops'
import type { FlChanges } from './formatsFlLayout'

const modes=['steps','all','advanced'] as const
const points=['off','step','beat','bar'] as const
export const rackMode=(loop:RackLoop)=>modes.indexOf(loop.mode)
export const rackValue=(point:LoopPoint)=>typeof point==='number'?Math.max(1,Math.round(point)):-points.indexOf(point)
export const noteLength=(note:Note,ticks:(n:number)=>number)=>
  note.rackStep&&Math.abs(note.length-1)<1e-8?0:Math.max(1,ticks(note.length))

// E160/E161 occur in the pattern's notes section, before rack channels
// have been declared. The switch and mode occur later, by the name/length.
export class RackLoops {
  private pending?:number
  private points=new Map<Pattern,Map<number,LoopPoint>>()
  read(pattern:Pattern,id:number,value:number,warnings:Set<string>) {
    const loop=pattern.rackLoop??={enabled:false,mode:'advanced',points:{}}
    if(id===26)loop.enabled=!!value
    if(id===162) {
      loop.mode=modes[value]??'advanced'
      if(!modes[value])warnings.add('An unknown Channel rack loop mode was treated as Advanced.')
    }
    if(id===160)this.pending=value
    if(id===161){
      const n=value|0
      if(this.pending!==undefined&&n>=-3&&n<=1_000_000){
        const map=this.points.get(pattern)??new Map<number,LoopPoint>()
        if(map.size<512||map.has(this.pending))map.set(this.pending,n>0?n:points[-n]!)
        else throw new Error('Too many Channel rack loop points.')
        this.points.set(pattern,map)
      } else warnings.add('An unsupported Channel rack loop point was omitted.')
    }
  }
  reset(){this.pending=undefined}
  apply(patterns:Iterable<Pattern>,channels:Map<number,string>) {
    for(const p of patterns){
      const loop=p.rackLoop
      if(!loop)continue
      for(const [index,point] of this.points.get(p)??[]){
        const id=channels.get(index)
        if(id)loop.points[id]=point
      }
      // The native player only supplies implicit bar points in Advanced.
      if(loop.enabled&&loop.mode!=='advanced')for(const n of p.notes)loop.points[n.channel]??='off'
    }
  }
}

// Materialize implicit settings so the native player observes Orion's
// per-row step vs. Piano roll classification even for mixed patterns.
export function rackPoints(pattern:Pattern) {
  const loop=pattern.rackLoop
  const result=new Map<string,LoopPoint>(Object.entries(loop?.points??{}))
  if(loop?.enabled&&loop.mode!=='advanced'){
    const rows=new Map<string,boolean>()
    for(const n of pattern.notes)rows.set(n.channel,rows.get(n.channel)!==false&&isRackHit(n))
    for(const [id,steps] of rows)if(!result.has(id))result.set(id,pointFor(loop,id,steps))
  }
  return result
}

export function editRack(plan:FlChanges,old:Pattern,after:Pattern) {
  const wire=plan.layout.patternIds.get(old.id)
  if(!wire||wire.unsafeLoop||plan.layout.version<20_005_000){
    plan.block('Rack loop edits require unambiguous loop fields in FL Studio 20.5 or later.')
    return
  }
  const {fields}=wire
  const next=after.rackLoop
  if(next){
    const end=fields.get(164)
    const anchor=end??fields.get(150)??fields.get(193)??fields.get(65)
    if(!fields.has(26)||old.rackLoop?.enabled!==next.enabled)
      plan.numeric(fields.get(26),Number(next.enabled),fields.get(162)??anchor,26,fields.has(162)||!!end)
    if(!fields.has(162)||old.rackLoop?.mode!==next.mode)
      plan.numeric(fields.get(162),rackMode(next),anchor,162,!!end)
  } else {
    for(const id of [26,162])if(fields.has(id))plan.remove(fields.get(id)!)
  }
  const channels=plan.layout.numbers
  const updated=rackPoints(after)
  for(const id of Object.keys(old.rackLoop?.points??{})){
    const n=channels.get(id)
    const previous=n===undefined?undefined:wire.points.get(n)
    if(previous&&!updated.has(id)){plan.remove(previous.channel);plan.remove(previous.point)}
  }
  const notes=fields.get(224)??fields.get(223)??fields.get(65)
  for(const [id,value] of updated){
    const index=channels.get(id)
    if(index===undefined||!plan.layout.declared.has(index)){
      plan.block('Rack loops must target original FL channels.')
      return
    }
    const previous=wire.points.get(index)
    if(previous&&old.rackLoop?.points[id]===value)continue
    if(typeof value==='number'&&!Number.isInteger(value)){
      plan.block('Use a whole number of steps for fixed FL rack loop points.')
      return
    }
    if(!previous)plan.numeric(undefined,index,notes,160)
    plan.numeric(previous?.point,rackValue(value),notes,161)
  }
  plan.support('Channel rack loops')
}
