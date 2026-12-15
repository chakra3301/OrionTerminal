import type { Effect, Project } from './model'
import type { Library } from './library'
import { relinkImpulses } from './fxRelink'

function offline(fx?:Effect|null):fx is Effect {
  return !!((fx?.type==='convolver'||fx?.type==='scratcher')&&fx.impulsePath&&!fx.impulse)
}
export function missingImpulses(p:Project) {
  return p.inserts.some(row=>row.effects.some(offline))
}

export async function linkImpulses(p:Project,library:Library,signal:AbortSignal) {
  // Resolve on copies. A failed or canceled lookup must leave history intact.
  const rows=p.inserts.flatMap((rack,i)=>rack.effects.flatMap((fx,j)=>
    offline(fx)?[{i,j,effect:{...fx},path:fx.impulsePath}]:[]))
  const pending=rows.map(row=>row.effect)
  signal.throwIfAborted()
  const {loaded,missing}=await relinkImpulses(pending,library)
  signal.throwIfAborted()
  const message=rows.length?loaded+' effect samples linked'+(missing.length?' · '+missing.length+' unresolved':''):''
  const apply=(d:Project)=>{
    for(const {i,j,effect,path} of rows){
      const fx=d.inserts[i]?.effects[j]
      if(offline(fx)&&fx.impulsePath===path&&effect.impulse){
        fx.impulse=effect.impulse
        fx.params={...fx.params,irPeak:effect.params!.irPeak!}
        delete fx.impulsePath
      }
    }
  }
  return {loaded,message,apply}
}
