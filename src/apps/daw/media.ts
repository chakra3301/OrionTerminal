import { writeClassic } from './formatsClassic'
import { writeDmpatch } from './formatsPercussion'
import { expandedRack } from './rackLoops'
import { tempoMap } from './tempo'
import { resolveSlices, sliceCues, type SliceCues } from './formatsSlices'
import { renderAudio, renderDefaults } from './bounce'
import { drumBytes } from './drumKit'
import { openFlSource, type FlSource, importSequence, importFlZip, exportFlp, exportMidi, exportPlayableFlZip, exportFsc, exportFst } from './formats'
import { type Project, type Mode, type Channel, makePattern, uid } from './model'
import type { TimeRange } from './audioPlan'
import { renderWav } from './audio'
import { addChannel, stepNote } from './project'
import { audioExt, embedAudio, maxFile, parseProject, writeExport } from './persistence'

export type ExportType='wav'|'mid'|'fsc'|'dmpatch'|'tbio'|'fst'|'flp'|'zip'|'stems'|'oriondaw'
export async function readProject(file:File):Promise<{project:Project;warnings:string[];source?:FlSource}> {
  if(file.size>maxFile) throw new Error('Projects must be 256 MiB or smaller.')
  if(/\.(oriondaw|json)$/i.test(file.name))return {project:parseProject(JSON.parse(await file.text())),warnings:[]}
  const bytes=new Uint8Array(await file.arrayBuffer())
  if(/\.flp$/i.test(file.name)) {
    try {
      const result=openFlSource(bytes,file.name)
      parseProject(result.project)
      return result
    } catch {
      // Some older scores or non-project files carry a .flp extension.
      const result=importSequence(bytes,file.name)
      parseProject(result.project)
      result.warnings.push('This file can be imported but original-preserving edits are unavailable.')
      return result
    }
  }
  const result=/\.zip$/i.test(file.name)?await importFlZip(bytes,file.name):importSequence(bytes,file.name)
  parseProject(result.project)
  return result
}

export type Sample = Awaited<ReturnType<typeof embedAudio>> & {filename:string;cues?:SliceCues}
export async function prepareAudio(file:File,forceWave=false):Promise<Sample> {
  const audio=await embedAudio(file,forceWave)
  // A codec fallback may have converted a compressed WAV to ordinary PCM,
  // so inspect the original RIFF metadata when relinking a sliced loop.
  const cues=/\.wav$/i.test(file.name)?sliceCues(new Uint8Array(await file.arrayBuffer())):undefined
  return {...audio,filename:file.name,cues}
}
export function setSample(c:Channel,sample:Sample,rename:boolean) {
  const relink=!!c.source && audioExt.test(c.source) && !c.sample
  const preset=c.voice==='sample'&&!c.source&&!c.sample&&!!(c.sampler||c.modulation)&&!c.slices&&!c.drum&&!c.font
  delete c.font
  delete c.drum
  delete c.osc3
  delete c.fm
  delete c.ogun
  delete c.gms
  delete c.controller
  delete c.transistor
  delete c.classic
  delete c.percussion
  delete c.piano
  delete c.midiOut
  delete c.mini
  delete c.additive
  delete c.native
  delete c.flex
  delete c.directWave
  c.voice='sample'
  c.sample=sample.sample
  c.duration=sample.duration
  c.peaks=sample.peaks
  c.source=sample.filename
  if(c.granular)c.granular.regions=sample.cues?.regions.map(r=>r.start/sample.cues!.rate)
  if(relink||preset) {
    if(c.slices)resolveSlices(c,sample.cues)
    return
  }
  delete c.slices
  if(!c.audioClip)delete c.sampler
  if(rename)c.name=sample.filename.replace(/\.[^.]+$/,'')||'Audio'
  c.sampleStart=0
  c.sampleEnd=1
  c.reverse=false
  c.loopSample=false
  c.normalize=false
}
export function placeAudio(p:Project, sample:Sample, location?:{step:number;track:number}, id=uid(),patternId=uid()) {
  const c=addChannel(p,'sample','Audio')
  c.id=id
  setSample(c,sample,true)
  if(location) {
    c.audioClip=true
    c.ignoreMasterPitch=true
    c.sampler={mode:'stretch',sourceBpm:p.bpm}
    const clock=tempoMap(p)
    const length=Math.max(1/24,clock.step(clock.time(location.step)+sample.duration)-location.step)
    const a=makePattern(p.patterns.length+1,Math.ceil(length))
    a.id=patternId
    a.name=c.name
    a.color=c.color
    a.notes.push(stepNote(c.id,0,60,length,1))
    p.patterns.push(a)
    p.clips.push({id:uid(),pattern:a.id,start:location.step,track:location.track,length})
  }
  return c
}

export async function exportProject(kind:ExportType,project:Project,mode:Mode,patternId:string,channelId:string,tail:boolean,progress:(s:string)=>void,cancel:AbortSignal,range?:TimeRange) {
  const binary=(bytes:Uint8Array,type:string)=>new Blob([new Uint8Array(bytes)],{type})
  const pattern=project.patterns.find(p=>p.id===patternId)!
  let blob:Blob|undefined
  let name=project.name
  switch(kind) {
    case 'oriondaw':
      parseProject(project)
      blob=new Blob([JSON.stringify(project)],{type:'application/json'})
      break
    case 'wav': blob=await renderWav(project,mode,patternId,tail,range);break
    case 'mid': blob=binary(exportMidi(project,mode,patternId,range),'audio/midi');break
    case 'flp': blob=binary(exportFlp(project),'application/octet-stream');break
    case 'tbio': {
      const patch=project.channels.find(c=>c.id===channelId)?.classic
      if(!patch||patch.kind!=='toxic')throw new Error('Select Toxic Biohazard first.')
      name=patch.name||project.name
      blob=binary(writeClassic(patch,false),'application/octet-stream')
      break
    }
    case 'dmpatch': {
      const patch=project.channels.find(c=>c.id===channelId)?.percussion
      if(!patch||patch.kind!=='drumpad')throw new Error('Select a single Drumpad first.')
      name=patch.name
      blob=binary(writeDmpatch(patch),'application/octet-stream')
      break
    }
    case 'fst':
      name=project.channels.find(c=>c.id===channelId)!.name
      blob=binary(exportFst(project,channelId),'application/octet-stream')
      break
    case 'zip': blob=binary(await exportPlayableFlZip(project,progress,cancel),'application/zip');break
    case 'fsc': blob=binary(exportFsc(expandedRack(project,patternId),patternId,channelId),'application/octet-stream')
      name=pattern.name+' - '+project.channels.find(c=>c.id===channelId)!.name
      break
    case 'stems': blob=await renderAudio(project,mode,patternId,range,
      {...renderDefaults,bits:16,tail:tail?'leave':'cut',split:true},cancel,progress);break
  }
  if(!blob||cancel.aborted)return false
  if(mode==='pattern'&&['wav','stems','mid'].includes(kind))name+=' - '+pattern.name
  if(range&&['wav','stems','mid'].includes(kind))name+=' - selection'
  if(kind==='stems')name+=' stems'
  return writeExport(name,kind==='stems'?'zip':kind,blob)
}

export function embeddedBytes(channels:Channel[]) {
  let n=0
  for(const channel of channels) {
    n+=channel.sample?.length??0
    if(channel.additive)for(const part of channel.additive.parts)n+=part.image?.pixels?.length??0
    if(channel.drum)n+=drumBytes(channel.drum)
    if(channel.font)for(const sample of channel.font.samples)n+=sample.sample.length
  }
  return n
}

// Insert a score into the current pattern, or align a MIDI arrangement with
// the playhead. Keep the destination tempo, mix and existing Channel rack.
export function mergeSequence(p:Project, incoming:Project, patternId:string, channelId:string, step:number, track:number, score:boolean) {
  if(score) {
    const a=p.patterns.find(row=>row.id===patternId)!
    const notes=incoming.patterns.flatMap(row=>row.notes.map(n=>({...n,channel:channelId})))
    a.notes=a.notes.filter(n=>n.channel!==channelId).concat(notes)
    const length=notes.reduce((end,n)=>Math.max(end,Math.ceil(n.start+n.length)),a.length)
    if(length>a.length) {
      for(const clip of p.clips)if(clip.pattern===a.id&&clip.length===a.length&&!clip.offset)clip.length=length
      a.length=length
    }
  } else {
    if(incoming.clips.some(clip=>track+clip.track>=500))throw new Error('These MIDI tracks do not fit in the Playlist.')
    for(const ch of incoming.channels) {
      const target=addChannel(p,ch.voice,ch.name)
      Object.assign(target,ch,{insert:target.insert})
    }
    p.patterns.push(...incoming.patterns)
    for(const clip of incoming.clips)p.clips.push({...clip,start:step+clip.start,track:track+clip.track})
  }
  parseProject(p)
}
