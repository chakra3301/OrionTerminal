import { planSlots, slotPlan } from './formatsFlSlots'
import { LEGACY_EFFECT_SLOTS } from './slotCount'
import { rawCurve } from './curve'
import { controllerNames } from './noteController'
import { writeNoteController } from './formatsNoteController'
import { writeChannelControls } from './formatsMisc'
import { flPpq } from './flTiming'
import { writeFpc } from './formatsFpc'
import { audioPlacements, envelopeData, sampleControls, type AudioPlacement } from './formatsFlSampler'
import { writePre } from './formatsFlPre'
import { audioExt } from './audioTypes'
import { canExportMixerPreset, writeEffect } from './formatsFlEffects'
import { toWire } from './flControlScale'
import { patternEvents, automationClips, automationEnvelope, automationLink, controllerLink, mixerBase, type AutomationClip } from './formatsFlAutomation'
import { drumPad } from './drumKit'
import { clamp, stepsPerBeat, type Channel, type Effect, type Note, type Project } from './model'
import { safeName } from './formatsBinary'
import { flMarkerLabel } from './formatsMarkers'
import { noteLength, rackMode, rackPoints, rackValue } from './formatsRack'
import { writeModRows, writeOscState } from './formatsModulation'
import { exportSytrus } from './formatsSytrusEdit'
import { exportNativeHarmonic } from './formatsHarmonicEdit'
import { additiveFm } from './formatsHarmor'
import { defaultAdditive } from './additive'
import { writeFlex } from './formatsFlex'
import { writeMini } from './formatsMini'
import { writeSlices } from './formatsSlices'
import { writeOgun } from './formatsOgun'
import { autoTimbre } from './ogunAuto'
import { writeClassic } from './formatsClassic'
import { classicNames, defaultClassic, isClassic } from './classicSynth'
import { writePercussion } from './formatsPercussion'
import { defaultPercussion, isPercussion, percussionNames } from './percussion'
import { writeGranular } from './formatsGranular'
import { writeTraveller } from './formatsTraveller'
import { writeTransistor } from './formatsTransistor'
import { writeGms } from './formatsGms'
import { writeKeys } from './keysSettings'
import { defaultMini } from './mini'
import { writeMidiOut } from './formatsMidiOut'
import { eqPosition } from './insertEq'
import { wavePlans, writeDirectWave, type WavePlan } from './formatsWaveWriter'
import { flattenLayers } from './formatsFlChannel'
import { writeTrack } from './formatsFlTrack'
import { clipPeriods } from './editorsSources'

// Use 20.9 for scores, and 21.0's 60-byte Playlist items for editable
// audio placements, gains and fades. The larger mixer requires the
// 25.2 layout. Never copy opaque plugin state.
const defaultPpq = 960
const tickFor = (project:Project) => (steps: number) => {
  const n = Math.round(steps * (project.ppq??defaultPpq) / stepsPerBeat(project))
  if (!Number.isSafeInteger(n) || n < 0 || n > 0x7fffffff) throw new Error('FL timing is out of range.')
  return n
}
const bgr = (color: string) => parseInt(color.slice(5,7)+color.slice(3,5)+color.slice(1,3),16)

export class FLWriter {
  private parts: Uint8Array[] = []
  // Verified with FL 26.2.2.5735. FL 26.2 extends the growable mixer with E53 after each E236. The slot
  // numbers still use E98 / E212 and six address bits in E223/E225/E227.
  constructor(audio=false,readonly modern=false,readonly extended=false) {
    if(extended)this.modern=true
    this.blob(199, new TextEncoder().encode(extended?'26.2.0\0':modern?'25.2.3\0':audio?'21.0.0\0':'20.9.0\0'))
    this.numeric(159, 0)
    if(this.modern)this.numeric(169,7)
  }
  numeric(id: number, value: number) {
    const out = new Uint8Array(1 + (1 << (id >>> 6)))
    out[0] = id
    for (let i=1; i<out.length; i++) out[i] = value >>> (8 * (i-1))
    this.parts.push(out)
  }
  blob(id: number, data: Uint8Array) {
    let len = data.length
    const header = [id]
    do {
      header.push((len & 127) | (len > 127 ? 128 : 0))
      len >>>= 7
    } while (len)
    this.parts.push(Uint8Array.from(header), data)
  }
  text(id: number, value: string) {
    const name = id===230?value.slice(0,1024):safeName(value,id===196?255:id===241||id===203?160:id===205?128:100)
    const data = new Uint8Array(2 * (name.length+1))
    const view = new DataView(data.buffer)
    for (let i=0; i<name.length; i++) view.setUint16(i*2, name.charCodeAt(i), true)
    this.blob(id, data)
  }
  finish(mode: 0 | 16 | 32 | 48 | 64, channels: number,ppq=defaultPpq) {
    const size = this.parts.reduce((n,b) => n + b.length, 0)
    if(size+22>128*1024*1024)throw new Error('The FL file exceeds 128 MiB.')
    const out = new Uint8Array(22 + size)
    const view = new DataView(out.buffer)
    out.set([70,76,104,100,6,0,0,0,mode]) // FLhd
    view.setUint16(10,channels,true)
    view.setUint16(12,mode>=32 ? 96 : ppq,true)
    out.set([70,76,100,116],14) // FLdt
    view.setUint32(18,size,true)
    let pos = 22
    for (const part of this.parts) {
      out.set(part,pos)
      pos += part.length
    }
    return out
  }
}

function writeInstrument(out: FLWriter, channel: Channel, samples?:ReadonlyMap<string,string>,wave?:WavePlan) {
  const drum=isPercussion(channel.voice)?channel.voice:undefined
  const retained=channel.voice==='additive'?exportNativeHarmonic(channel.additive):undefined
  const fm=channel.voice==='fm'||channel.voice==='additive'
  if (channel.controller || isClassic(channel.voice) || channel.voice==='transistor' || drum || channel.voice==='osc3' || channel.voice==='mini' || channel.voice==='flkeys' || channel.voice==='gms' || channel.voice==='ogun' || channel.drum || fm || channel.flex || wave || channel.granular || channel.traveller || channel.slices || channel.midiOut) {
    out.text(201,channel.controller?controllerNames[channel.controller.kind]:channel.voice==='transistor'?'Transistor Bass':isClassic(channel.voice)?classicNames[channel.voice]:drum?percussionNames[drum]:wave?'DirectWave':channel.granular?'Fruity Granulizer':channel.traveller?'Wave Traveller':channel.slices?'Fruity Slicer':channel.drum?'FPC':channel.flex?'FLEX':channel.midiOut?'MIDI Out':fm?retained?.kind??'Sytrus':channel.voice==='gms'?'GMS':channel.voice==='ogun'?channel.ogun?.auto?'Autogun':'Ogun':channel.voice==='flkeys'?'FL Keys':channel.voice==='mini'?'MiniSynth':'3x Osc')
    const wrapper = new Uint8Array(52)
    wrapper[8] = 2
    wrapper[16] = 80
    out.blob(212,wrapper)
  }
  out.text(203,channel.name)
  out.numeric(155,channel.icon??0)
  out.numeric(128,bgr(channel.color))
  if(channel.controller)out.blob(213,writeNoteController(channel.controller))
  else if(isClassic(channel.voice))out.blob(213,writeClassic(channel.classic??defaultClassic(channel.voice)))
  else if(drum)out.blob(213,writePercussion(channel.percussion??defaultPercussion(drum)))
  else if(wave)out.blob(213,writeDirectWave(wave))
  else if(channel.granular)out.blob(213,writeGranular(channel.granular))
  else if(channel.traveller)out.blob(213,writeTraveller(channel.traveller,samples?.get(channel.id)??(channel.source==='Wave Traveller'?'':channel.source??'')))
  else if(channel.slices)out.blob(213,writeSlices(channel.slices,samples?.get(channel.id)??channel.source??'',channel.duration))
  else if (channel.drum) out.blob(213,writeFpc(channel,samples))
  else if(channel.flex)out.blob(213,writeFlex(channel.flex))
  else if(channel.midiOut)out.blob(213,writeMidiOut(channel.midiOut))
  else if(channel.voice==='ogun')out.blob(213,writeOgun(channel.ogun&&autoTimbre(channel.ogun)))
  else if(channel.voice==='transistor')out.blob(213,writeTransistor(channel.transistor))
  else if(channel.voice==='gms')out.blob(213,writeGms(channel.gms))
  else if(channel.voice==='flkeys')out.blob(213,writeKeys(channel.piano))
  else if(channel.voice==='mini')out.blob(213,writeMini(channel.mini??defaultMini))
  else if(retained){out.blob(213,retained.bytes);return retained.shift}
  else if (fm) {
    const patch=channel.voice==='additive'?additiveFm(channel.additive??defaultAdditive):channel.fm
    const native=exportSytrus(patch,samples?undefined:channel.tune,channel.modX,channel.modY)
    out.blob(213,native.bytes)
    return native.shift
  }
  else if (channel.voice==='osc3') out.blob(213,writeOscState(channel))
}

function channelLevels(c:Channel,pluginPitch:number,sample:boolean) {
  const levels = new Uint8Array(24)
  const view = new DataView(levels.buffer)
  view.setInt32(0,Math.round((1+c.pan)*6400),true)
  view.setInt32(4,Math.round(c.volume*12800),true)
  const tuning=sample&&c.sampler?.mode==='stretch'?0:(c.tune-pluginPitch)*100+(c.sampler?.fine??0)
  view.setInt32(8,Math.round(tuning+(c.bend??0)*100),true)
  view.setInt32(12,sample?c.modulation?.[87]??256:256,true)
  if(sample&&c.modulation){
    view.setInt32(16,c.modulation[88]!,true)
    view.setInt32(20,c.modulation[90]!,true)
  }
  return levels
}

function writeSample(out:FLWriter,c:Channel,bpm:number,placement:boolean,source?:string,gated=false) {
  out.blob(215,sampleControls(c,bpm,placement,out.modern))
  const useGate=c.sampler?.oneShot===false||gated&&!c.sampler?.oneShot
  if(!placement&&c.modulation){
    let index=0
    writeModRows(c.modulation,row=>{
      out.blob(218,index++===1&&useGate&&!c.modulation![18]?envelopeData(c):row)
    })
  }else if(!placement && (useGate || c.sampler?.sustain!==undefined)) {
    out.blob(218,envelopeData())
    out.blob(218,envelopeData(c))
  }
  if(source)out.text(196,source)
}

// Sampler and Audio Clip presets are channel records. Only emit the
// filename for relinking. An empty sampler is a reusable settings preset.
function samplePreset(c:Channel,bpm:number) {
  const audio=!!c.audioClip
  const out=new FLWriter(audio)
  const file=c.source?.split(/[\\/]/).at(-1)
  if(c.source&&(!file||file.length>255||!audioExt.test(file)||safeName(file,255)!==file||file.includes(':')))
    throw new Error('The Sampler preset needs a plain audio filename. Relink the sample first.')
  out.numeric(64,0)
  out.numeric(21,audio?4:0)
  out.text(192,c.name)
  out.numeric(155,c.icon??0)
  out.numeric(128,bgr(c.color))
  out.numeric(0,1)
  writePre(out,c)
  if(c.sampler?.root!==undefined)out.numeric(135,c.sampler.root)
  out.blob(219,channelLevels(c,0,true))
  writeChannelControls(out,c)
  if(c.sampler?.cut||c.sampler?.cutBy)out.numeric(132,(c.sampler.cut??0)+65536*(c.sampler.cutBy??0))
  writeSample(out,c,bpm,audio,file)
  return out.finish(32,1)
}

// Instrument plugin presets omit the enclosing channel and mixer routes.
export function exportFst(project: Project, channelId: string) {
  const channel = project.channels.find(c => c.id===channelId)
  if(!channel)throw new Error('Select a channel first.')
  const wave=wavePlans([channel]).get(channel.id)
  if(channel.font&&!wave?.sources)
    throw new Error('DirectWave presets require up to 128 linked PCM zones and 48 MiB of expanded audio. Try the playable ZIP instead.')
  if(channel.voice==='sample'&&!channel.granular&&!channel.traveller&&!channel.slices&&!channel.drum&&!wave&&
    !channel.font&&!channel.directWave&&!channel.additive)return samplePreset(channel,project.bpm)
  if (!channel.controller && !isClassic(channel.voice) && !isPercussion(channel.voice) && channel.voice!=='osc3' && channel.voice!=='fm' && channel.voice!=='mini' && channel.voice!=='flkeys' && channel.voice!=='ogun' && channel.voice!=='transistor' && channel.voice!=='gms' && channel.voice!=='additive' && !channel.drum && !channel.flex && !wave && !channel.granular && !channel.traveller && !channel.slices && !channel.midiOut)
    throw new Error('Select Three Oscillator, a drum synth, BooBass, Sakura, Toxic Biohazard, Transistor Bass, Kepler, Kepler Exo, SimSynth, Plucked!, BeepMap, PoiZone, Sawer, MiniSynth, FM Operator, additive synth, FLEX, FL Keys, GMS, Ogun, MIDI Out, Drum Pads, Granulizer, Wave Traveller, slices or a multisample instrument to export a preset.')
  const out = new FLWriter()
  writeInstrument(out,channel,undefined,wave)
  return out.finish(48,1)
}

export const modByte=(v=.5)=>Math.round(v<=.5?v*256:128+(v-.5)*254)
function noteData(notes: Note[], channels: Map<string, number>, aliases:Map<string,number>,ticks:ReturnType<typeof tickFor>) {
  const data = new Uint8Array(24 * notes.length)
  const view = new DataView(data.buffer)
  const sorted = [...notes].sort((a,b) => a.start-b.start || a.pitch-b.pitch)
  sorted.forEach((note,i) => {
    const at = i*24
    const ref = channels.get(note.channel)
    if (ref === undefined) throw new Error('A note refers to a missing channel.')
    view.setInt32(at, ticks(note.start), true)
    view.setUint16(at+4, note.slide?0x4008:0x4000, true)
    view.setUint16(at+6, ref, true)
    view.setInt32(at+8, noteLength(note,ticks), true)
    view.setInt16(at+12, note.pitch===60 ? aliases.get(note.channel)??60 : note.pitch, true)
    data[at+16] = Math.round(120+clamp(note.fine??0,-1200,1200)/10)
    data[at+18] = Math.round(128*clamp(note.release??.5,0,1))
    data[at+19] = ((note.color??0)&15)|(note.portamento?16:0)|(note.muted?32:0)
    data[at+20] = Math.round(64 + 64 * clamp(note.pan ?? 0, -1, 1))
    data[at+21] = Math.round(128 * clamp(note.velocity, 0, 1))
    data[at+22] = modByte(note.modX)
    data[at+23] = modByte(note.modY)
  })
  return data
}

function stepPitches(project:Project) {
  const aliases=new Map<string,number>()
  for(const c of project.channels)if(c.drum)aliases.set(c.id,drumPad(c.drum,60)?.pitch??60)
  return aliases
}

export function exportFsc(project: Project, patternId: string, channelId: string): Uint8Array {
  // FSC holds one piano roll. Source tracks retain their performance even
  // when thru is off, destination rolls include the routed child notes.
  if(!project.layers?.some(layer=>layer.source===channelId))project=flattenLayers(project,patternId)
  const pattern = project.patterns.find(p => p.id === patternId)
  const notes = pattern?.notes.filter(n => n.channel === channelId)
  if (!notes?.length) throw new Error('Select a channel with notes in the current pattern.')
  const out = new FLWriter()
  if(project.signature) {
    out.numeric(17,project.signature.numerator)
    out.numeric(18,project.signature.denominator)
  }
  out.numeric(65, 0)
  out.blob(224, noteData(notes, new Map([[channelId, 0]]),stepPitches(project),tickFor(project)))
  writeMarkers(out,project,patternId)
  return out.finish(16, 1,project.ppq)
}

function writeMarkers(out:FLWriter,project:Project,pattern?:string) {
  const ticks=tickFor(project)
  const markers = project.markers?.filter(m=>m.pattern===pattern).sort((a,b)=>a.step-b.step)
  for (const marker of markers ?? []) {
    const position=ticks(marker.step)
    if (position>0xffffff) throw new Error('A timeline marker is beyond this FL layout’s 24-bit position limit.')
    const label=flMarkerLabel(marker)
    const write=(kind:number)=>{
      out.numeric(148,position+kind*0x1000000)
      out.numeric(33,kind===8?marker.signature!.numerator:4)
      out.numeric(34,kind===8?marker.signature!.denominator:4)
      out.text(205,label)
    }
    const loop=marker.songLoop&&pattern===undefined
    if(marker.signature)write(8)
    if(loop)write(4)
    if(!loop&&!marker.signature)write(0)
  }
}

function playlistData(project: Project, lanes:AutomationClip[], audio:Map<string,AudioPlacement>) {
  const ticks=tickFor(project)
  const ids = new Map(project.patterns.map((p,i) => [p.id, i+1]))
  const width=mixerBase(project)===0x7000?80:audio.size?60:32
  const automation=lanes.flatMap(lane=>lane.clips.map(clip=>({source:lane.source,clip})))
  const data = new Uint8Array(width * (project.clips.length+automation.length))
  const view = new DataView(data.buffer)
  if (width>=60) for(let i=0;i<data.length;i+=width) {
    view.setUint32(i+32,i/width+1,true)
    view.setFloat32(i+52,1,true)
    if(width===80)view.setFloat64(i+64,1,true)
  }
  const ordered = [...project.clips].sort((a,b) => a.start-b.start || a.track-b.track)
  automation.forEach(({source,clip},i)=>{
    const at=i*width
    view.setInt32(at,ticks(clip.start),true)
    view.setUint16(at+4,0x5000,true)
    view.setUint16(at+6,source,true)
    view.setInt32(at+8,Math.max(1,ticks(clip.length)),true)
    view.setInt16(at+12,499-clip.track,true)
    data.set([120,0,64,0,64,100,128,128],at+16)
    if(clip.muted)data[at+19]=32
    view.setFloat32(at+24,(clip.offset??0)/stepsPerBeat(project),true)
    view.setFloat32(at+28,((clip.offset??0)+clip.length)/stepsPerBeat(project),true)
  })
  ordered.forEach((clip,i) => {
    const at = (i+automation.length)*width
    const placement=audio.get(clip.pattern)
    const id = ids.get(clip.pattern)
    if (!placement && id === undefined) throw new Error('A Playlist clip refers to a missing pattern.')
    if (clip.track < 0 || clip.track >= 500) throw new Error('The FL Playlist supports up to 500 tracks.')
    view.setInt32(at, ticks(clip.start), true)
    view.setUint16(at+4, 0x5000, true)
    view.setUint16(at+6, placement?.index??(0x5000 + id!), true)
    view.setInt32(at+8, Math.max(1, ticks(clip.length)), true)
    view.setInt16(at+12, 499 - clip.track, true)
    data[at+16] = 120
    data[at+18] = 64
    if (clip.muted) data[at+19] = 32
    data[at+20] = 64
    data[at+21] = 100
    data[at+22] = data[at+23] = 128
    const offset=clip.offset??0
    if(placement) {
      view.setFloat32(at+24,offset*placement.msPerStep,true)
      view.setFloat32(at+28,(offset+clip.length)*placement.msPerStep,true)
      view.setFloat32(at+36,(clip.fadeIn??0)*15000/project.bpm,true)
      view.setFloat32(at+40,rawCurve(clip.fadeInCurve),true)
      view.setFloat32(at+44,(clip.fadeOut??0)*15000/project.bpm,true)
      view.setFloat32(at+48,rawCurve(clip.fadeOutCurve),true)
      view.setFloat32(at+52,clip.gain??1,true)
    } else {
      view.setInt32(at+24,ticks(offset),true)
      view.setInt32(at+28,ticks(offset+clip.length),true)
    }
  })
  return data
}

export function writeAutomation(out:Pick<FLWriter,'numeric'|'text'|'blob'>,clip:AutomationClip) {
  // Disabled LFO ranges are informational in Orion. An edited point can
  // leave this range, so rebuild the smallest range covering the new values.
  if(clip.lfo&&!clip.lfo.enabled){
    const {min,max}=clip.lfo
    let low=Math.min(min,max),high=Math.max(min,max)
    for(const p of clip.points){
      const value=toWire(p.value,clip)
      low=Math.min(low,Math.round(value*12800)/12800)
      high=Math.max(high,Math.round(value*12800)/12800)
    }
    clip={...clip,lfo:{...clip.lfo,min:min<=max?low:high,max:min<=max?high:low}}
  }
  out.numeric(64,clip.source)
  out.numeric(21,5)
  out.text(201,'')
  out.text(203,clip.name)
  out.numeric(128,clip.target==='pan'?0xc6a97b:0x87b28f)
  out.numeric(0,1)
  const levels=new Uint8Array(24)
  const view=new DataView(levels.buffer)
  view.setInt32(0,Math.round((clip.lfo?.min??0)*12800),true)
  view.setInt32(4,Math.round((clip.lfo?.max??1)*12800),true)
  view.setInt32(12,256,true)
  out.blob(219,levels)
  out.blob(234,automationEnvelope(clip))
}

function writeTrackNames(out:FLWriter, project:Project) {
  const muted = new Set(project.mutedTracks)
  const lanes = new Set([...muted,...Object.keys(project.tracks ?? {}).map(Number)])
  for (const i of [...lanes].sort((a,b) => a-b)) {
    const track = project.tracks?.[i]
    out.blob(238,writeTrack(project,i,muted.has(i),bgr))
    if (track?.name) out.text(239,track.name)
  }
}

export function writeSlot(out:FLWriter,plugin:{name:string;state:Uint8Array},i:number,slot:number,style?:Pick<Effect,'name'|'color'>) {
  out.text(201,plugin.name)
  const wrapper=new Uint8Array(52)
  const fields=new DataView(wrapper.buffer)
  fields.setUint32(0,i,true)
  fields.setUint32(4,slot,true)
  fields.setUint32(8,2,true)
  fields.setUint32(16,320,true)
  out.blob(212,wrapper)
  if(style?.name)out.text(203,style.name)
  out.numeric(155,0)
  out.numeric(128,style?.color?bgr(style.color):0x565148)
  if(plugin.name!=='Fruity dB Meter'||plugin.state.length)out.blob(213,plugin.state)
}
export function exportMixerPreset(effect:Effect,bpm=120) {
  const plugin=writeEffect(effect,bpm,true)
  if(!plugin)throw new Error('This effect cannot be exported as an FL Studio preset.')
  const out=new FLWriter()
  writeSlot(out,plugin,0,0,effect)
  return out.finish(48,1)
}

function writeMixer(out:FLWriter, project:Project,sizes:number[]) {
  // Event 103 includes Master and the reserved current-track source.
  // Event 235 stops at the highest destination on the growable mixer.
  const controls: number[] = []
  const special=out.modern?project.inserts.length:126
  if(out.modern)out.numeric(103,special+1)
  for (let i=0; i<=special; i++) {
    const strip = i===special ? undefined : project.inserts[i]
    if(strip?.color)out.numeric(149,bgr(strip.color))
    if(strip?.icon)out.numeric(95,strip.icon)
    if (strip?.name && strip.name!== (i ? 'Insert '+i : 'Master')) out.text(204,strip.name)
    const flags = new Uint8Array(12)
    const view = new DataView(flags.buffer)
    const dock=i && i!==special ? (strip?.dock==='left'?0:strip?.dock==='right'?128:64) : 0
    const status = dock | (strip?.bypass ? 0 : 4) | (strip?.muted ? 0 : 8) |
      (strip?.solo ? 4096 : 0) | (strip?.invert ? 1 : 0) | (strip?.swap ? 2 : 0) | (strip?.separator ? 1024 : 0)
    view.setFloat32(0,clamp(strip?.latency??0,-2000,2000),true)
    view.setUint32(4,status,true)
    out.blob(236,flags)
    const routing = new Uint8Array(special+1)
    const base = mixerBase(project)*65536 + 0x400000*i
    const sendBase=base+(out.modern?0x2000:0x1f40)
    const size=sizes[i]??LEGACY_EFFECT_SLOTS
    if(out.extended)out.numeric(53,size)
    for(let slot=0;slot<size;slot++) {
      const fx=strip?.effects[slot]
      const plugin=fx&&writeEffect(fx,project.bpm)
      if(fx&&plugin) {
        writeSlot(out,plugin,i,slot,fx)
        const dest=base+slot*65536
        controls.push(0,dest+0x1f00,fx.enabled?1:0,0,dest+0x1f01,Math.round(fx.mix*12800))
      }
      out.numeric(98,slot)
    }
    if (strip) {
      controls.push(0,base+0x1fc0,Math.round(strip.volume*12800))
      controls.push(0,base+0x1fc1,Math.round(strip.pan*6400))
      if(strip.separation)controls.push(0,base+0x1fc2,Math.round(strip.separation*64))
      strip.eq?.forEach(({gain,frequency,width},i)=>{
        controls.push(0,base+0x1fd0+i,Math.round(gain*100))
        controls.push(0,base+0x1fd8+i,Math.round(eqPosition(frequency)*65536))
        controls.push(0,base+0x1fe0+i,Math.round(width*65536))
      })
    }
    if (i && i!==special) {
      const main = strip?.route && strip.route<special ? strip.route : 0
      if (!strip?.noOutput) {
        routing[main] = 1
        if (strip) controls.push(0,sendBase+main,12800)
      }
      for (const send of strip?.sends ?? []) {
        if (send.insert>=special || (!strip?.noOutput&&send.insert===main)) continue
        routing[send.insert] = 1
        controls.push(0,sendBase+send.insert,Math.round(send.amount*12800))
      }
    }
    out.blob(235,out.modern?routing.subarray(0,Math.max(1,1+routing.lastIndexOf(1))):routing)
    if(out.modern){
      out.numeric(165,3)
      out.numeric(166,1)
      out.numeric(49,0)
    }
    out.numeric(154,-1)
    out.numeric(147,i ? -1 : 0)
  }
  const data = new Uint8Array(controls.length*4)
  const view = new DataView(data.buffer)
  controls.forEach((v,i) => view.setInt32(i*4,v,true))
  out.blob(225,data)
}

// Beta score interchange only. Assign sounds in FL Studio after opening.
export function exportFlp(project: Project): Uint8Array {
  return writeFlp(project, new Map())
}

// A native Playlist item triggers its pattern once. Older Orion projects
// tiled it until the end of the item. Materialize those cycles only on
// exchange, including partial initial/final cycles and alternate timelines.
function explicitRepeats(project:Project):Project {
  const ticks=tickFor(project)
  const unit=stepsPerBeat(project)/(project.ppq??defaultPpq)
  const periods=clipPeriods(project)
  let total=0
  const expand=(row:Pick<Project,'clips'>)=>{
    const clips:Project['clips']=[]
    const limit=()=>{throw new Error('Too many repeated clips for FL Studio. Shorten the Playlist or lengthen the patterns.')}
    for(const c of row.clips) {
      const source=periods.get(c.pattern)
      if(source===0){clips.push(c);total++;continue}
      const period=source&&ticks(source)
      if(!period)throw new Error('A Playlist clip has no pattern at the requested timing resolution.')
      const from=ticks(c.start),length=Math.max(1,ticks(c.length)),initial=ticks(c.offset??0)
      let phase=initial%period
      const count=Math.ceil((length+phase)/period)
      total+=count
      if(total>500_000||clips.length+count>100_000)limit()
      if(initial+length<=period){clips.push(c);continue}
      for(let at=0;at<length;){
        const duration=Math.min(period-phase,length-at)
        clips.push({...c,start:(from+at)*unit,length:duration*unit,offset:phase*unit,
          fadeInCurve:at===0?c.fadeInCurve:undefined,fadeOutCurve:at+duration===length?c.fadeOutCurve:undefined,
          fadeIn:at===0?c.fadeIn:undefined,fadeOut:at+duration===length?c.fadeOut:undefined})
        at+=duration
        phase=0
      }
    }
    if(total>500_000||clips.length>100_000)limit()
    return clips
  }
  return {...project,clips:expand(project),alternates:project.alternates?.map(row=>({...row,clips:expand(row)}))}
}

export function writeFlp(project: Project, samples: ReadonlyMap<string,string>,gated?:ReadonlySet<string>): Uint8Array {
  if(project.ppq!==undefined&&flPpq(project.ppq)!==project.ppq)project={...project,ppq:flPpq(project.ppq)}
  project=explicitRepeats(flattenLayers(project,undefined,true))
  const slots=planSlots(project)
  const planned={...project,[slotPlan]:slots}
  project=planned
  const layers=new Map(project.layers?.map(r=>[r.source,r]))
  if (!project.channels.length || !project.patterns.length) throw new Error('Add a pattern and a channel first.')
  const audio=audioPlacements(project,samples)
  const audioChannels=new Set(Array.from(audio.values(),a=>a.index))
  if(audio.size)project={...project,patterns:project.patterns.filter(p=>!audio.has(p.id))}
  if (project.patterns.length > 999) throw new Error('This FL layout supports at most 999 patterns.')
  const channels = new Map(project.channels.map((channel,i) => [channel.id, i]))
  const aliases=stepPitches(project)
  const timelines:Project[]=(project.alternates??[]).map(r=>({
    ...project,...r,tracks:r.tracks,markers:r.markers,
  }))
  if(timelines.length>=32)throw new Error('Too many FL arrangements.')
  const active=clamp(project.arrangement?.index??0,0,timelines.length)
  timelines.splice(active,0,{...project,name:project.arrangement?.name??'Arrangement'})
  // One automation channel can be placed on multiple Playlists. Keep
  // distinct edited curves independent, even for the same destination.
  const lanes:AutomationClip[]=[]
  const shared=new Map<string,number>()
  const byRow=timelines.map(row=>{
    const items=automationClips(row,canExportMixerPreset)
    const register=(lane:AutomationClip)=>{
      const key=lane.address+':'+lane.parameter+':'+JSON.stringify([lane.points,lane.lfo])
      const source=shared.get(key)
      if(source!==undefined)lane.source=source
      else {
        lane.source=project.channels.length+lanes.length
        if(lane.source>=512)throw new Error('Not enough FL channel slots to export automation.')
        shared.set(key,lane.source)
        lanes.push(lane)
      }
    }
    // E227 references the actual source channel, which can differ from
    // the local index when the same clip is used in multiple arrangements.
    items.forEach(register)
    const occupied=new Set([...row.mutedTracks,...row.clips.map(c=>c.track)])
    for(const lane of items)for(const c of lane.clips)occupied.add(c.track)
    const free=Array.from({length:500},(_,i)=>i).filter(i=>!occupied.has(i))
    const extra:AutomationClip[]=[]
    for(const lane of items)for(const [key,parameter] of [['speedLink',0x600],['amountLink',0x604]] as const){
      const points=lane.lfo?.[key]
      if(!points)continue
      if(!points.length||points.length>50000)throw new Error('An LFO automation link needs 1 to 50,000 points.')
      const track=free.shift()??lane.track
      if(row.mutedTracks.includes(track))throw new Error('Free an unmuted Playlist track to export the LFO controls.')
      const child:AutomationClip={
        source:0,address:lane.source,parameter,scale:1,track,beat:lane.beat,
        target:lane.target,insert:lane.insert,length:lane.length,points,
        name:(key==='speedLink'?'LFO Speed · ':'LFO Amount · ')+lane.name,
        clips:lane.clips.map(({id,start,length,offset})=>({id,track,start,length,offset})),
      }
      register(child)
      extra.push(child)
    }
    return [...items,...extra]
  })
  // Orion adds the wheel to channel tune. FL's pitch automation replaces
  // wheel position (event 219), so include static tuning in every point.
  for(const lane of lanes) {
    if(lane.address>=0x2000||lane.parameter!==4)continue
    const c=project.channels[lane.address]!
    if(samples.has(c.id)&&c.sampler?.mode==='stretch')continue
    const shift=(c.tune+(c.sampler?.fine??0)/100)/96
    if(shift)lane.points=lane.points.map(p=>({...p,value:clamp(p.value+shift,0,1)}))
  }
  if(project.inserts.length>501)throw new Error('The FL mixer supports Master and up to 500 inserts.')
  const out = new FLWriter(!!audio.size,mixerBase(project)===0x7000,slots.extended)
  const ticks=tickFor(project)
  out.numeric(156, Math.round(project.bpm * 1000))
  out.numeric(67, 1)
  out.numeric(9, project.clips.length ? 1 : 0)
  out.numeric(11, Math.round(project.swing * 128))
  if(project.masterPitch)out.numeric(80,Math.round(project.masterPitch*100))
  out.numeric(17, project.signature?.numerator??4)
  out.numeric(18, project.signature?.denominator??4)
  out.numeric(30,Number(project.playTruncated??project.chaseNotes!==false))
  out.text(194, project.name)
  const waves=wavePlans(project.channels)
  out.text(195,waves.size?'DirectWave envelopes, loops and velocity are approximate. Relink any missing samples.':
    'Orion Studio score export. Assign sounds to any empty Sampler channels.')
  const groups=new Map([['Unsorted',0]])
  for(const c of project.channels)if(c.rackGroup&&!groups.has(c.rackGroup))groups.set(c.rackGroup,groups.size)
  for(const name of groups.keys())out.text(231,name)
  let controls=0
  let loopPoints=0
  project.patterns.forEach((p, i) => {
    out.numeric(65, i+1)
    if(p.events?.length) {
      const data=patternEvents(project,p,ticks,canExportMixerPreset,samples)
      controls+=data.length/12
      if(controls>1_000_000)throw new Error('Too many FL pattern events.')
      if(data.length)out.blob(223,data)
    }
    if (p.notes.length) out.blob(224, noteData(p.notes, channels, aliases,ticks))
    if(p.rackLoop)for(const [id,point] of rackPoints(p)){
      const index=channels.get(id)
      if(index===undefined)throw new Error('A Channel rack loop refers to a missing channel.')
      if(++loopPoints>400_000)throw new Error('Too many Channel rack loop points for FL Studio.')
      out.numeric(160,index)
      out.numeric(161,rackValue(point))
    }
  })
  for(const lane of lanes)out.blob(227,automationLink(lane))
  for(const link of project.controllers??[]) {
    out.blob(227,controllerLink(project,link,canExportMixerPreset))
    if(link.mapping)out.text(230,link.mapping)
  }
  project.channels.forEach((c,i) => {
    out.numeric(64,i)
    const placement=audioChannels.has(i)
    const layer=layers.get(c.id)
    const sample = !c.slices && !c.traveller && samples.get(c.id)
    const wave=waves.get(c.id)
    out.numeric(21,layer?3:placement?4:c.controller||isClassic(c.voice)||c.voice==='transistor'||isPercussion(c.voice)||c.voice==='osc3'||c.voice==='fm'||c.voice==='mini'||c.voice==='flkeys'||c.voice==='ogun'||c.voice==='gms'||c.voice==='additive'||c.drum||c.flex||wave||c.granular||c.traveller||c.slices||c.midiOut ? 2 : 0)
    const pluginPitch=writeInstrument(out,c,samples,wave)??0
    out.numeric(0,c.muted ? 0 : 1)
    if(c.zipped)out.numeric(15,1)
    if(c.rackGroup)out.numeric(145,groups.get(c.rackGroup)??0)
    out.numeric(out.modern?104:22,c.insert)
    if(sample)writePre(out,c)
    else out.numeric(70,c.reverse ? 2 : 0)
    if (c.sampler?.root!==undefined) out.numeric(135,c.sampler.root)
    const levels=channelLevels(c,pluginPitch,!!sample)
    if(layer) {
      for(const b of layer.branches) {
        const child=channels.get(b.target)
        if(child===undefined||child===i||layers.has(b.target))throw new Error('Invalid or nested FL Layer route.')
        out.numeric(94,child)
      }
      out.numeric(144,(layer.random?1:0)|(layer.crossfade?2:0))
    }
    out.blob(219,levels)
    writeChannelControls(out,c)
    if (c.sampler?.cut || c.sampler?.cutBy) out.numeric(132,(c.sampler.cut ?? 0)+65536*(c.sampler.cutBy ?? 0))
    if(!sample&&(c.misc||c.bendRange!==undefined||c.ignoreMasterPitch))out.blob(215,sampleControls(c,project.bpm,false))
    if(!sample&&c.voice==='osc3'&&!c.modulation&&(c.sampler?.sustain!==undefined||c.attack!==0||c.release!==.01)) {
      out.blob(218,envelopeData())
      out.blob(218,envelopeData(c))
    }
    if (sample)writeSample(out,c,project.bpm,placement,sample,gated?.has(c.id))
  })
  for(const lane of lanes)writeAutomation(out,lane)
  project.patterns.forEach((p,i) => {
    out.numeric(65,i+1)
    out.text(193,p.name)
    out.numeric(150,bgr(p.color))
    if(p.rackLoop){
      out.numeric(26,Number(p.rackLoop.enabled))
      out.numeric(162,rackMode(p.rackLoop))
    }
    out.numeric(164,ticks(p.length))
    writeMarkers(out,project,p.id)
  })
  timelines.forEach((row,index)=>{
    out.numeric(99,index)
    out.text(241,row.name)
    out.blob(233,playlistData(row,byRow[index]!,audio))
    writeMarkers(out,row)
    writeTrackNames(out,row)
  })
  out.numeric(100,active)
  writeMixer(out,project,slots.sizes)
  return out.finish(0, project.channels.length+lanes.length,project.ppq)
}
