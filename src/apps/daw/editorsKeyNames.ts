import type { Channel, Project } from './model'
import { routedPitches, switches } from './routingLayers'
import { noteName } from './editorsTimeline'
import { inScale, scaleSteps, scaleNames, type Scale } from './editorsTools'

export function keyNames(p:Project,c:Channel) {
  const names=new Map<number,string>()
  for(const [i,r] of c.slices?.regions.entries()??[])if(r.key<128)names.set(r.key,r.name||'Slice '+(i+1))
  for(const pad of c.drum?.pads??[])if(pad.name)names.set(pad.pitch,pad.name)
  const rack=p.layers?.find(r=>r.source===c.id)
  for(const branch of rack?.branches??[]) {
    if(branch.trigger!==undefined) {
      const target=p.channels.find(ch=>ch.id===branch.target)
      if(target)names.set(branch.trigger,[names.get(branch.trigger),target.name].filter(Boolean).join(' + '))
    }
  }
  for(const [key,name] of Object.entries(c.keys??{}))if(name)names.set(Number(key),name)
  return names
}

// These are possible routes at the editor's draw velocity/color. A real
// score can choose a different layer by velocity or latched key switch.
export function mappedKeys(p:Project,c:Channel,color:number) {
  const rack=p.layers?.find(r=>r.source===c.id&&r.enabled)
  if(!rack)return
  const reserved=switches(rack)
  const title=new Map(p.channels.map(row=>[row.id,row.name]))
  const labels=new Map<number,string>()
  const modes:{root:number;scale:Scale}[]=[]
  const degrees=new Set<number>()
  for(let pitch=0;pitch<128;pitch++) {
    if(reserved.has(pitch))continue
    const routes:string[]=[]
    for(const b of rack.branches) {
      const tones=routedPitches(b,pitch,.8,false,color)
      if(!tones.length)continue
      for(const t of tones)degrees.add(t%12)
      const keys=tones.map(noteName).join(' ')
      routes.push(keys+' · '+(title.get(b.target)??'Layer'))
    }
    if(routes.length)labels.set(pitch,routes.join(' / '))
  }
  // Only offer exact pitch-class matches. A chromatic keyboard or a few
  // isolated drum triggers do not imply a useful scale.
  if(degrees.size>=5&&degrees.size<12) {
    for(const scale of scaleNames()) {
      if(scaleSteps(scale).length!==degrees.size)continue
      for(let root=0;root<12;root++)if([...degrees].every(key=>inScale(key,root,scale)))modes.push({root,scale})
    }
  }
  return {labels,modes}
}
