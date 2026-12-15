import type { Effect,Mode,Project } from './model'
import { isEffectSlot } from './slotCount'
import { usesAutomation } from './patternEvents'

// Keep the graph and latency of an automated slot for the entire transport.
// Disabled slots with no applicable lane still cost nothing. The user-facing
// position stays unchanged, including in undo, controllers and previews.
const original=new WeakMap<Effect,Effect>()
export const sourceSlot=(slot:Effect)=>original.get(slot)??slot

export function slotProject(project:Project,mode:Mode,wasController?:(insert:number,slot:number)=>boolean){
  let copy:Project|undefined
  const muted=new Set(project.mutedTracks)
  function arm(insert:number,target:string){
    const match=/^fx:(0|[1-9]\d?):([^:]+):enabled$/.exec(target)
    if(!match)return
    const index=Number(match[1])
    if(!isEffectSlot(index))return
    let row=(copy??project).inserts[insert]
    const slot=row?.effects[index]
    if(!row||row.bypass||!slot||slot.enabled||slot.type!==match[2])return
    copy??={...project,inserts:project.inserts.slice()}
    if(row===project.inserts[insert])copy.inserts[insert]=row={...row,effects:row.effects.slice()}
    const ready={...slot,enabled:true}
    original.set(ready,slot)
    row.effects[index]=ready
  }
  if(usesAutomation(project,mode))for(const lane of project.automation){
    if(!lane.target.endsWith(':enabled'))continue
    if(lane.clips?!lane.clips.some(c=>!c.muted&&!muted.has(c.track)&&(c.points??lane.points).length):!lane.points.length)continue
    arm(lane.insert,lane.target)
  }
  for(const link of project.controllers??[]){
    arm(link.insert,link.target)
    // A manual click during playback must retain the last modulation value
    // too. Do not create processors for statically disabled, unused slots.
    if(!link.channel&&wasController?.(link.source,link.slot)){
      const fx=project.inserts[link.source]?.effects[link.slot]
      if(fx&&!fx.enabled&&['formula','peak','xyctrl','xyzctrl','surface'].includes(fx.type))
        arm(link.source,'fx:'+link.slot+':'+fx.type+':enabled')
    }
  }
  return copy??project
}

// A switch is discrete. Compute the crossing within a scheduled segment
// instead of crossfading for the whole segment or snapping to its end.
export function switchWriter(write:(on:number,time:number)=>void,sampleRate:number){
  let last=0,when=-1
  return (value:number,at:number,initial:boolean)=>{
    if(!Number.isFinite(value)||!Number.isFinite(at))return
    const on=Number(value>=.5)
    if(initial||when<0||at<=when)write(on,at)
    else if(on!==Number(last>=.5)){
      const crossing=when+(at-when)*(.5-last)/(value-last)
      write(on,on?crossing:Math.min(at,crossing+1/sampleRate))
    }
    last=value
    when=at
  }
}
