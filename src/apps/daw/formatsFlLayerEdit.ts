import { nativeLayer } from './formatsFlChannel'
import { same, type Field, type FlChanges } from './formatsFlLayout'
import type { Project } from './model'
import type { LayerRack } from './routingLayers'

const mode=(r:LayerRack)=>(r.random?1:0)|(r.crossfade?2:0)

// E94 addresses channel numbers, not positions in Orion. Match every
// reference to the original rack before writing even a single child ID.
export function editLayers(plan:FlChanges,p:Project,next:Project) {
  const {layout}=plan
  const rows=new Map(next.layers?.map(r=>[r.source,r]))
  const get=(id:string,tag:number)=>layout.channels.get(id)?.get(tag)
  function number(id:string,parent:boolean) {
    const index=layout.numbers.get(id),kind=get(id,21)
    if(index===undefined||layout.duplicateChannels.has(index)||!layout.declared.has(index)||
       layout.expandedGenerators.has(id)||layout.duplicateChannelFields.get(id)?.has(21)||!kind)return
    const type=plan.data(kind)[0]
    if(parent?type!==3:type!==0&&type!==2&&type!==4)return
    return index
  }
  const read=(ref:Field)=>plan.data(ref)[0]!+256*plan.data(ref)[1]!
  const before=new Map(p.channels.map(c=>[c.id,c]))
  const after=new Map(next.channels.map(c=>[c.id,c]))
  for(const old of p.layers??[]) {
    const id=old.source,row=rows.get(id)
    rows.delete(id)
    if(same(old,row))continue
    const refs=layout.layerChildren.get(id),flag=get(id,144)
    if(!nativeLayer(old,before.get(id))||row&&!nativeLayer(row,after.get(id))||
       number(id,true)===undefined||layout.duplicateChannelFields.get(id)?.has(144)||
       !refs?.length||refs.length!==old.branches.length||
       refs.some((ref,j)=>read(ref)!==number(old.branches[j]!.target,false))||
       (flag?new DataView(plan.data(flag).buffer,plan.data(flag).byteOffset,4).getUint32(0,true):0)!==mode(old)) {
      plan.block('Keep the original Layer type, MIDI processing and unambiguous FL child routes.')
      continue
    }
    const children=row?.branches.map(b=>number(b.target,false))??[]
    if(children.some(n=>n===undefined)) {
      plan.block('A Layer can only target original instrument and sampler channels.')
      continue
    }
    const last=refs.at(-1)!
    children.forEach((index,j)=>{
      if(!refs[j]||read(refs[j]!)!==index)plan.numeric(refs[j],index!,last,94)
    })
    for(const ref of refs.slice(children.length))plan.remove(ref)
    if(row&&mode(old)!==mode(row))plan.numeric(flag,mode(row),refs[0],144,true)
    plan.support('Layer children and selection mode')
  }
  if(rows.size)plan.block('New layer racks require a full FLP export.')
}
