import type { Field, FlChanges } from './formatsFlLayout'
import type { Channel } from './model'

type Fields=Map<number,Field>

// Never rebuild the group table on a source copy. It also contains groups
// used by automation channels and by plug-ins outside the editable score.
export class RackEdits {
  private groups:string[]
  constructor(private plan:FlChanges){this.groups=plan.layout.groups.slice()}
  private assign(name:string|undefined,fields:Fields) {
    const plan=this.plan,{layout}=plan,anchor=layout.lastGroup
    const label=name??'Unsorted'
    const matches=this.groups.map((s,i)=>s.toLowerCase()===label.toLowerCase()?i:-1).filter(i=>i>=0)
    const previous=fields.get(145)
    if(!anchor||matches.length>1||name&&/^Unsorted$/i.test(name)||
      matches.length===1&&name&&this.groups[matches[0]!]!==name) {
      plan.block('This Channel rack group has no unambiguous source index.')
      return
    }
    let index=matches[0]
    if(index===undefined){
      if(!name||this.groups.length>=512||layout.maxGroupRef>=layout.groups.length||
        layout.firstChannel&&anchor.start>layout.firstChannel.start){
        plan.block('The source Channel rack group table cannot be extended safely.')
        return
      }
      index=this.groups.length
      this.groups.push(label)
      plan.label(undefined,label,anchor,231)
    }
    plan.numeric(previous,index,fields.get(0)??fields.get(15),145)
    plan.support('Channel rack group assignments')
  }
  change(before:Channel,next:Channel,fields:Fields) {
    const plan=this.plan,{layout}=plan
    const duplicates=layout.duplicateChannelFields.get(before.id)
    if(before.insert!==next.insert){
      const legacy=fields.get(22),modern=fields.get(104),field=legacy??modern
      const old=field?plan.data(field):undefined
      const from=old?old[0]!+256*(old[1]??0):-1
      const max=Math.min(modern?500:125,layout.insertCount-2,layout.generatedFrom-1)
      if(!field||legacy&&modern||duplicates?.has(field.id)||from!==before.insert||
        next.insert>max||layout.expandedInputs.has(next.insert)||!layout.inserts.get(next.insert)?.has(236)){
        plan.block('Select an existing FL mixer insert for a channel with one original routing field.')
      }else{
        plan.numeric(field,next.insert)
        plan.routes.set(before.id,{from,to:next.insert})
        plan.support('Channel mixer assignments')
      }
    }
    if(!!before.zipped!==!!next.zipped){
      const field=fields.get(15)
      if(duplicates?.has(15)||field&&plan.data(field)[0]!>1)plan.block('This rack row has ambiguous compact-state flags.')
      else {
        plan.numeric(field,next.zipped?1:0,fields.get(0),15)
        plan.support('Compact Channel rack rows')
      }
    }
    if(before.rackGroup!==next.rackGroup){
      if(duplicates?.has(145))plan.block('This rack row has multiple group assignments.')
      else this.assign(next.rackGroup,fields)
    }
    if(!!before.ignoreMasterPitch!==!!next.ignoreMasterPitch){
      const field=fields.get(215)
      if(!field||duplicates?.has(215)||field.size<12||plan.data(field)[11]!>1)
        plan.block('The original channel lacks an independent master pitch switch.')
      else {
        plan.edit(field).setUint8(11,next.ignoreMasterPitch?0:1)
        plan.support('Channel master pitch switches')
      }
    }
  }
}
