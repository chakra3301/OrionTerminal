import { isSend } from './audioRouting'
import { decodeTarget } from './automation'
import { fromWire, toWire } from './flControlScale'
import { safeName } from './formatsBinary'
import { addressFor, automationClips, automationLink, sendId, type AutomationClip } from './formatsFlAutomation'
import { canExportMixerPreset, nativeEffectName } from './formatsFlEffects'
import type { FlChanges } from './formatsFlLayout'
import type { NewAutomationClip } from './formatsFlPatternEdit'
import { writeAutomation } from './formatsFlWriter'
import type { Arrangement, Automation, Project } from './model'
import { eventWriter } from './formatsPatternAutomation'

function originalAddress(plan:FlChanges,lane:Pick<AutomationClip,'address'|'insert'|'target'>) {
  const {layout}=plan
  const d=decodeTarget(lane.target)
  if(!d)return
  if(d.kind==='global')return lane.address
  if(d.kind==='channel'){
    const n=layout.numbers.get(d.id)
    if(n===undefined||layout.duplicateChannels.has(n)||layout.expandedGenerators.has(d.id)||!layout.channels.has(d.id))return
    // A pitch lane would replace the existing wheel value and change the
    // meaning of stored tuning. Plug-in-specific dials need a native map.
    if(!['volume','pan','multiplier','enabled'].includes(d.key))return
    return n
  }
  const i=lane.insert
  if(i>=layout.generatedFrom||i>=layout.insertCount-1||!layout.inserts.get(i)?.has(236)||
    !layout.extendedMixer&&i>125)return
  const address=(layout.extendedMixer?0x7000:0x2000)+64*i
  if(d.kind==='mixer'){
    if(isSend(d.key)){
      const to=Number(d.key.slice(5))
      const outputs=layout.mixerOutputs.get(i)
      if(to>=layout.generatedFrom||layout.expandedInputs.has(to)||layout.duplicateOutputs.has(i)||
        !outputs||plan.data(outputs)[to]!==1)return
    }
    return address
  }
  if(d.kind==='slot')return // Dormant lanes can only edit an existing link.
  const index=64*i+d.slot,slot=layout.slots.get(index)
  const label=slot?.get(201),wrapper=slot?.get(212)
  if(!label||label.size>256||!wrapper||wrapper.size<8||!slot?.has(213)||layout.duplicateSlots.has(index))return
  const name=safeName(new TextDecoder('utf-16le').decode(plan.data(label)))
  const data=plan.data(wrapper)
  const v=new DataView(data.buffer,data.byteOffset,data.length)
  if(v.getUint32(0,true)!==i||v.getUint32(4,true)!==d.slot||
    name.toLowerCase()!==nativeEffectName(d.effect)?.toLowerCase())return
  return address+d.slot
}

// A pattern controller has no source channel. Share the native target
// checks with Playlist automation but encode values in the control's units.
export function newEventDestination(plan:FlChanges,project:Project,lane:Automation) {
  if(plan.layout.version<11_000_000||plan.layout.automationUnsafe)return
  const t=addressFor(project,lane,canExportMixerPreset)
  if(!t)return
  const address=originalAddress(plan,{address:t.address,insert:lane.insert,target:lane.target})
  if(address===undefined||lane.points.some(p=>Math.abs(fromWire(toWire(p.value,t),t)-p.value)>.0001))return
  const parameter=isSend(lane.target)?sendId(address,Number(lane.target.slice(5))):t.parameter
  if(isSend(lane.target)&&!plan.hasMixerControl(address*65536+parameter))return
  const binding=eventWriter(lane,{...t,address,parameter},toWire)
  if(!binding||plan.layout.linkedDestinations.has(binding.raw))return
  if(plan.layout.version<20_009_000&&
    (decodeTarget(lane.target)?.kind!=='mixer'||!plan.hasMixerControl(binding.raw)))return
  plan.addedLinks.add(binding.raw)
  return binding
}

// Rack indexes are referenced by notes, hidden envelopes and native links.
// Only append at a contiguous, complete rack boundary, leaving every old
// index alone. A new destination must have no earlier owner in the file.
export function newAutomation(plan:FlChanges,old:Arrangement,row:Arrangement,project:Project) {
  const out:NewAutomationClip[]=[]
  const ids=new Set(old.automation.map(l=>l.id))
  const added=row.automation.filter(l=>!ids.has(l.id))
  if(!added.length)return out
  const {layout}=plan,{firstChannel:head,rackTail:tail}=layout
  const n=layout.declared.size
  const header=new DataView(layout.bytes.buffer,layout.bytes.byteOffset,layout.bytes.length)
  if(layout.version<20_009_000||!head||!tail||!layout.rackClosed||layout.automationUnsafe||
    head.block!==tail.block||layout.duplicateChannels.size||layout.maxChannelRef>=n||
    header.getUint32(4,true)!==6||header.getUint16(10,true)!==n||[...layout.declared].some((id,i)=>i!==id)){
    plan.block('Automation channels require a complete, contiguous rack in FL 20.9 or newer.')
    return out
  }
  if(added.some(a=>a.lfo?.speedLink||a.lfo?.amountLink)){
    plan.block('Create linked LFO channels in a fresh FL project instead.')
    return out
  }
  if(added.some(a=>!a.clips&&a.points.length<2||a.clips&&(!a.clips.length||a.clips.some(c=>c.points)))||
    n+plan.newChannels+added.length>512) {
    plan.block('Automation needs free rack slots and one timed curve per new destination.')
    return out
  }
  // Place legacy full-song curves on an unused, unmuted row. Explicit
  // Playlist placements keep their offsets, timing and mute switches.
  const used=new Set([...row.clips.map(c=>c.track),...row.mutedTracks])
  for(const a of row.automation)for(const c of a.clips??[])used.add(c.track)
  const free=Array.from({length:500},(_,i)=>i).filter(i=>!used.has(i))
  const lanes=automationClips({...project,...row,automation:added},canExportMixerPreset)
  if(lanes.length!==added.length){
    plan.block('Automation needs a parameter with a known FL destination.')
    return out
  }
  for(const [i,lane] of lanes.entries()){
    const address=originalAddress(plan,lane)
    if(address===undefined||lane.points.some(p=>Math.abs(fromWire(toWire(p.value,lane),lane)-p.value)>.0001)){
      plan.block('Automation must fit the original channel, mixer or native effect control range.')
      continue
    }
    lane.address=address
    if(isSend(lane.target))lane.parameter=sendId(address,Number(lane.target.slice(5)))
    const key=address*65536+lane.parameter
    if(isSend(lane.target)&&!plan.hasMixerControl(key)){
      plan.block('Send automation needs an existing mixer connection with a native level.')
      continue
    }
    if(layout.linkedDestinations.has(key)||plan.addedLinks.has(key)){
      plan.block('Automation cannot replace an existing control link or pattern event.')
      continue
    }
    if(!added[i]!.clips){
      const track=free.shift()
      if(track===undefined){plan.block('Automation needs a free Playlist track.');continue}
      lane.clips[0]!.track=track
    }
    plan.addedLinks.add(key)
    plan.newPoints+=lane.points.length+(lane.lfo?.points.length??0)
    if(plan.newPoints>500_000){plan.block('Too many additional automation points.');break}
    lane.source=n+plan.newChannels++
    plan.add(head,227,automationLink(lane),true)
    writeAutomation({
      numeric:(id,value)=>plan.numeric(undefined,value,tail,id),
      text:(id,value)=>{
        if(value)plan.label(undefined,safeName(value),tail,id)
        else plan.add(tail,id,new Uint8Array(2))
      },
      blob:(id,value)=>plan.add(tail,id,value),
    },lane)
    for(const c of lane.clips)out.push({...c,source:lane.source,beat:lane.beat})
    plan.support('New automation channels and clips')
  }
  return out
}
