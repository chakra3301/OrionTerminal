import { MAX_EFFECT_SLOTS } from './slotCount'
import { maxClipGain } from './clipGain'
import { isClassicPatch } from './classicSynth'
import { curveKinds } from './formatsCurve'
import { controlDials } from './flControlScale'
import { isPercussionPatch } from './percussion'
import { isNoteController, validNoteController } from './noteController'
import { isGranularPatch } from './granular'
import { isTravellerPatch } from './traveller'
import { isTransistorPatch } from './transistor'
import { isGmsPatch } from './gms'
import { isOgunPatch } from './ogun'
import { isMidiOut } from './midiOutSettings'
import { isSlicePatch } from './formatsSlices'
import { activeTarget, controllable, controllerLimit, controllerSource } from './automation'
import { compileFormula } from './formula'
import { isFmSettings } from './fm'
import { vorbisStream } from './waveVorbis'
import { isAdditiveSettings } from './additive'
import { isNativePatch } from './unitNative'
import { isFlexSettings } from './formatsFlex'
import { isDirectWavePatch, wavePcm } from './formatsDirectWave'
import { validModulation } from './oscControls'
import { isOsc3Settings } from './synth'
import { validateFont } from './font'
import { validateDrumKit } from './drumKit'
import { isChannelFunctions } from './channelFunctions'
import { isSamplerSettings } from './samplerSettings'
import { invoke, isTauri } from '@tauri-apps/api/core'
import { save } from '@tauri-apps/plugin-dialog'
import {uid,type Project,type AutomationPoint} from './model'
import { isValidRouting } from './audioRouting'
import { validateLayers } from './routingLayers'
import { kits, synths } from './project'
import { isValidEffect } from './fx'
import { bookSize } from './notebook'
import { audioExt } from './audioTypes'
export { audioExt }

const MiB = 1024 * 1024
export const maxFile = 256 * MiB

function check(condition:unknown, what:string):asserts condition {
  if (!condition) throw new Error('Invalid Orion DAW project ('+what+').')
}
const num = (v:unknown, min=0, max=1) => typeof v==='number' && Number.isFinite(v) && v>=min && v<=max
const int = (v:unknown, min:number, max:number) => Number.isInteger(v) && num(v,min,max)
const label = (s:unknown) => typeof s==='string' && s.length<=4096
const group = (s:unknown) => s===undefined||(label(s)&&s!=='')
const bool = (s:unknown) => typeof s==='boolean'
const color = (s:unknown) => typeof s==='string' && /^#[a-f\d]{6}$/i.test(s)
function identifiers(rows:{id:string}[], name:string) {
  const ids = new Set<string>()
  for (const row of rows) {
    check(row && label(row.id) && row.id.length>0 && !ids.has(row.id),name+' identifier')
    ids.add(row.id)
  }
  return ids
}
function array(v:unknown, min:number, max:number) {
  return Array.isArray(v) && v.length>=min && v.length<=max
}
export function parseProject(value:unknown):Project {
  const p = value as Project
  check(p && p.version===1 && label(p.name) && num(p.bpm,10,522) && num(p.swing),'header')
  check(p.ppq===undefined||int(p.ppq,1,65535),'timebase')
  check(p.keepSteps===undefined||bool(p.keepSteps),'step memory')
  check(p.autoCrossfade===undefined||bool(p.autoCrossfade),'automatic crossfades')
  check(p.triggerPatterns===undefined||bool(p.triggerPatterns),'pattern playback')
  check(p.chaseNotes===undefined||bool(p.chaseNotes),'note chase')
  check(p.playTruncated===undefined||bool(p.playTruncated),'truncated notes')
  check((p.masterPitch===undefined||num(p.masterPitch,-12,12))&&(p.signature===undefined||
    p.signature&&int(p.signature.numerator,1,32)&&[1,2,4,8,16,32].includes(p.signature.denominator)),'pitch or time signature')
  check(p.notes===undefined || (typeof p.notes==='string' && p.notes.length<=50000),'project notes')
  check(array(p.channels,1,512) && array(p.patterns,1,1024) && array(p.inserts,1,501)
    && array(p.clips,0,100000) && array(p.automation,0,1024) && array(p.mutedTracks,0,500),'structure')
  const channels = identifiers(p.channels,'channel')
  const patterns = identifiers(p.patterns,'pattern')
  const hidden=p.alternates??[]
  check(p.alternates===undefined||array(p.alternates,0,31),'alternate arrangements')
  const primary=p.arrangement??{id:'main',name:'Arrangement'}
  check(p.arrangement===undefined||!!p.arrangement&&int(p.arrangement.index??0,0,hidden.length),'active arrangement')
  const all=[primary,...hidden]
  identifiers(all,'arrangement')
  for(const row of all)check(label(row.name)&&row.name.trim().length>0&&row.name.length<=160,'arrangement name')
  const maxInsert = p.inserts.length-1
  if(p.links!==undefined) {
    check(array(p.links,0,1002),'MIDI links')
    for(const link of p.links)check(link&&int(link.insert,0,maxInsert)&&int(link.channel,0,15)&&int(link.cc,0,119)
      && link.cc!==64 && typeof link.target==='string','MIDI link')
  }
  const voices = new Set([...kits,...synths].map(([v])=>v).concat('sample','native'))
  const controls = (s:Project['inserts'][number] | Project['channels'][number]) =>
    label(s.name) && num(s.pan,-1,1) && bool(s.muted) && bool(s.solo)
  let sampleSize = 0
  for (const c of p.channels) {
    check((c.midiProgram===undefined||int(c.midiProgram,0,127))&&(c.midiBank===undefined||int(c.midiBank,0,16383)),'MIDI program')
    check((c.icon===undefined||int(c.icon,0,65535))&&controls(c) && color(c.color) && int(c.insert,0,maxInsert) && voices.has(c.voice)
      && num(c.tune,-120,120) && num(c.volume,0,1.25) && num(c.attack,0,30) && num(c.release,0,30)
      && num(c.cutoff,1,96000) && bool(c.reverse) && (c.source===undefined || label(c.source)),'channel')
    check(num(c.sampleStart ?? 0) && num(c.sampleEnd ?? 1) && (c.sampleStart ?? 0)<(c.sampleEnd ?? 1)
      && (c.normalize===undefined || bool(c.normalize)) && (c.loopSample===undefined || bool(c.loopSample)),'sample range')
    if(c.midiThrough!==undefined)check(bool(c.midiThrough),'MIDI channel through')
    if(c.ignoreMasterPitch!==undefined)check(bool(c.ignoreMasterPitch),'channel master pitch')
    if(c.wheel!==undefined)check(num(c.wheel),'modulation wheel')
    if(c.zipped!==undefined)check(typeof c.zipped==='boolean','compact channel')
    if(c.rackGroup!==undefined)check(typeof c.rackGroup==='string'&&c.rackGroup.trim().length>0&&c.rackGroup.length<=160,'rack group')
    if(c.classic!==undefined)check(isClassicPatch(c.classic,c.voice),'classic instrument patch')
    if(c.percussion!==undefined)check(isPercussionPatch(c.percussion,c.voice),'drum synth patch')
    if(c.controller!==undefined||isNoteController(c.voice))check(c.controller?.kind===c.voice&&!!c.controller&&validNoteController(c.controller),'note controller patch')
    if(c.granular!==undefined)check(c.voice==='sample'&&isGranularPatch(c.granular),'Granulizer patch')
    if(c.traveller!==undefined)check(c.voice==='sample'&&isTravellerPatch(c.traveller),'Wave Traveller patch')
    if(c.transistor!==undefined)check(c.voice==='transistor'&&isTransistorPatch(c.transistor),'Transistor Bass patch')
    if(c.gms!==undefined)check(c.voice==='gms'&&isGmsPatch(c.gms),'GMS patch')
    if(c.ogun!==undefined)check(c.voice==='ogun'&&isOgunPatch(c.ogun),'Ogun patch')
    if(c.piano!==undefined)check(c.voice==='flkeys'&&c.piano&&label(c.piano.name)&&c.piano.name.trim()&&
      new TextEncoder().encode(c.piano.name).length<=255&&!/[\x00-\x1f]/.test(c.piano.name)&&
      array(c.piano.values,15,15)&&c.piano.values.every(n=>num(n)),'FL Keys preset')
    if(c.mini!==undefined)check(array(c.mini,43,43)&&c.mini.every(n=>num(n)),'MiniSynth parameters')
    if(c.keys!==undefined)check(c.keys&&typeof c.keys==='object'&&!Array.isArray(c.keys)&&
      Object.entries(c.keys).every(([k,v])=>String(+k)===k&&int(+k,0,127)&&typeof v==='string'&&v.length<=160),'key labels')
    if (c.fm!==undefined) check(isFmSettings(c.fm),'FM operator settings')
    if (c.additive!==undefined) check(isAdditiveSettings(c.additive),'harmonic settings')
    if(c.voice==='midiout'||c.midiOut!==undefined)check(c.voice==='midiout'&&isMidiOut(c.midiOut),'MIDI output')
    if (c.native!==undefined||c.voice==='native')check(c.voice==='native'&&isNativePatch(c.native)&&!c.sample&&!c.font&&!c.drum,'native instrument')
    check(num(c.modX??.5)&&num(c.modY??.5),'instrument X/Y')
    sampleSize+=c.additive?.origin?.state.length??0
    sampleSize+=c.native?.state?.length??0
    check(sampleSize<maxFile,'instrument state size')
    if(c.flex!==undefined)check(isFlexSettings(c.flex),'FLEX preset')
    if(c.slices!==undefined)check(c.voice==='sample'&&!c.font&&!c.drum&&isSlicePatch(c.slices),'sliced audio')
    if(c.directWave!==undefined)check(isDirectWavePatch(c.directWave),'DirectWave preset')
    check((c.multiplier===undefined||num(c.multiplier,0,2))&&(c.bend===undefined||num(c.bend,-48,48))
      &&(c.bendRange===undefined||int(c.bendRange,1,48)),'channel multiplier or pitch')
    if (c.audioClip!==undefined)check(bool(c.audioClip),'audio clip')
    if (c.modulation!==undefined) check(validModulation(c.modulation),'envelopes and LFOs')
    if (c.osc3!==undefined) check(isOsc3Settings(c.osc3),'three oscillator settings')
    if(c.misc!==undefined)check(isChannelFunctions(c.misc),'channel functions')
    if (c.sampler!==undefined) check(isSamplerSettings(c.sampler),'sampler')
    if (c.drum!==undefined) {
      check(c.voice==='sample'&&!c.font&&!c.sample,'drum instrument')
      sampleSize+=validateDrumKit(c.drum)
      check(sampleSize<maxFile,'sample size')
    }
    if (c.font!==undefined) {
      sampleSize+=validateFont(c.font)
      check(sampleSize<maxFile,'sample size')
    }
    if (c.peaks !== undefined) check(array(c.peaks,1,4096) && c.peaks.every(v=>num(v)), 'audio preview')
    if (c.duration !== undefined) check(num(c.duration,0,86400),'audio duration')
    if (c.sample!==undefined) {
      check(typeof c.sample==='string' && /^data:(?:audio\/[\w.+-]+|application\/octet-stream)?;base64,[A-Za-z0-9+/]+=*$/.test(c.sample),'embedded audio')
      sampleSize+=c.sample.length
      check(sampleSize<maxFile,'sample size')
    }
  }
  let count=0
  for (const a of p.patterns) {
    check(label(a.name) && color(a.color) && num(a.length,1/1024,1_000_000) && array(a.notes,0,250000),'pattern')
    if(a.rackLoop!==undefined) {
      const loop=a.rackLoop
      check(loop&&bool(loop.enabled)&&['steps','all','advanced'].includes(loop.mode)&&loop.points&&
        typeof loop.points==='object'&&!Array.isArray(loop.points)&&Object.entries(loop.points).every(([id,value])=>
          channels.has(id)&&(num(value,1/1024,1_000_000)||typeof value==='string'&&['off','step','beat','bar'].includes(value))),'channel looping')
    }
    count+=a.notes.length
    check(count<=250000,'note count')
    identifiers(a.notes,'note')
    for (const n of a.notes) check(group(n.group) && group(n.rackStep) && (n.muted===undefined||bool(n.muted)) && channels.has(n.channel) && int(n.pitch,0,127) && num(n.velocity)
      && (n.slide===undefined||bool(n.slide)) && (n.portamento===undefined||bool(n.portamento))
      && num(n.fine??0,-1200,1200) && int(n.color??0,0,15) && num(n.release??0) && num(n.modX??0) && num(n.modY??0)
      && num(n.pan??0,-1,1) && num(n.start,0,1_000_000) && num(n.length,1e-7,1_000_000),'note')
  }
  check(isValidRouting(p.inserts),'mixer routing')
  check(validateLayers(p),'instrument layers')
  for (const t of p.inserts) {
    check(t && controls(t) && num(t.volume,0,1.25) && array(t.effects,0,MAX_EFFECT_SLOTS),'mixer')
    check((t.dock===undefined||t.dock==='left'||t.dock==='right')&&(t.color===undefined||color(t.color))
      &&(t.group===undefined||typeof t.group==='string'&&!!t.group.trim()&&t.group.length<=160)
      &&(t.icon===undefined||int(t.icon,0,65535))&&(t.separator===undefined||bool(t.separator)),'mixer appearance')
    check(num(t.separation??0,-1,1)&&num(t.latency??0,-2000,2000)
      && [t.invert,t.swap,t.bypass].every(v=>v===undefined||bool(v)),'mixer strip')
    if(t.eq!==undefined)check(array(t.eq,3,3)&&t.eq.every(b=>b&&num(b.gain,-18,18)
      &&num(b.frequency,10,16000)&&num(b.width)),'mixer EQ')
    for (const fx of t.effects) {
      check(fx===null || isValidEffect(fx),'effect')
      if(fx)check((fx.name===undefined||typeof fx.name==='string'&&!!fx.name.trim()&&fx.name.length<=160)&&
        (fx.color===undefined||color(fx.color)),'effect appearance')
      if(fx?.visual)sampleSize+=fx.visual.media.reduce((n,m)=>n+(m.data?.length??0),fx.visual.original?.length??0)
      if(fx?.book)sampleSize+=bookSize(fx.book)*2
      sampleSize+=(fx?.edison?.sample.length??0)+(fx?.edison?.footer?.length??0)+(fx?.native?.state?.length??0)+(fx?.nativeState?.length??0)
      check(sampleSize<maxFile,'effect state size')
      if(fx?.impulse) {
        sampleSize+=fx.impulse.pcm.length
        check(sampleSize<maxFile,'impulse response size')
      }
    }
  }
  if(p.controllers!==undefined){
    check(array(p.controllers,0,controllerLimit),'internal controller links')
    const linked=new Set<string>()
    for(const t of p.controllers){
      check(t&&int(t.source,0,maxInsert)&&int(t.slot,0,MAX_EFFECT_SLOTS-1)&&int(t.insert,0,maxInsert)&&controllerSource(p,t)
        &&activeTarget(p,t)&&controllable(t),'internal controller target')
      const key=t.insert+':'+t.target
      check(!linked.has(key),'duplicate controller target')
      linked.add(key)
      if(t.mapping!==undefined)compileFormula(t.mapping,true)
    }
  }
  if(p.links)for(const link of p.links)check(activeTarget(p,link),'MIDI link target')
  let totalPoints=0,entries=0,arrangementPoints=0
  const validatePoints=(points:AutomationPoint[])=>{
    check(array(points,0,50000),'automation source')
    totalPoints+=points.length
    arrangementPoints+=points.length
    check(arrangementPoints<=1000000&&totalPoints<=2000000,'automation point count')
    let previous=0
    for (const point of points) {
      check(point && num(point.step,previous,1_000_000) && num(point.value),'automation point')
      check(point.dial===undefined||typeof point.dial==='string'&&Object.hasOwn(controlDials,point.dial),'automation knob')
      check((point.shape===undefined||point.shape==='linear'||curveKinds.includes(point.shape))
        && (point.tension===undefined||num(point.tension,-1,1)),'automation curve')
      previous=point.step
    }
  }
  function validateLfo(l:import('./model').AutomationLfo){
    check(l&&bool(l.enabled)&&bool(l.additive)&&int(l.amount,0,128)&&int(l.speed,0,65536)&&
      int(l.curve,-128,128)&&int(l.skew,-128,128)&&int(l.pulse,-128,128)&&
      num(l.min)&&num(l.max)&&l.min!==l.max&&array(l.points,1,50000),'automation LFO')
    validatePoints(l.points)
    for(const linked of [l.speedLink,l.amountLink])if(linked!==undefined){
      check(array(linked,1,50000),'linked automation LFO')
      validatePoints(linked)
    }
  }
  let eventLanes=0
  for(const pattern of p.patterns)if(pattern.events!==undefined) {
    check(array(pattern.events,0,1024),'pattern event lanes')
    eventLanes+=pattern.events.length
    check(eventLanes<=4096,'pattern event lane count')
    identifiers(pattern.events,'event')
    const targets=new Set<string>()
    for(const lane of pattern.events){
      check(int(lane.insert,0,maxInsert)&&activeTarget(p,lane)&&lane.clips===undefined&&lane.lfo===undefined,'event target')
      check(lane.dialSteps===undefined||int(lane.dialSteps,1,65537),'event knob resolution')
      const key=lane.insert+'|'+lane.target
      check(!targets.has(key),'duplicate pattern event target')
      targets.add(key)
      validatePoints(lane.points)
      check((lane.points.at(-1)?.step??0)<=pattern.length+1e-7,'event outside pattern')
    }
  }
  totalPoints=0
  let commonMarkers=0
  const patternMarkers=new Set<string>()
  for(const row of [p,...hidden]) {
    arrangementPoints=0
    check(array(row.clips,0,100000)&&array(row.automation,0,1024)&&array(row.mutedTracks,0,500),'playlist structure')
    const clipIds=identifiers(row.clips,'clip')
    if(row.markers!==undefined) {
      check(array(row.markers,0,1024),'timeline markers')
      identifiers(row.markers,'marker')
      for(const m of row.markers)check(label(m.name) && color(m.color) && num(m.step,0,1_000_000)
        && (m.pattern===undefined || row===p&&patterns.has(m.pattern))
        && (m.signature===undefined||m.signature&&int(m.signature.numerator,1,32)&&[1,2,4,8,16,32].includes(m.signature.denominator))
        && (m.key===undefined||m.key&&int(m.key.root,0,11)&&bool(m.key.minor))
        && (m.songLoop===undefined||bool(m.songLoop)&&(!m.songLoop||m.pattern===undefined)),'marker')
    }
    identifiers(row.automation,'automation')
    for (const c of row.clips) check(group(c.group) && patterns.has(c.pattern) && num(c.start,0,1_000_000) && num(c.length,1e-7,1_000_000)
      && (c.take===undefined?c.takeLane===undefined:group(c.take)&&int(c.takeLane,0,500))
      && (c.autoIn===undefined||bool(c.autoIn)) && (c.autoOut===undefined||bool(c.autoOut))
      && num(c.gain??1,0,maxClipGain) && num(c.fadeIn??0,0,1_000_000) && num(c.fadeOut??0,0,1_000_000)
      && num(c.fadeInCurve??0,-1,1) && num(c.fadeOutCurve??0,-1,1)
      && int(c.track,0,499) && num(c.offset??0,0,1_000_000) && (c.muted===undefined || bool(c.muted)),'clip')
    check(row.mutedTracks.every(t=>int(t,0,499)),'muted track')
    if (row.tracks!==undefined) {
      check(row.tracks && typeof row.tracks==='object' && !Array.isArray(row.tracks),'track data')
      for (const [number,t] of Object.entries(row.tracks)) check(String(+number)===number && int(+number,0,499) && t && label(t.name) && color(t.color)
        && (t.grouped===undefined||bool(t.grouped)) && (t.collapsed===undefined||bool(t.collapsed))
        && (t.heightLock===undefined||bool(t.heightLock))&&(t.muteLock===undefined||bool(t.muteLock))
        && (t.height===undefined||int(t.height,16,180))&&(t.icon===undefined||int(t.icon,0,65535))
        && (t.linkedMute===undefined||bool(t.linkedMute))&&(t.mode===undefined||t.mode==='instrument'||t.mode==='audio')
        && (t.insert===undefined?t.mode===undefined:int(t.insert,0,maxInsert))
        && (t.channel===undefined?t.mode!=='instrument':channels.has(t.channel))
        && (t.pattern===undefined?t.mode!=='instrument':patterns.has(t.pattern)),'track')
    }
    for (const a of row.automation) {
      check(int(a.insert,0,maxInsert) && activeTarget(p,a),'automation')
      check(a.dialSteps===undefined||int(a.dialSteps,1,65537),'automation knob resolution')
      validatePoints(a.points)
      if(a.lfo!==undefined)validateLfo(a.lfo)
      if(a.clips!==undefined){
        check(array(a.clips,0,100000-clipIds.size),'automation clips')
        for(const clip of a.clips) {
          check(clip && label(clip.id) && clip.id.length>0 && !clipIds.has(clip.id),'automation clip identifier')
          clipIds.add(clip.id)
          check(group(clip.group)&&int(clip.track,0,499)&&num(clip.start,0,1_000_000)
            &&num(clip.length,1e-7,1_000_000)&&num(clip.offset??0,0,1_000_000)
            &&(clip.muted===undefined||bool(clip.muted)),'automation clip')
          if(clip.points!==undefined)validatePoints(clip.points)
          if(clip.lfo!==undefined){check(clip.points!==undefined,'shared automation LFO');validateLfo(clip.lfo)}
        }
      }
    }
    if(row===p) {
      for(const m of p.markers??[])if(m.pattern!==undefined)patternMarkers.add(m.id)
      commonMarkers=patternMarkers.size
    } else {
      check((row.markers?.length??0)+commonMarkers<=1024&&!row.markers?.some(m=>patternMarkers.has(m.id)),'shared markers')
    }
    entries+=clipIds.size
    check(entries<=500000,'placement count')
  }
  return p
}

export function dataUrl(blob:Blob):Promise<string> {
  return new Promise((resolve,reject)=>{
    const reader = new FileReader()
    reader.onload=()=>resolve(String(reader.result))
    reader.onerror=()=>reject(reader.error)
    reader.readAsDataURL(blob)
  })
}
export async function decodeAudio(blob:Blob) {
  if (!blob.size || blob.size>96*MiB) throw new Error('Choose an audio file up to 96 MiB.')
  const ctx = new OfflineAudioContext(1,1,44100)
  const input=await blob.arrayBuffer(),inner=vorbisStream(input)
  let playable = inner?new Blob([inner],{type:'audio/ogg'}):blob
  let audio:AudioBuffer
  try {
    audio=await ctx.decodeAudioData(inner??input)
  } catch {
    if(!isTauri())throw new Error('Could not decode audio. Try a PCM WAV file.')
    const wav=await invoke<ArrayBuffer>('daw_decode_audio',await playable.arrayBuffer())
    playable=new Blob([wav],{type:'audio/wav'})
    audio=await ctx.decodeAudioData(wav)
  }
  return {audio,playable}
}
async function waveUrl(audio:AudioBuffer,blob:Blob) {
  const h=new DataView(await blob.slice(0,44).arrayBuffer())
  if(h.byteLength>=44&&h.getUint32(0)===0x52494646&&h.getUint32(8)===0x57415645&&
    h.getUint32(12)===0x666d7420&&[1,3].includes(h.getUint16(20,true))&&
    [1,2].includes(h.getUint16(22,true))&&blob.size<=64*MiB)
    return dataUrl(new Blob([blob],{type:'audio/wav'}))
  const channels=Array.from({length:audio.numberOfChannels},(_,i)=>audio.getChannelData(i))
  const wave=wavePcm(channels.length,audio.length,audio.sampleRate,(channel,i)=>channels[channel]![i]!)
  if(!wave)throw new Error('DirectWave needs a mono or stereo zone up to 64 MiB of decoded PCM.')
  return wave.sample
}
export async function embedAudio(blob:Blob,forceWave=false) {
  const {audio,playable}=await decodeAudio(blob)
  const url=forceWave?await waveUrl(audio,playable):await dataUrl(new Blob([playable], {type:'application/octet-stream'}))
  const pcm = audio.getChannelData(0)
  const peaks = Array.from({length:512},(_,i)=>{
    const start = Math.floor(i*pcm.length/512)
    const end = Math.max(start+1,Math.floor((i+1)*pcm.length/512))
    let peak=0
    for(let j=start;j<end;j++) peak=Math.max(peak,Math.abs(pcm[j]!))
    return Math.round(Math.min(1,peak)*1000)/1000
  })
  return {sample:url, duration:audio.duration, peaks}
}

export async function fromPath(path:string) {
  const data = await invoke<ArrayBuffer>('daw_read_file',{path})
  return new File([data],path.split(/[\\/]/).pop()||'audio.wav')
}

export async function writeExport(name:string, extension:string, blob:Blob, exclusive=false) {
  if (blob.size>maxFile) throw new Error('Export exceeds 256 MiB. Shorten the song or trim the samples.')
  const filename = (name.replace(/[/\\:*?"<>|\x00-\x1F]/g,'_').slice(0,120) || 'Untitled')+'.'+extension
  if (isTauri()) {
    const path = await save({ defaultPath:filename, filters:[{name:extension.toUpperCase(),extensions:[extension]}] })
    if (!path) return false
    const bytes = await new Blob([exclusive?'\0':'',path,'\0',blob]).arrayBuffer()
    await invoke('daw_write_file',bytes)
  } else {
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = filename
    document.body.appendChild(a)
    a.click()
    a.remove()
    setTimeout(()=>URL.revokeObjectURL(url),10000)
  }
  return true
}

export type Recent = { id:string; name:string; updated:number; bpm:number; temporary?:boolean; parent?:string; automatic?:boolean }
export type Session = { project:Project; channel:string; pattern:string; mode:'pattern'|'song'; id:string }
let connection:Promise<IDBDatabase> | undefined
function db() {
  if (!connection) {
    connection = new Promise<IDBDatabase>((resolve,reject)=>{
      const request = indexedDB.open('orion-daw',1)
      request.onupgradeneeded = ()=>{
        request.result.createObjectStore('sessions')
        request.result.createObjectStore('catalog')
      }
      request.onerror = ()=>reject(request.error)
      request.onblocked=()=>reject(new Error('Local storage is waiting for another window.'))
      request.onsuccess = ()=>{
        const database=request.result
        database.onversionchange=()=>{database.close();connection=undefined}
        database.onclose=()=>{connection=undefined}
        resolve(database)
      }
    }).catch(err=>{ connection=undefined; throw err })
  }
  return connection
}
async function read<T>(table:'sessions'|'catalog',key?:string) {
  const database = await db()
  return new Promise<T>((resolve,reject)=>{
    const store = database.transaction(table).objectStore(table)
    const request = key ? store.get(key) : store.getAll()
    request.onsuccess = ()=>resolve(request.result)
    request.onerror = ()=>reject(request.error)
  })
}
// A failed IndexedDB transaction should never prevent switching projects.
// Keep the most recent unsaved revision accessible in this running app,
// always labelled temporary, and retry durable storage on the next edit.
const temporary=new Map<string,{session:Session;row:Recent}>()
let writes=Promise.resolve()
function queue<T>(fn:()=>Promise<T>) {
  const pending=writes.then(fn)
  writes=pending.then(()=>{},()=>{})
  return pending
}
async function commit(session:Session,row:Recent,prune:string[]=[]) {
  const database=await db()
  await new Promise<void>((resolve,reject)=>{
    const tx=database.transaction(['sessions','catalog'],'readwrite')
    tx.oncomplete=()=>resolve()
    tx.onabort=()=>reject(tx.error??new Error('Local save interrupted.'))
    const data=tx.objectStore('sessions'),catalog=tx.objectStore('catalog')
    try {
      data.put(session,row.id)
      catalog.put(row,row.id)
      for(const id of prune){data.delete(id);catalog.delete(id)}
    } catch(e){tx.abort();reject(e)}
  })
}
const entry=({id,project}:Session):Recent=>({id,name:project.name,bpm:project.bpm,updated:Date.now()})
export function persist(session:Session) {
  const row=entry(session)
  return queue(async()=>{
    try {
      await commit(session,row)
      temporary.delete(session.id)
      return true
    } catch {
      temporary.set(session.id,{session,row:{...row,temporary:true}})
      return false
    }
  })
}

export function saveVersion(session:Session,automatic=false) {
  const copy={...session,id:'version-'+uid()}
  const row={...entry(copy),parent:session.id,automatic}
  return queue(async()=>{
    const all=await read<Recent[]>('catalog')
    // Only retire rolling autosaves. Never prune a user-named version or a
    // working project, and never prune if writing its replacement fails.
    const prune=automatic?all.filter(v=>v.parent===session.id&&v.automatic)
      .sort((a,b)=>b.updated-a.updated).slice(4).map(v=>v.id):[]
    await commit(copy,row,prune)
    return row
  })
}
export async function versions(parent:string) {
  await writes
  return (await read<Recent[]>('catalog')).filter(v=>v.parent===parent).sort((a,b)=>b.updated-a.updated)
}

export async function recents() {
  await writes
  const rows=await read<Recent[]>('catalog').catch(e=>{
    if(!temporary.size)throw e
    return []
  })
  return [...rows.filter(r=>!r.parent&&!temporary.has(r.id)),...Array.from(temporary.values(),t=>t.row)]
    .sort((a,b)=>b.updated-a.updated)
}
export async function restore(id:string) {
  await writes
  const data=temporary.get(id)?.session??await read<Session>('sessions',id)
  if (!data || data.id!==id) throw new Error('Project missing from local storage.')
  parseProject(data.project)
  return data
}
