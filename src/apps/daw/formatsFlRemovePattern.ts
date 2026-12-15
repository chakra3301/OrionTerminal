import type { Field, FlChanges } from './formatsFlLayout'
import type { Pattern, Project } from './model'

// A score may carry native groups, expression flags, controller aliases,
// markers or legacy channel steps not represented by this editor. Delete
// only runs whose ownership and exposed content can be proved complete.
function removable(plan:FlChanges,p:Pattern) {
  const {layout}=plan
  const wire=layout.patternIds.get(p.id)
  if(!wire||wire.opaque||wire.unsafeLoop||!wire.declarations.length||wire.declarations.length>2||
    wire.noteBlocks>1||wire.controllerBlocks>1||wire.ids.length!==p.notes.length)return
  const records=new Set(wire.records)
  for(const field of wire.fields.values())if(!records.has(field))return
  const seen=new Set<number>()
  for(const [i,field] of wire.records.entries()) {
    const {id}=field
    // Extended E172 records are intentionally skipped by flEvents. Require
    // byte-contiguous runs ending at an observed group boundary as well.
    const end=field.body+field.size
    if(end!==wire.records[i+1]?.start&&end!==layout.bytes.length&&
      ![64,65,226,227,99,233,238].includes(layout.bytes[end]!))return
    if(id===65||id===160||id===161)continue
    if(seen.has(id))return
    seen.add(id)
    const data=plan.data(field)
    const view=new DataView(data.buffer,data.byteOffset,data.length)
    if(id===224) {
      if(data.length!==p.notes.length*24)return
      for(const [i,n] of p.notes.entries()) {
        const at=24*i
        if(n.id!==wire.ids[i]||layout.numbers.get(n.channel)!==view.getUint16(at+6,true)||
          (view.getUint16(at+4,true)&0xfff7)!==0x4000||view.getUint16(at+12,true)>127||
          view.getUint16(at+14,true)||data[at+17]||data[at+19]!&192)return
      }
    } else if(id===223) {
      let size=0
      for(const e of p.events??[]){
        if(!layout.controllers.has(e.id))return
        size+=e.points.length*12
      }
      if(size!==data.length)return
    } else if(id===193&&data.some(Boolean)) {
      const name=plan.text(p.name)
      if(!name||data.length!==name.length||data.some((v,i)=>v!==name[i]))return
    } else if(id===150&&data[3]||id===26&&data[0]!>1)return
  }
  const expected=2*wire.points.size+wire.declarations.length+seen.size
  if(expected!==records.size||wire.points.size&&!p.rackLoop)return
  return wire
}

export function removePatterns(plan:FlChanges,old:Project,current:Set<string>) {
  const removed=new Map<number,string>()
  const selected=new Set<string>()
  for(const p of old.patterns){
    if(current.has(p.id))continue
    const wire=removable(plan,p)
    if(!wire) {
      plan.block('Only complete, ungrouped pattern scores without hidden events can be deleted.')
      continue
    }
    for(const field of wire.records){
      plan.remove(field)
      if(field.id===223)plan.removedEvents+=field.size/12
    }
    removed.set(wire.number,p.id)
    selected.add(p.id)
  }
  // Guard against raw clips that were skipped during import. Deleting a
  // score must never silently leave an unresolved reference to its number.
  const refs=new Map<Field,Set<number>>()
  if(removed.size) {
    for(const row of [old,...old.alternates??[]])for(const c of row.clips){
      if(!selected.has(c.pattern))continue
      const clip=plan.layout.clips.get(c.id)
      if(!clip||clip.audio){plan.block('The deleted pattern has an ambiguous Playlist reference.');continue}
      const offsets=refs.get(clip.event)??new Set<number>()
      offsets.add(clip.offset)
      refs.set(clip.event,offsets)
    }
    plan.support('Removed patterns')
  }
  return {removed,refs}
}
