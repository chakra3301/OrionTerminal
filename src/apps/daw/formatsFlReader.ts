import { maxClipGain, minClipGain } from './clipGain'
import { normalizedCurve } from './curve'
import { wrapperWarning } from './unitWrapper'
import { channelScale, readFunctions } from './formatsMisc'
import { flPpq } from './flTiming'
import { readFpc } from './formatsFpc'
import { readVfx } from './formatsVfx'
import type { FlLayout } from './formatsFlLayout'
import { patchBudget, patcherPlan } from './formatsPatchBay'
import { readOsc3 } from './formatsOsc3'
import { importMixer } from './formatsFlMixer'
import { MixerEffects, readEffect } from './formatsFlEffects'
import { channelSettings, importLayers, samplerSettings, mapKits, type RackEntry } from './formatsFlChannel'
import { readPre } from './formatsFlPre'
import { readDx10 } from './formatsDx10'
import { readSytrus } from './formatsSytrus'
import { readMini } from './formatsMini'
import { attachSliceAudio, readSlices } from './formatsSlices'
import { readNativeHarmonic } from './formatsHarmonicEdit'
import { readFlex } from './formatsFlex'
import { readOgun } from './formatsOgun'
import { readPercussion } from './formatsPercussion'
import { rememberReference } from './formatsReference'
import { readClassic } from './formatsClassic'
import { readMorphine } from './formatsMorphine'
import { classicKind } from './classicSynth'
import { percussionKind } from './percussion'
import { readGranular } from './formatsGranular'
import { readTraveller } from './formatsTraveller'
import { readNoteController } from './formatsNoteController'
import { readTransistor } from './formatsTransistor'
import { readGms } from './formatsGms'
import { readKeys } from './keysSettings'
import { readMidiOut } from './formatsMidiOut'
import { embeddedWave, linkWave, readDirectWave } from './formatsDirectWave'
import { FlAutomation } from './formatsFlAutomation'
import { TrackLinks } from './formatsFlTrack'
import { clamp, emptyProject, makeChannel, makePattern, stepsPerBar, stepsPerBeat, uid, type Arrangement, type Channel, type Note, type Pattern, type Project, type TimeMarker } from './model'
import { finishImport, inferVoice, Reader, safeName } from './formatsBinary'
import { flMarkerName } from './formatsMarkers'
import { RackLoops } from './formatsRack'
import { LegacySteps, ts404Fallback, waspFallback } from './formatsLegacySteps'

// Field widths and compatibility branches follow the local fl-studio-research
// event, note and playlist studies. Unknown event payloads stay opaque.
export function* flEvents(file: Reader) {
  let count = 0
  while (file.remaining) {
    const tag = file.tag()
    const block = file.take(file.dword(true))
    if (tag !== 'FLdt') continue
    const base=block.byteOffset-file.bytes.byteOffset
    const data = new Reader(block)
    while (data.remaining) {
      if (++count > 1_000_000) throw new Error('Too many FL events.')
      const start=base+block.length-data.remaining
      const id = data.byte()
      // FL 25.2+ projects in the 2026 installation include an extended tag
      // followed by a descriptor. Its top two bits specify payload width.
      const group = id === 172 ? data.dword(true) >>> 30 : id >>> 6
      const payload = data.take(group === 3 ? data.variable(true) : 1 << group)
      if (id === 172) continue
      const view = new DataView(payload.buffer, payload.byteOffset, payload.length)
      const value = group === 0 ? payload[0]! : group === 1 ? view.getUint16(0, true)
        : group === 2 ? view.getUint32(0, true) : 0
      yield {id, payload, view, value,start,block:base-4}
    }
  }
}

// Effect preset files are not runnable plugin bundles. Decode only a single
// recognized native 201/213 pair and let the caller handle other FST kinds.
export function importMixerPreset(bytes:Uint8Array,bpm=120) {
  if(bytes.length>128*1024*1024)throw new Error('Preset exceeds 128 MiB.')
  if(bytes.length<22)return
  const file=new Reader(bytes)
  if(file.tag()!=='FLhd')return
  const header=new Reader(file.take(file.dword(true)))
  if(header.word(true)!==48)return
  let name=''
  let alias='',tint='',wide=false
  let state:DataView|undefined
  for(const {id,view,payload,value} of flEvents(file)) {
    if(id===199)wide=parseInt(new TextDecoder().decode(payload.subarray(0,32)))>=12
    if(id===203)alias=safeName(new TextDecoder(wide||payload[1]===0?'utf-16le':'windows-1252').decode(payload.subarray(0,1024)),160)
    if(id===128)tint=value===0x565148?'':color(value)
    if(id===201) {
      if(name||payload.length>1024)return
      const decoder=new TextDecoder(payload[1]===0?'utf-16le':'windows-1252')
      name=safeName(decoder.decode(payload))
    }
    if(id===213) {
      if(!name||state)return
      state=view
    }
  }
  if(!state&&/^fruity dB meter$/i.test(name))state=new DataView(new ArrayBuffer(0))
  if(!state)return
  const effect=readEffect(name,state,clamp(bpm,10,522))
  if(effect&&alias)effect.name=alias
  if(effect&&tint)effect.color=tint
  return effect?{name,effect}:undefined
}

function nativePreset(bytes:Uint8Array) {
  if(bytes.length>128*1024*1024)throw new Error('Preset exceeds 128 MiB.')
  if(bytes.length<22)return
  const file=new Reader(bytes)
  if(file.tag()!=='FLhd')return
  const header=new Reader(file.take(file.dword(true)))
  if(![32,48].includes(header.word(true)))return
  let state:Uint8Array|undefined
  let name=''
  for(const {id:tag,payload} of flEvents(file)) {
    if(tag===201) {
      if(name||payload.length>1024)return
      const decoder=new TextDecoder(payload[1]===0?'utf-16le':'windows-1252')
      name=safeName(decoder.decode(payload))
    }
    if(tag===213) {
      if(!name||state)return
      state=payload
    }
  }
  if(state)return {name,state}
}

export function importVfxPreset(bytes:Uint8Array) {
  const preset=nativePreset(bytes)
  if(!preset)return
  const warnings=new Set<string>()
  const outputs=readVfx(preset.name,preset.state,warnings)
  if(outputs)return {name:preset.name,outputs,warnings:[...warnings]}
}

// A Patcher preset can append channels, layers and mixer inserts. Keep the
// complete plan separate from the single-generator preset loader.
export function preparePatcher(bytes:Uint8Array,name:string,p:Project,index:number,id?:string,slot?:number) {
  const preset=nativePreset(bytes)
  if(!preset||!/^Patcher$/i.test(preset.name))return
  return patcherPlan(preset.state,p,{index,name:safeName(name.replace(/\.fst$/i,''))||'Patcher',id,slot})
}

function color(value: number) {
  return '#' + [0, 8, 16].map(shift => ((value >>> shift) & 255).toString(16).padStart(2, '0')).join('')
}
const modValue=(v:number)=>v<=128?v/256:.5+(v-128)/254

export function importFL(bytes: Uint8Array, filename: string, sampleFiles?: Map<string,string>,layout?:FlLayout) {
  const file = new Reader(bytes)
  if (file.tag() !== 'FLhd') throw new Error('Invalid FL file signature.')
  const header = new Reader(file.take(file.dword(true)))
  const mode = header.word(true)
  if(layout&&mode!==0)throw new Error('Source-preserving edits require a standalone FL Studio project.')
  if (sampleFiles && mode !== 0) throw new Error('Expected an FL Studio project inside the ZIP.')
  const preset = mode === 32 || mode === 48
  if (mode !== 0 && mode !== 16 && !preset) throw new Error('Unsupported FL file type. Use a project, score or supported channel preset.')
  header.word(true)
  const rawPpq = header.word(true)
  const ppq=mode===0?flPpq(rawPpq):rawPpq
  if (!rawPpq) throw new Error('Invalid FL timing resolution.')
  const project = emptyProject()
  if(mode===0) {
    project.ppq=ppq
    project.chaseNotes=false
    project.playTruncated=false
    project.triggerPatterns=true
  }
  else if(mode===16)project.ppq=ppq
  const trackLinks=new TrackLinks()
  const steps = (ticks: number) => ticks * stepsPerBeat(project) / ppq
  const warnings = new Set<string>()
  if(ppq!==rawPpq)warnings.add('FL Studio plays this project at '+ppq+' PPQ. The header specifies '+rawPpq+'.')
  const automation = new FlAutomation(layout?.audit)
  const effects = new MixerEffects(layout?.audit?.effect)
  const rackLoops=new RackLoops()
  const legacySteps=new LegacySteps()
  const patterns = new Map<number, Pattern>()
  const morphineNoise=new Map<Channel,string>()
  const channels = new Map<number, RackEntry>()
  let samplePreset:Channel|undefined
  let sampleBlocked=false
  const referenced = new Set<string>()
  const audioPatterns = new Map<number, Pattern>()
  const explicitLengths = new Map<number, number>()
  const patternMarkers: {marker:TimeMarker; number:number}[] = []
  let activeMarker:TimeMarker | undefined
  let signatureMarker=false, numerator=4,markerNumerator=4
  const loops=new Set<number>()
  const startSignatures=new Map<number,number>()
  const signature=(top:number,bottom:number)=>{
    if(top>=1&&top<=32&&[1,2,4,8,16,32].includes(bottom)) {
      if(top!==4||bottom!==4)project.signature={numerator:top,denominator:bottom as 1|2|4|8|16|32}
      else project.signature=undefined
    } else warnings.add('An unsupported time signature was omitted.')
  }
  let inArrangement = false
  const patternFor = (number: number) => {
    let pat = patterns.get(number)
    if (!pat) {
      if (patterns.size + audioPatterns.size >= 1024) throw new Error('Too many patterns.')
      pat = makePattern(number || 1,stepsPerBar(project))
      patterns.set(number, pat)
    }
    return pat
  }
  const channelFor = (number: number) => {
    let entry = channels.get(number)
    if (!entry) {
      if (channels.size >= 512) throw new Error('Too many channels.')
      entry = {channel: makeChannel('keys', '', 0), type: 0, plugin: '', file: ''}
      channels.set(number, entry)
    }
    return entry
  }
  let version = 0, flags = 0, patternNo = 1, noteCount = 0, clipCount = 0, arrangement = 0
  let track = -1
  let trackColor = ''
  const routes = new Map<number, Uint8Array>()
  let current: RackEntry | undefined
  // The rack, patterns, inserts and automation links are shared, but each
  // arrangement owns its Playlist, track settings and time markers.
  const rows = new Map<number,{row:Arrangement; playlist?:DataView}>()
  const currentRow = () => {
    let item = rows.get(arrangement)
    if(!item) {
      if(rows.size>=32)throw new Error('Too many FL arrangements.')
      item={row:{id:uid(),name:rows.size?'Arrangement '+(rows.size+1):'Arrangement',clips:[],automation:[],mutedTracks:[]}}
      rows.set(arrangement,item)
    }
    return item
  }
  let selected: number | undefined
  let mixerParams: DataView | undefined
  let initialLevels: DataView | undefined
  let decoder = new TextDecoder('utf-16le')
  let hasTempo = false
  let fineTempo=0
  let compressedPatches = 0
  const patchers=new Map<string,Uint8Array>()
  let embeddedBytes=0
  let mixer = false
  let insert = 0
  const insertNames = new Map<number, string>()
  const insertColors = new Map<number,string>()
  const insertIcons = new Map<number,number>()
  const insertFlags = new Map<number, number>()
  const insertLatencies = new Map<number, number>()
  const displayGroups:string[]=[]
  let legacySlot = -1
  for (const {id, payload, value, view,start:eventStart,block} of flEvents(file)) {
    if(id!==161)rackLoops.reset()
    if(id!==230)automation.mapping()
    layout?.record(id,id===238&&payload.length>=13?view.getUint32(0,true):value,payload,eventStart,block,
      mixer?undefined:current?.channel.id,patternNo,insert,arrangement,track)
    const text = () => safeName(decoder.decode(payload.subarray(0, 4096)),id===241?160:id===205?128:100)
    if (id === 199) {
      const producer = safeName(new TextDecoder().decode(payload.subarray(0, 128)))
      // Some channel presets (e.g. FLEX 21.0) omit the patch component.
      const full=preset&&/^\d+\.\d+$/.test(producer)?producer+'.0':producer
      const parts = full.match(/^(\d+)\.(\d+)\.(\d+)(?:\.\d+)*$/)
      const legacyPreset = mode === 48 && (producer === '2.5.4'||producer==='2.9.0')
      if (!parts || (!legacyPreset && Number(parts[1]) < 3) || Number(parts[1]) > 26) throw new Error('Unsupported FL producer version.')
      version = Number(parts[1])*1e6 + Number(parts[2])*1e3 + Number(parts[3])
      if(layout)layout.version=version
      if (version < 11_005_005) decoder = new TextDecoder('windows-1252')
    } else if (id === 169) flags = value
    else if (id === 227) automation.link(view,version)
    else if (id === 230) automation.mapping(decoder.decode(payload.subarray(0,2050)).split('\0',1)[0]?.trim())
    else if (id === 216) initialLevels = view
    else if(id===231&&displayGroups.length<512)displayGroups.push(text())
    else if (id === 194) project.name = text() || project.name
    else if (id === 156 || (id === 66 && !hasTempo)) {
      project.bpm = id === 156 ? value / 1000 : value+fineTempo
      hasTempo = true
      if(id===156)fineTempo=-1
    } else if(id===93&&fineTempo>=0&&value<1000) {
      if(hasTempo)project.bpm+=value/1000-fineTempo
      fineTempo=value/1000
    } else if (id === 11) project.swing = clamp(value / 128, 0, 1)
    else if(id===80&&value)project.masterPitch=clamp(view.getInt16(0,true)/100,-12,12)
    else if(id===17)numerator=value
    else if(id===18)signature(numerator,value)
    else if(id===30&&mode===0)project.playTruncated=!!value
    else if (id === 65) { patternNo = value; inArrangement = false }
    else if(mode===0&&current&&!mixer&&version>=11_000_000&&version<12_000_000&&(id===91||id===92||id===72))
      legacySteps.read(patternNo,current.channel.id,id,value)
    else if(mode===0&&(id===26||id===160||id===161||id===162))rackLoops.read(patternFor(patternNo),id,value,warnings)
    else if (id === 148) {
      const step = steps(value & 0xffffff)
      signatureMarker=(value>>>24)===8
      markerNumerator=4
      activeMarker = step>1_000_000 ? undefined : {id:uid(),name:'',color:'#d4b673',step}
      if (activeMarker) {
        layout?.bindMarker(activeMarker.id)
        if (inArrangement) {
          const markers=currentRow().row.markers??=[]
          if((value>>>24)===4&&!loops.has(arrangement)){
            loops.add(arrangement)
            activeMarker.songLoop=true
            activeMarker.name='Loop'
          }
          if(markers.length<1024)markers.push(activeMarker)
          else warnings.add('Only the first 1,024 markers per arrangement were imported.')
        } else if(patternMarkers.length<1024)patternMarkers.push({marker:activeMarker,number:patternNo})
      }
    } else if(id===33&&signatureMarker)markerNumerator=value
    else if(id===34&&signatureMarker&&activeMarker) {
      if(markerNumerator>=1&&markerNumerator<=32&&[1,2,4,8,16,32].includes(value)){
        activeMarker.signature={numerator:markerNumerator,denominator:value as 1|2|4|8|16|32}
        activeMarker.name=markerNumerator+'/'+value
        if(!activeMarker.step&&inArrangement&&value===(project.signature?.denominator??4))startSignatures.set(arrangement,markerNumerator)
      } else warnings.add('An unsupported time signature was omitted.')
    } else if (id === 205 && activeMarker) {
      flMarkerName(activeMarker,text())
      // FL stores meter and song loop as separate marker kinds.
      if(activeMarker.songLoop&&inArrangement){
        const markers=currentRow().row.markers!
        const previous=markers.at(-2)
        if(markers.at(-1)===activeMarker&&previous?.signature&&previous.step===activeMarker.step&&previous.name===activeMarker.name){
          previous.songLoop=true
          layout?.joinMarkers(previous.id,activeMarker.id)
          markers.pop()
        }
      }
      activeMarker = undefined
    }
    else if (id === 193) {
      const name = text()
      if (name) patternFor(patternNo).name = name
    } else if (id === 150) patternFor(patternNo).color = color(value)
    else if (id === 164 && value > 0 && value < 0x7fffffff) explicitLengths.set(patternNo, steps(value))
    else if (id === 223 && mode===0) automation.patterns.collect(patternFor(patternNo),view,steps,stepsPerBar(project))
    else if (id === 224) {
      const width = version < 8_001_000 ? 20 : 24
      if (payload.length % width) throw new Error('Incomplete FL note record.')
      noteCount += payload.length / width
      if (noteCount > 250_000) throw new Error('Too many notes.')
      const pattern = patternFor(patternNo)
      for (let at = 0; at < payload.length; at += width) {
        const start = steps(view.getInt32(at, true))
        const duration=view.getInt32(at+8,true)
        const length=duration===0||duration===-1?1:steps(duration)
        if (start < 0 || length < 0 || start + length > 1_000_000) throw new Error('FL note timing is out of range.')
        const channel = channelFor(view.getUint16(at+6, true)).channel.id
        referenced.add(channel)
        const pitch = width === 20 ? payload[at+12]! : view.getInt16(at+12, true)
        if (pitch < 0 || pitch > 127) warnings.add('Pitches outside MIDI range were clamped.')
        const pan = clamp((payload[at+width-4]! - 64) / 64, -1, 1)
        const velocity = clamp(payload[at+width-3]! / 128, 0, 1)
        // Legacy event-224 migrations are versioned, independent of the
        // switch from 20-byte to 24-byte records (note_migrations.py).
        let flags=payload[at+width-5]!
        if(version<5_003_000)flags=((flags&15)<<2)|(flags&240)
        const fine=version<3_001_006?120:payload[at+(width===20?13:16)]!
        const release=version<6_005_000?64:payload[at+width-6]!
        const x=payload[at+width-2]!,y=payload[at+width-1]!
        const note:Note={id:uid(),channel,start,length,pitch:clamp(pitch,0,127),velocity,pan,muted:!!(flags&32)}
        if(duration<=0)note.rackStep=note.id
        if(payload[at+4]!&8)note.slide=true
        if(flags&16)note.portamento=true
        if(flags&15)note.color=flags&15
        if(fine!==120)note.fine=(clamp(fine,0,240)-120)*10
        if(release!==64)note.release=clamp(release/128,0,1)
        if(x!==128)note.modX=modValue(x)
        if(y!==128)note.modY=modValue(y)
        pattern.notes.push(note)
        layout?.note(patternNo,note.id)
        const bar=stepsPerBar(project)
        pattern.length = Math.max(pattern.length, Math.ceil((start + length)/bar) * bar)
      }
    } else if (id === 64) current = channelFor(value)
    else if (id === 201 && preset && !current) {
      current = channelFor(0)
      current.plugin = text()
    } else if (id === 99 || id === 233) {
      current = undefined
      inArrangement = true
      track = -1
      if (id === 99) {
        arrangement = value
        currentRow()
      } else {
        const item=currentRow()
        if(item.playlist?.byteLength)throw new Error('Duplicate Playlist in an FL arrangement.')
        item.playlist=view
      }
    } else if (id === 100) selected = value
    else if (id === 241) {
      const {row}=currentRow()
      row.name=text()||row.name
    } else if (id === 238 && payload.length >= 13) {
      track = view.getUint32(0, true) - 1
      trackColor = color(view.getUint32(4, true))
      trackLinks.read(currentRow().row,track,view,trackColor)
    } else if (id === 239 && track >= 0 && track < 500) {
      const name = text()
      if (name) {
        const tracks=currentRow().row.tracks??={}
        tracks[track] = {...tracks[track],name, color:trackColor}
      }
    } else if (mixer && id === 201) {
      legacySlot=-1
      effects.begin(text())
    } else if(mixer&&id===203){
      effects.label(safeName(decoder.decode(payload.subarray(0,4096)),160))
    } else if(mixer&&id===128){
      effects.color(color(value))
    } else if (mixer && id === 212) {
      effects.wrapper()
      // FL 10–11 wrappers carry the insert and slot. These streams have
      // neither a slot-end event nor placeholders for unused slots.
      legacySlot=version<12_000_000&&payload.length>=8&&view.getUint32(0,true)===insert-1?view.getUint32(4,true):-1
    } else if (mixer && id === 213) {
      effects.state(view,project.bpm)
      if(legacySlot>=0) {
        effects.finish(insert-1,legacySlot)
        legacySlot=-1
      }
    }
    else if (mixer && id === 98) effects.finish(insert-1,value)
    else if (id === 235 && insert > 1 && insert <= 501) {
      routes.set(insert-1, payload.subarray(0,501))
    } else if (id === 225) {
      mixerParams = view
    } else if (id === 236 || id === 204 || id === 149 || id === 42 || id===27 || id===95) {
      current = undefined
      mixer = true
      if (id === 204 && insert <= 500) insertNames.set(insert, text())
      if (id === 149 && insert <= 500) insertColors.set(insert,color(value))
      if (id === 95 && insert <= 500 && value) insertIcons.set(insert,value)
      if (id === 27 && insert <= 500) insertFlags.set(insert,value)
      if (id === 236) {
        effects.begin()
        legacySlot=-1
        if (insert<=500 && payload.length>=8) insertFlags.set(insert,view.getUint32(4,true))
        if (insert<=500 && payload.length>=4) {
          const ms=view.getFloat32(0,true)
          if(ms&&Number.isFinite(ms))insertLatencies.set(insert,clamp(ms,-2000,2000))
        }
        insert++
      }
    } else if (current && !mixer) {
      const {channel} = current
      if(mode===32){
        if(id===21&&(value===0||value===4))samplePreset=channel
        if(id===213||id===210||id===234||id===21&&value!==0&&value!==4||id===201&&text())sampleBlocked=true
      }
      readFunctions(current,id,value,view,version)
      if (id === 21) current.type = value
      else if(id===210&&current.type===1&&!current.plugin&&ts404Fallback(channel,view,warnings))current.plugin='TS404'
      else if(id===15&&value===1)channel.zipped=true
      else if(id===145&&displayGroups[value]&&!/^Unsorted$/i.test(displayGroups[value]!))channel.rackGroup=displayGroups[value]
      else if (id === 0) channel.muted = !value
      else if (id === 201) current.plugin = text()
      else if(id===213&&/^Fruity Wrapper$/i.test(current.plugin)){
        const message=wrapperWarning(payload)
        if(preset)throw new Error(message)
        if(warnings.size<64)warnings.add(message)
      }
      else if(id===213&&/^Patcher$/i.test(current.plugin)&&!preset)patchers.set(channel.id,payload)
      else if (id === 213 && /^FPC$/i.test(current.plugin)) channel.drum = readFpc(payload)
      else if(id===213&&/^Fruity Granulizer$/i.test(current.plugin))channel.granular=readGranular(view,warnings)
      else if(id===213&&/^Wave Traveller$/i.test(current.plugin)){
        const data=readTraveller(payload,warnings,channel)
        if(data){channel.traveller=data.patch;current.file=data.source}
      }
      else if(id===213&&/^(?:Fruity Slicer|Slicex)$/i.test(current.plugin)) {
        const data=readSlices(current.plugin,payload)
        if(data) {
          channel.slices=data.patch
          current.file=data.file
          if(data.wave&&data.duration) {
            embeddedBytes+=data.wave.length
            if(embeddedBytes>96*1024*1024)throw new Error('Embedded instrument audio exceeds 96 MiB.')
            attachSliceAudio(channel,data.wave,data.duration)
            current.file||=safeName(channel.name||'Slices',100)+'.wav'
          }
          warnings.add('Slice playback approximates fades and stretch. Slicex uses first-deck WAV markers only. Relink any missing loops to hear them.')
        }
      }
      else if (id === 213 && /^MiniSynth$/i.test(current.plugin)) {
        channel.mini=readMini(view)
        if(channel.mini)warnings.add('MiniSynth controls are editable. Oscillators, filter movement and built-in effects are approximate.')
      }
      else if(id===213&&/^Morphine$/i.test(current.plugin)){
        const tone=readMorphine(payload,warnings)
        if(tone){
          channel.additive=tone.additive
          channel.attack=0
          channel.release=tone.release
          if(tone.noise)morphineNoise.set(channel,tone.noise)
          channel.name||=tone.name
        }
      }
      else if(id===213&&classicKind(current.plugin)){
        channel.classic=readClassic(current.plugin,payload,warnings)
      }
      else if(id===213&&percussionKind(current.plugin)) {
        channel.percussion=readPercussion(current.plugin,payload,warnings)
      }
      else if(id===213&&/^Fruity (Keyboard|Envelope) Controller$/i.test(current.plugin)){
        channel.controller=readNoteController(current.plugin,view)
        if(!channel.controller)warnings.add('Unrecognized note controller state. Its channel is kept silent.')
      }
      else if(id===213&&/^Transistor Bass$/i.test(current.plugin)){
        channel.transistor=readTransistor(payload,warnings)
      }
      else if(id===213&&/^GMS$/i.test(current.plugin)) {
        channel.gms=readGms(payload,warnings)
      }
      else if(id===213&&/^(?:Ogun|Autogun)$/i.test(current.plugin)) {
        if((compressedPatches+=8)>512)throw new Error('Too many compressed instrument patches.')
        channel.ogun=readOgun(payload,project.bpm,/^Autogun$/i.test(current.plugin))
        if(channel.ogun?.auto)warnings.add('Autogun opens with its saved spectra. Browsing uses independent Orion tones and seed numbers.')
        if(channel.ogun)warnings.add('Ogun uses Orion synthesis with the four spectral maps. Seed weighting, envelopes and filters are approximate. Internal effects and advanced modulation are omitted.')
      }
      else if(id===213&&/^FL Keys$/i.test(current.plugin)) {
        channel.piano=readKeys(payload)
        if(channel.piano)warnings.add('FL Keys uses locally installed samples when available and Orion synthesized tones otherwise.')
      }
      else if(id===213&&/^MIDI Out$/i.test(current.plugin)) {
        channel.midiOut=readMidiOut(payload)
        if(channel.midiOut)warnings.add('MIDI Out requires a device assignment in this session. External sounds are excluded from audio renders.')
      }
      else if(id===213&&/^DirectWave$/i.test(current.plugin)) {
        const result=readDirectWave(payload)
        if(result) {
          channel.directWave=result.patch
          for(const [index,body] of result.embedded) {
            embeddedBytes+=body.length
            if(embeddedBytes>96*1024*1024)throw new Error('Embedded DirectWave audio exceeds 96 MiB.')
            const audio=embeddedWave(result.patch.zones[index]!,body)
            if(audio)linkWave(channel,index,audio)
          }
          warnings.add('DirectWave program 1 uses sampled key and velocity zones. Relink external samples for playback. Envelopes and loops are approximate, and modulation and effects are omitted.')
        }
      }
      else if (id === 213 && /^FLEX$/i.test(current.plugin)) {
        channel.flex=readFlex(payload)
        if(channel.flex)warnings.add('FLEX uses an independent Orion sound, with approximate envelopes, macro assignments and effects. FL Studio uses the original preset reference and requires the matching pack.')
      }
      else if (id===213 && /^(Harmor|Harmless)$/i.test(current.plugin)) {
        const harmor=/^Harmor$/i.test(current.plugin)
        const patch=readNativeHarmonic(harmor?'Harmor':'Harmless',view,project.bpm)
        if(patch) {
          channel.additive=patch.additive
          channel.release=patch.release
          channel.attack=0
          current.shift=patch.shift
          if('resonant' in patch&&patch.resonant)warnings.add('A sine tone approximates a Harmless patch that uses filter resonance alone.')
          warnings.add(harmor
            ? 'Harmor keeps its generator state in Orion. Additive timbres, envelopes, spectral images, unison, filters, modulation and effects use approximate playback.'
            : 'Harmless keeps its generator state in Orion. Harmonic masks, envelopes, unison, filter, harmonizer, phaser and built-in effects use approximate playback.')
        }
      }
      else if (id === 213 && /^(Fruity DX10|Sytrus)$/i.test(current.plugin)) {
        const sytrus=/^Sytrus$/i.test(current.plugin)
        if(sytrus&&++compressedPatches>512)throw new Error('Too many compressed FM patches.')
        const syPatch=sytrus?readSytrus(payload,project.bpm):undefined
        const patch=sytrus?syPatch:readDx10(view)
        if(patch) {
          channel.fm=patch.fm
          if(syPatch) {
            channel.modX=syPatch.modX
            channel.modY=syPatch.modY
          }
          channel.release=patch.release
          channel.attack=0
          current.shift=patch.shift
          warnings.add(sytrus
            ? 'Sytrus uses FM Operator with harmonic banks, envelopes, keyboard, velocity and X/Y maps, LFOs, ring modulation, three filter paths and built-in effects. Waves, modulation, filters, chorus, delay and reverb can sound different.'
            : 'Fruity DX10 imported as FM Operator. Brightness, modulation and envelope shapes are approximate. Vibrato, velocity sensitivity and extended settings are omitted.')
        }
      }
      else if (id === 213 && /^3x\s*osc$/i.test(current.plugin)) {
        channel.osc3=readOsc3(view,version)
        if(channel.osc3&&payload.length===460)current.embeddedModulation=view
      }
      else if(id===213&&!preset&&/^Wasp(?: XT)?$/i.test(current.plugin)) {
        channel.osc3=waspFallback(current.plugin,warnings)
      }
      else if (id === 192 || id === 203) channel.name = text() || channel.name
      else if (id === 128) channel.color = color(value)
      else if (id === 155 && value>0 && value<=65535) channel.icon=value
      else if (id === 234) current.envelope = view
      else if (id === 135) current.root = value
      else if (id === 94 && current.type===3) (current.children ??= new Set()).add(value)
      else if (id === 144) current.layerMode = value
      else if (id===70||id===74||id===75||id===76||id===85||id===86||id===131||id===143) {
        if(id===70)channel.reverse=!!(value&2)
        if(current.type===0||current.type===4)readPre(channel,id,value)
      }
      else if (id === 132 && current.type!==5) {
        const cut = value & 0xffff, cutBy = value >>> 16
        if (cut && cut<=99) channel.sampler = {...channel.sampler,cut}
        if (cutBy && cutBy<=99) channel.sampler = {...channel.sampler,cutBy}
      }
      else if (id === 215) {
        if(view.byteLength>=12 && !view.getUint8(11))channel.ignoreMasterPitch=true
        if(current.type===0 || current.type===4)samplerSettings(current,view)
        if(view.byteLength>=116) {
          const range=view.getInt32(112,true)
          if(range>=1&&range<=48&&range!==2)channel.bendRange=range
        }
      }
      else if(id===229&&view.byteLength>=8) {
        const multiplier=clamp(view.getInt32(4,true)*channelScale(version)/12800,0,2)
        if(multiplier!==1)channel.multiplier=multiplier
      }
      else if (id === 218) {
        current.envelopeIndex = (current.envelopeIndex ?? 0)+1
        if(current.envelopeIndex<=5)(current.envelopes??=[]).push(view)
        if (current.envelopeIndex===2) current.volumeEnvelope = view
      }
      else if (id === 196) {
        // Source names are hints for manual relinking. Never resolve file paths from a project.
        const path = decoder.decode(payload.subarray(0, 8192)).split('\0', 1)[0]!
        rememberReference(channel,path)
        current.file = safeName(path.split(/[\\/]/).pop() || '', 255)
      }
      else if ((id === 22 || id === 104) && value <= 500) channel.insert = value
      else if (id===2&&version<3_000_000) channel.volume=clamp(value/128,0,1)
      else if (id===3&&version<3_000_000) channel.pan=clamp(value/64-1,-1,1)
      else if (id===220&&view.byteLength>=12&&version<4_000_000) {
        // In early files this part of the level block followed as its
        // own event. Build a fresh view so source-copy bytes stay intact.
        const levels=new DataView(new ArrayBuffer(24))
        if(current.levels)for(let i=0;i<12&&i+4<=current.levels.byteLength;i+=4)levels.setInt32(i,current.levels.getInt32(i,true),true)
        for(let i=0;i<12;i+=4)levels.setInt32(i+12,view.getInt32(i,true),true)
        if(version<3_002_002)levels.setInt32(16,Math.round(clamp(view.getInt32(4,true),0,80)*256/80),true)
        current.levels=levels
      }
      else if (id === 219 && view.byteLength >= 8) {
        current.levels = view
        const scale=channelScale(version)
        channel.pan = clamp(view.getInt32(0, true)*scale/6400 - 1, -1, 1)
        channel.volume = clamp(view.getInt32(4, true)*scale/12800, 0, 1)
      }
    }
  }
  if (!version) throw new Error('Missing FL version or FLdt block.')
  if(layout){layout.version=version;layout.insertCount=insert;layout.groups.push(...displayGroups)}
  if (mode === 0 && !hasTempo) warnings.add('Tempo missing. Using 130 BPM.')
  noteCount+=legacySteps.apply(patternFor,stepsPerBar(project),250_000-noteCount,referenced,warnings)
  const rackIds=new Map<number,string>()
  for (const [number, entry] of [...channels].sort(([a],[b]) => a-b)) {
    const {channel, type, plugin, envelope, levels} = entry
    const file=morphineNoise.get(channel)??entry.file
    layout?.audit?.generator(number,plugin,type,!!file,channel)
    if (type===5 && envelope) automation.register(number,envelope,levels,channelScale(version))
    if (type === 5 && !referenced.has(channel.id)) continue
    layout?.numbers.set(channel.id,number)
    rackIds.set(number,channel.id)
    const instrument=channel.controller || channel.osc3 || channel.drum || channel.fm || channel.additive || channel.flex || channel.directWave || channel.mini || channel.midiOut || channel.piano || channel.ogun || channel.gms || channel.transistor || channel.classic || channel.percussion
    channel.source = instrument ? plugin : file || plugin || undefined
    if (file && !instrument && !channel.sample) sampleFiles?.set(channel.id, file)
    channel.name ||= channel.directWave?.name || channel.flex?.preset || file.replace(/\.[^.]+$/, '') || plugin || (mode === 16 ? 'Keys' : 'Channel ' + (number+1))
    const hint=channel.directWave?.name??channel.source??''
    channel.voice = channel.controller?.kind??(channel.font||channel.granular||channel.traveller||channel.slices?'sample':channel.osc3 ? 'osc3' : channel.fm ? 'fm' : channel.mini?'mini':channel.additive?'additive':channel.flex?'flex':channel.midiOut?'midiout':channel.piano?'flkeys':channel.ogun?'ogun':channel.gms?'gms':channel.transistor?'transistor':channel.classic?.kind??channel.percussion?.kind??inferVoice(channel.name+' '+hint))
    if(!instrument&&morphineNoise.has(channel))channel.voice='sample'
    if(!sampleBlocked&&channel===samplePreset&&!instrument&&!plugin){
      channel.voice='sample'
      channel.attack=0
      channel.release=.006
      if(file)warnings.add('Sampler presets reference a source file. Relink the sample to play it.')
    }
    // Empty sampler and disconnected layer rows are commonly used for
    // guide notes. They must accept dragged sounds without playing a synth.
    if(mode===0&&!instrument&&!file&&!plugin&&!channel.sample&&[0,3,4,5].includes(type))channel.voice='sample'
    if(!channel.controller&&/^(?:Fruity Keyboard Controller|Fruity Envelope Controller|Fruity Dance|Fruity Voltage Controller|Control Surface)$/i.test(plugin)) {
      channel.voice='sample'
      warnings.add(plugin+' is a non-audio plugin. Its channel is kept silent.')
    }
    channelSettings(entry,project.bpm,warnings)
    project.channels.push(channel)
  }
  rackLoops.apply(patterns.values(),rackIds)
  if (preset) {
    const ch=project.channels[0]
    const sampler=ch&&ch===samplePreset&&ch.voice==='sample'&&!sampleBlocked&&channels.size===1
    if(project.channels.length!==1||!ch||!(sampler||ch.osc3||ch.drum||ch.fm||ch.additive||ch.flex||ch.directWave||
      ch.mini||ch.granular||ch.traveller||ch.slices||ch.controller||ch.transistor||ch.classic||ch.percussion||
      ch.gms||ch.ogun||ch.piano||ch.midiOut||morphineNoise.has(ch))) {
      throw new Error('Only Sampler, Audio Clip, 3x Osc, Autogun, BassDrum, BooBass, Keyboard Controller, Envelope Controller, Sakura, Toxic Biohazard, Transistor Bass, Kepler, Kepler Exo, SimSynth, Plucked!, BeepMap, Morphine, PoiZone, Sawer, Drumpad, Drumaxx, Fruit Kick, Fruity DrumSynth Live, DirectWave, DX10, FLEX, FL Keys, Fruity Granulizer, Fruity Slicer, Wave Traveller, GMS, Harmor, Harmless, MIDI Out, MiniSynth, Ogun, Slicex, Sytrus and FPC channel presets with supported settings can be imported.')
    }
  }
  if (project.channels.some(c => c.osc3)) warnings.add('Three Oscillator uses Orion oscillators and modulation. High notes, noise, envelopes and custom waveforms may differ.')
  const markers:TimeMarker[]=[]
  for (const {number,marker} of patternMarkers) {
    const pattern = patterns.get(number)
    if (pattern && marker.name) markers.push({...marker,pattern:pattern.id})
  }
  if (markers.length) project.markers = markers
  for (const [num, length] of explicitLengths) {
    const pattern = patterns.get(num)
    if (pattern && length >= 1/1024 && pattern.notes.every(n => n.start + n.length <= length + 1e-8)) pattern.length = length
  }
  if(mode===0&&!rows.size)currentRow()
  const orderedRows=[...rows]
  const activeId=selected!==undefined&&rows.has(selected)?selected:
    orderedRows.find(([,item])=>item.playlist?.byteLength)?.[0]??orderedRows[0]?.[0]
  if(activeId!==undefined&&startSignatures.has(activeId))signature(startSignatures.get(activeId)!,project.signature?.denominator??4)
  for (const [id,{playlist,row}] of rows) {
    const width = version < 20_099_001 ? 32 : flags & 8 ? 88 : flags & 2 ? 80 : 60
    const topLane = version >= 12_009_001 ? 499 : version >= 10_008_000 ? 198 : 98
    layout?.bindRow(id,row.id,width,topLane)
    if(row.markers) {
      row.markers=row.markers.filter(m=>m.name)
      if(row.markers.length+markers.length>1024) {
        row.markers.length=1024-markers.length
        warnings.add('Only the first 1,024 markers per arrangement were imported.')
      }
    }
    if(id===activeId) {
      project.arrangement={id:row.id,name:row.name,index:orderedRows.findIndex(([n])=>n===id)}
      project.clips=row.clips
      project.tracks=row.tracks
      project.mutedTracks=row.mutedTracks
      project.automation=row.automation
      if(row.markers?.length)project.markers=[...row.markers,...markers]
    } else (project.alternates??=[]).push(row)
    if(!playlist?.byteLength)continue
    if (playlist.byteLength % width) throw new Error('Incomplete FL Playlist record.')
    clipCount+=playlist.byteLength/width
    if (playlist.byteLength/width>100_000||clipCount>500_000) throw new Error('Too many Playlist clips.')
    for (let at = 0; at < playlist.byteLength; at += width) {
      const start = steps(playlist.getInt32(at, true))
      const length = steps(playlist.getInt32(at+8, true))
      const track = topLane - playlist.getInt16(at+12, true)
      if (start < 0 || length <= 0 || track < 0 || track >= 500) {
        warnings.add('Skipped clips with unsupported positions.')
        continue
      }
      const reference = playlist.getUint16(at+6, true)
      const base = playlist.getUint16(at+4, true)
      const muted = !!(playlist.getUint8(at+19) & 32)
      let pattern: Pattern | undefined
      let offset = 0
      let gain:number|undefined,fadeIn:number|undefined,fadeOut:number|undefined
      let fadeInCurve:number|undefined,fadeOutCurve:number|undefined
      if (reference >= 0x5000) {
        const id = reference - base
        pattern = patterns.get(id)
        // Some templates lay out empty pattern blocks before any notes or
        // names have been saved. Preserve their geometry and shared IDs.
        if (!pattern && id>0 && id<=1024) {
          pattern = patternFor(id)
          warnings.add('Playlist blocks without pattern data are editable empty patterns.')
        }
        offset = steps(Math.max(0, playlist.getInt32(at+24, true)))
      } else if (channels.get(reference)?.type === 5) {
        const offset = Math.max(0,playlist.getFloat32(at+24,true)*stepsPerBeat(project))
        automation.place({source:reference,start,length,offset,track,muted:muted||channels.get(reference)!.channel.muted,at},id)
        continue
      } else if (channels.get(reference)?.type === 4) {
        const channel = channels.get(reference)!.channel
        const stepsPerMs = clamp(project.bpm,10,522)/15000
        if (width>=60) {
          // The first and third fade floats are durations in milliseconds.
          const a=playlist.getFloat32(at+36,true), b=playlist.getFloat32(at+44,true)
          fadeInCurve=normalizedCurve(playlist.getFloat32(at+40,true))||undefined
          fadeOutCurve=normalizedCurve(playlist.getFloat32(at+48,true))||undefined
          const level=playlist.getFloat32(at+52,true)
          if (Number.isFinite(a) && a>0) fadeIn=Math.min(length,a*stepsPerMs)
          if (Number.isFinite(b) && b>0) fadeOut=Math.min(length,b*stepsPerMs)
          if (Number.isFinite(level) && level>=0 && level!==1) gain=level<Math.fround(minClipGain) ? 0 : Math.min(maxClipGain,level)
        }
        // Audio placements store source offsets in milliseconds. Account for
        // Orion's pitch-dependent playback rate when chasing into a sample.
        const ms = playlist.getFloat32(at+24,true)
        const sampler=channel.sampler
        const endMs=playlist.getFloat32(at+28,true)
        const ratio=ms>=0&&Number.isFinite(endMs)&&endMs>ms?length/((endMs-ms)*stepsPerMs):0
        if (sampler?.mode==='stretch' && !sampler.time && !sampler.beats) {
          if (ratio>=.125 && ratio<=8) sampler.time=Math.abs(1-ratio)<.01 ? 1 : ratio
        }
        const stretched=sampler?.mode==='stretch'
        const transposition=(sampler?.root ?? 60)-60-(stretched ? 0 : channel.tune)
        const factor=sampler?.beats&&ratio>=1/1024&&ratio<=1024?ratio:2**(transposition/12)*(sampler?.time ?? 1)
        if (Number.isFinite(ms) && ms>0) offset = ms*stepsPerMs*factor
        const extent = Math.max(1+1/240,offset+length)
        pattern = audioPatterns.get(reference)
        if (!pattern) {
          if (patterns.size + audioPatterns.size >= 1024 || ++noteCount > 250_000) throw new Error('Too many audio patterns.')
          pattern = makePattern(patterns.size + audioPatterns.size + 1)
          pattern.name = channel.name
          pattern.color = channel.color
          pattern.notes.push({id: uid(), channel: channel.id, pitch: 60, start: 0, length, velocity: 1})
          audioPatterns.set(reference, pattern)
        }
        pattern.length = Math.max(pattern.length, Math.ceil(extent))
        pattern.notes[0]!.length = Math.max(pattern.notes[0]!.length, extent)
      } else continue
      if (!pattern) {
        warnings.add('Skipped Playlist references without pattern data.')
        continue
      }
      const clipId=uid()
      row.clips.push({id:clipId,pattern:pattern.id,start,length,track,offset,muted,gain,fadeIn,fadeOut,fadeInCurve,fadeOutCurve})
      layout?.clip(clipId,id,at,width,topLane,reference<0x5000)
    }
  }
  const ordered = [...patterns].sort(([a],[b]) => a-b).map(([,p]) => p)
  if(layout)for(const [number,pattern] of patterns)layout.bindPattern(number,pattern.id)
  if (ordered.length || audioPatterns.size) project.patterns = [...ordered, ...audioPatterns.values()]
  else layout?.bindEmptyPattern(project.patterns[0]!.id)
  if (mode === 0 && !sampleFiles) warnings.add('Built-in voices substitute for samples and plugins. Relink samples to restore the source audio.')
  if (audioPatterns.size) warnings.add('Audio clips use trigger notes. Offsets, time stretching and linear fades are approximate.')
  if (project.clips.length && project.clips.every(c => c.muted)) warnings.add('All Playlist clips are muted. Use Pattern mode to audition them.')
  if (!noteCount && !preset) warnings.add('This project contains no playable notes.')
  if (!project.channels.length) project.channels.push(makeChannel('keys', 'Keys', 1))
  importLayers(channels,project,noteCount,warnings)
  mapKits(channels,project,warnings)
  for(const i of [...insertColors.keys(),...insertIcons.keys()]) {
    if(!insertNames.has(i))insertNames.set(i,i?'Insert '+i:'Master')
  }
  importMixer(project, insertNames, routes, mixerParams, insert, warnings, initialLevels,effects)
  trackLinks.resolve(project,channels,warnings)
  const hosts:import('./formatsFlAutomation').PatcherHosts=new Map()
  const rackNumbers=new Map<string,number>()
  for(const [index,{channel}] of channels)if(patchers.has(channel.id)){
    hosts.set(index,new Map())
    rackNumbers.set(channel.id,index)
  }
  for(const address of effects.patches.keys())hosts.set(0x7000+address,new Map())
  automation.vacant=effects.vacant
  automation.patchMix=new Set([...effects.patches].filter(([address,patch])=>
    patch.enabled&&!!((insertFlags.get(address>>6)??4)&4)).map(([address])=>address))
  automation.disconnected=(from,to)=>from>0&&from!==to&&from<insert-1&&to<insert-1&&
    routes.has(from)&&!routes.get(from)![to]
  const resolvePatcher=automation.deferPatcher(project,hosts)
  automation.connect(project,warnings,channels)
  automation.preparePatterns(project,warnings,channels,steps,(id,binding)=>layout?.controllers.set(id,binding))
  for(const [id,{row}] of rows)automation.apply({...project,...row},warnings,channels,id,id===activeId,layout)
  // A pitch controller replaces the event-219 wheel value. Other tuning
  // (generator offsets or stretch pitch) remains active during automation.
  const targets=new Set(orderedRows.flatMap(([,item])=>item.row.automation.map(a=>a.target)))
  for(const pattern of project.patterns)for(const lane of pattern.events??[])targets.add(lane.target)
  for(const {channel,levels,shift} of channels.values()) {
    if(!targets.has(`ch:${channel.id}:bend`))continue
    channel.bend=clamp(levels&&levels.byteLength>=12?levels.getInt32(8,true)/100:0,-48,48)
    channel.tune=shift??0
  }
  project.inserts.forEach((strip,i) => {
    const flags = insertFlags.get(i)
    if(i<insert-1&&insertColors.has(i))strip.color=insertColors.get(i)
    if(i<insert-1&&insertIcons.has(i))strip.icon=insertIcons.get(i)
    if(i<insert-1&&insertLatencies.has(i))strip.latency=insertLatencies.get(i)
    if (flags===undefined || i>=insert-1) return
    strip.muted = !(flags & 8)
    strip.solo = i>0 && !!(flags & 4096)
    if(flags&1)strip.invert=true
    if(flags&2)strip.swap=true
    if(!(flags&4))strip.bypass=true
    if(i&&version>=11_005_000) {
      if(flags&128)strip.dock='right'
      else if(!(flags&64))strip.dock='left'
    }
    if(flags&1024)strip.separator=true
  })
  const budget=patchBudget(embeddedBytes)
  if(layout)layout.generatedFrom=project.inserts.length
  for(const [id,bytes] of patchers) {
    const channel=project.channels.find(c=>c.id===id)
    if(!channel)continue
    try {
      const plan=patcherPlan(bytes,project,{name:channel.name,index:channel.insert,id,importing:true,budget})
      plan.apply(project)
      const index=rackNumbers.get(id)
      if(index!==undefined)hosts.set(index,plan.exposed)
      layout?.expandedGenerators.add(id)
      for(const w of plan.warnings)warnings.add(w)
    } catch {
      warnings.add('Unsupported Patcher instrument graphs use a substitute sound.')
    }
  }
  const mixes=new Map<number,import('./model').Automation[]>()
  for(const item of [...project.automation,...project.alternates?.flatMap(a=>a.automation)??[],...project.patterns.flatMap(p=>p.events??[])]){
    const match=/^slot:(\d+):mix$/.exec(item.target)
    if(!match)continue
    const address=(item.insert<<6)+Number(match[1])
    if(!effects.patches.has(address))continue
    const list=mixes.get(address)??[]
    list.push(item)
    mixes.set(address,list)
  }
  for(const [address,patch] of [...effects.patches].sort(([a],[b])=>a-b)) {
    const index=address>>6,slot=address&63
    const automated=mixes.has(address)
    if(!patch.enabled||(!automated&&!patch.mix)||project.inserts[index]?.bypass) {
      layout?.audit?.patch(address,'inactive')
      warnings.add('Inactive Patcher effect graphs were omitted.')
      continue
    }
    try {
      const plan=patcherPlan(patch.bytes,project,{index,slot,automated,mix:patch.mix,name:'Patcher '+index+'.'+(slot+1),importing:true,budget})
      plan.apply(project)
      hosts.set(0x7000+address,plan.exposed)
      layout?.expandedInputs.add(index)
      layout?.audit?.patch(address,'expanded')
      for(const w of plan.warnings)warnings.add(w)
    } catch {
      if(automated){
        const pending=new Set(mixes.get(address))
        project.automation=project.automation.filter(a=>!pending.has(a))
        for(const row of project.alternates??[])row.automation=row.automation.filter(a=>!pending.has(a))
        for(const p of project.patterns)if(p.events)p.events=p.events.filter(a=>!pending.has(a))
      }
      warnings.add('Unsupported Patcher mixer graphs were omitted.')
      layout?.audit?.patch(address,'skipped')
    }
  }
  const deferred=resolvePatcher?.(warnings)
  if(deferred){
    deferred.connect(project,warnings,channels)
    for(const [id,{row}] of rows){
      const playlist=id===activeId?project:project.alternates?.find(r=>r.id===row.id)
      if(playlist)deferred.apply({...project,...playlist},warnings,channels,id,id===activeId,layout)
    }
  }
  return finishImport(project, filename, warnings)
}
