import { effects } from './effectNames'
import { canExportMixerPreset } from './formatsFlEffects'
import { planSlots } from './formatsFlSlots'
import type { Project } from './model'

// Avoid instantiating plugin state (potentially a large media payload)
// while the user is deciding whether to begin the export.
export function ExportMixerNote({project}:{project:Project}){
  const skipped=new Set<string>()
  let written=0,omitted=0
  for(const track of project.inserts)for(const effect of track.effects){
    if(!effect)continue
    if(canExportMixerPreset(effect.type))written++
    else{omitted++;skipped.add(effects[effect.type])}
  }
  const {extended}=planSlots(project)
  return <>
    {extended&&<p><strong>FL Studio 2026.2 or newer required.</strong> This project uses effect slots above 10. Export of these slots is experimental. Check the mixer and its automation after opening the copy.</p>}
    {!!written&&<p>{written} mixer {written===1?'effect has':'effects have'} a compatible preset format. Check effect settings and routing after import.</p>}
    {!!omitted&&<p><strong>{omitted} {omitted===1?'effect will':'effects will'} be omitted.</strong> {Array.from(skipped).join(', ')}.</p>}
  </>
}
