import type { Insert, Project } from './model'
import { isEffectSlot, LEGACY_EFFECT_SLOTS, MAX_EFFECT_SLOTS } from './slotCount'

// Orion always reserves its full capacity. A legacy FL project should
// remain readable by 20.9/21 or 25.2 unless it actually uses an extra slot.
export function savedSlots(row:Insert){
  let slots=LEGACY_EFFECT_SLOTS
  for(let i=slots;i<row.effects.length;i++)if(row.effects[i])slots=i+1
  if(slots>MAX_EFFECT_SLOTS)throw new Error('FL Studio supports up to '+MAX_EFFECT_SLOTS+' effects on a mixer track.')
  return slots
}

export const slotPlan=Symbol('FL mixer layout')
type Planned=Project&{[slotPlan]?:{sizes:number[];extended:boolean}}

export function planSlots(project:Project){
  const sizes=project.inserts.map(savedSlots)
  function vacant(lanes:{target:string;insert:number}[]|undefined){
    for(const {target,insert} of lanes??[]){
      const m=/^slot:(\d+):(?:mix|enabled)$/.exec(target)
      if(!m||sizes[insert]===undefined)continue
      const i=Number(m[1])
      if(isEffectSlot(i))sizes[insert]=Math.max(sizes[insert]!,i+1)
    }
  }
  vacant(project.automation)
  for(const row of project.alternates??[])vacant(row.automation)
  for(const p of project.patterns)vacant(p.events)
  vacant(project.controllers)
  return {sizes,extended:sizes.some(n=>n>LEGACY_EFFECT_SLOTS)}
}

export function expandedMixer(p:Planned){
  return p.inserts.length>126||(p[slotPlan]?.extended??p.inserts.some(s=>savedSlots(s)>LEGACY_EFFECT_SLOTS))
}
