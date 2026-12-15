import { MAX_EFFECT_SLOTS } from './slotCount'
import { exportMixerPreset, importMixerPreset, importSequence } from './formats'
import { cloneEffect, isValidEffect } from './fx'
import { continueEffect } from './wrapperInstance'
import type { Channel, Effect, Project } from './model'
import { maxFile, parseProject, writeExport } from './persistence'
import { addChannel, effects, replaceInstrument } from './project'
import { refreshAudioClips } from './editorsAudio'

export function canExportChannelPreset(c:Channel){
  return ['osc3','fm','additive','mini','sample'].includes(c.voice)||!!(c.controller||c.transistor||c.drum||
    c.slices||c.midiOut||c.ogun||c.classic||c.percussion||c.gms||c.piano||c.flex||c.directWave||c.font)
}

export function mixerSlot(element:Element|null) {
  const value=element?.closest<HTMLElement>('[data-daw-slot]')?.dataset.dawSlot
  if(value&&/^[0-9]$/.test(value))return Number(value)
}

// Resolve the entire batch before making a history entry. Effect presets can
// share a drop with generators. Only an explicitly targeted slot may be replaced.
export async function preparePresets(files:File[],p:Project,index:number,signal:AbortSignal,id?:string,slot?:number,preserveRow=false) {
  const presets:Channel[]=[]
  const inserts=new Map<number,Effect>()
  const free=Array.from({length:MAX_EFFECT_SLOTS},(_,i)=>i).filter(i=>i!==slot&&!p.inserts[index]?.effects[i])
  if(slot!==undefined)free.unshift(slot)
  if(files.length>522||files.reduce((sum,f)=>sum+f.size,0)>maxFile)throw new Error('Import fewer presets at once.')
  for(const file of files) {
    signal.throwIfAborted()
    if(file.size>maxFile/2)throw new Error('Preset exceeds 128 MiB.')
    const bytes=new Uint8Array(await file.arrayBuffer())
    const fx=importMixerPreset(bytes,p.bpm)
    if(fx) {
      if(preserveRow)throw new Error('Open this effect preset in a mixer slot.')
      const into=free.shift()
      if(into===undefined)throw new Error('There are not enough free effect slots on '+p.inserts[index]!.name+'.')
      if(!isValidEffect(fx.effect))throw new Error('Invalid '+fx.name+' effect preset.')
      inserts.set(into,fx.effect)
    } else {
      if(slot!==undefined)throw new Error('Choose a supported mixer effect preset for this slot.')
      const {project}=importSequence(bytes,file.name)
      parseProject(project)
      const preset=project.channels.find(ch=>ch.voice==='osc3'||ch.drum||ch.fm||ch.additive||ch.mini||ch.flex||ch.ogun||ch.gms||ch.percussion||ch.controller||ch.transistor||ch.classic||ch.piano||ch.midiOut||ch.granular||ch.traveller||ch.slices||ch.directWave||ch.voice==='sample')
      if(!preset)throw new Error('Choose a supported mixer, Sampler, Audio Clip, 3x Osc, MiniSynth, Sytrus, DX10, Harmor, Harmless, FL Keys, Ogun, Autogun, GMS, Transistor Bass, Fruity Granulizer, Wave Traveller, BooBass, Keyboard Controller, Envelope Controller, Sakura, Toxic Biohazard, Kepler, Kepler Exo, SimSynth, Plucked!, BeepMap, Morphine, PoiZone, Sawer, Drumpad, BassDrum, Drumaxx, Fruit Kick, Fruity DrumSynth Live, MIDI Out, Slicex, Fruity Slicer, FLEX, DirectWave or FPC preset.')
      // A settings-only Sampler preset on an existing sample changes its
      // envelope and controls without discarding the attached audio.
      if(!presets.length&&id&&preset.voice==='sample'&&!preset.source&&!preset.sample&&!preset.drum&&!preset.directWave){
        const prev=p.channels.find(c=>c.id===id)
        if(prev?.sample)Object.assign(preset,{source:prev.source,sample:prev.sample,duration:prev.duration,peaks:prev.peaks})
      }
      // Retain the original object while looking up optional relink hints.
      preset.name=file.name.replace(/\.(fst|gmsynth|dmpatch|tbio|mrp)$/i,'').slice(0,100)||preset.name
      presets.push(preset)
    }
  }
  if(p.channels.length+presets.length-(id?1:0)>512)throw new Error('This project can hold up to 512 channels.')
  const apply=(d:Project)=>{
    const track=d.inserts[index]!
    while(track.effects.length<MAX_EFFECT_SLOTS)track.effects.push(null)
    for(const [slot,effect] of inserts){
      const prev=track.effects[slot],next=cloneEffect(effect)
      if(prev?.type===next.type){
        next.name=prev.name??next.name
        next.color=prev.color??next.color
      }
      track.effects[slot]=continueEffect(prev,next)
    }
    presets.forEach((preset,i)=>{
      const ch=i===0&&id?d.channels.find(ch=>ch.id===id):undefined
      if(ch&&preserveRow){
        const next={...preset,name:ch.name,midiThrough:ch.midiThrough}
        replaceInstrument(d,ch.id,next)
        refreshAudioClips(d,ch,next)
      }else if(ch)d.channels[d.channels.indexOf(ch)]={...preset,id:ch.id,insert:ch.insert}
      else {
        const target=addChannel(d,preset.voice,preset.name)
        Object.assign(target,preset,{insert:target.insert})
      }
    })
  }
  return {presets,inserts,apply}
}

export async function saveMixerPreset(effect:Effect,bpm:number) {
  const bytes=exportMixerPreset(effect,bpm)
  return writeExport(effects[effect.type],'fst',new Blob([Uint8Array.from(bytes)]))
}
