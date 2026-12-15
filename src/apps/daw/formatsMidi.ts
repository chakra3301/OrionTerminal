import { sendAudibility, channelGates, triggerEnabled } from './mixerPlayback'
import { routingPlan } from './audioRouting'
import { performanceProject } from './patternEvents'
import { compileScore, visitWindow, type TimeRange } from './audioPlan'
import { layerOutput } from './routingLayers'
import { layerSolo } from './routingLayers'
import { clamp, emptyProject, makeChannel, makePattern, uid, type Channel, type Mode, type Note, type Project, type Voice } from './model'
import { finishImport, percussionVoice, Reader, safeName } from './formatsBinary'
import { MidiTrackBends, pitchEvents, tempoEvents, ticks } from './formatsMidiControls'
import { patchWords } from './midiOutQueue'
import { meterMap } from './editorsMeter'
import { MidiMarkers, midiKeyData, midiSignatureData } from './formatsMarkers'

import { isPercussion } from './percussion'
import { drumPad } from './drumKit'
const drumKeys: Partial<Record<Voice, number>> = {drumpad:36, bassdrum:36, fruitkick:36, kick: 36, snare: 38, clap: 39, hat: 42, openhat: 46, tom: 47}
const programs: Partial<Record<Voice, number>> = {transistor:38,keplerexo:89,simsynth:81,beepmap:99,plucked:25,boobass:33,toxic:81,sakura:24,kepler:89,sawer:81,poizone:81,osc3: 82, mini: 81, flkeys: 0, ogun: 98, gms: 81, fm: 5, additive: 88, keys: 0, bass: 38, pluck: 24, saw: 81, sine: 80, pad: 89}

function midiVoice(program: number): Voice {
  if (program === 82) return 'osc3'
  if (program === 80) return 'sine'
  if (program >= 32 && program <= 39) return 'bass'
  if ((program >= 40 && program <= 55) || (program >= 88 && program <= 103)) return 'pad'
  if ((program >= 8 && program <= 15) || (program >= 24 && program <= 31) || program >= 104) return 'pluck'
  if (program >= 56 && program <= 87) return 'saw'
  return 'keys'
}

interface Pending { notes: Note[]; next: number }

export function importMidi(bytes: Uint8Array, filename: string, colorNotes=false) {
  const file = new Reader(bytes)
  file.tag()
  const header = new Reader(file.take(file.dword()))
  const format = header.word(), tracks = header.word(), ppq = header.word()
  if (format > 1 || !tracks || (format === 0 && tracks !== 1)) throw new Error('Use a type 0 or 1 MIDI file.')
  if (tracks > 1024) throw new Error('Too many MIDI tracks.')
  if (!ppq || ppq & 0x8000) throw new Error('Use MIDI with ticks per quarter note timing.')
  const step = (tick: number) => tick * 4 / ppq
  const project = emptyProject()
  project.patterns = []
  project.bpm = 120
  const warnings = new Set<string>()
  const tempos=new Map<number,number>()
  const markers=new MidiMarkers(project,warnings)
  let eventCount=0,noteCount=0,pitchBudget=950_000
  const decoder = new TextDecoder()
  for (let index = 0; index < tracks; index++) {
    if (file.tag() !== 'MTrk') throw new Error('Missing MIDI track.')
    const track = new Reader(file.take(file.dword()))
    const pattern = makePattern(project.patterns.length + 1)
    const pending = new Map<number, Pending>()
    const sustain = new Set<number>()
    const held = new Map<number, Note[]>()
    const rack = new Map<string, Channel>()
    const bends=new MidiTrackBends()
    const program = new Uint8Array(16)
    const bank = new Uint16Array(16)
    bank[9] = 128 // SoundFont percussion bank convention
    const pans = new Float64Array(16)
    let tick = 0, status = 0, name = ''
    const finish = (note: Note) => {
      note.length = Math.max(step(1), step(tick) - note.start)
    }
    const releasePedal = (ch: number) => {
      sustain.delete(ch)
      held.get(ch)?.forEach(finish)
      held.delete(ch)
    }
    while (track.remaining) {
      if (++eventCount > 1_000_000) throw new Error('Too many MIDI events.')
      tick += track.variable()
      if (step(tick) > 1_000_000) throw new Error('The MIDI sequence exceeds one million steps.')
      const b = track.byte()
      if (b === 0xff) {
        status = 0
        const kind = track.byte()
        const data = track.take(track.variable())
        if (kind === 0x2f) break
        if (kind === 3) name = safeName(decoder.decode(data.subarray(0, 400)))
        if (kind === 6 && data.length) markers.label(step(tick),decoder.decode(data.subarray(0,420)))
        if (kind === 0x58) markers.signature(step(tick),data)
        if (kind === 0x59) markers.key(step(tick),data)
        if (kind === 0x51) {
          if (data.length !== 3) throw new Error('Malformed MIDI tempo event.')
          const us = data[0]! * 65536 + data[1]! * 256 + data[2]!
          if (!us) throw new Error('Invalid MIDI tempo.')
          const bpm = Math.round(60_000_000_000 / us) / 1000
          if(bpm<10||bpm>522)warnings.add('Tempo limited to 10–522 BPM.')
          tempos.set(tick,clamp(bpm,10,522))
          if(tempos.size>50_000)throw new Error('Too many MIDI tempo changes.')
        }
        continue
      }
      if (b === 0xf0 || b === 0xf7) {
        status = 0
        track.take(track.variable())
        warnings.add('System exclusive messages omitted.')
        continue
      }
      if (b >= 128) status = b
      if (!status || status >= 0xf0) throw new Error('Invalid MIDI channel status.')
      const type = status >> 4
      const ch = status & 15
      const a = b >= 128 ? track.byte() : b
      const val = type === 12 || type === 13 ? 0 : track.byte()
      if (a >= 128 || val >= 128) throw new Error('Malformed MIDI data byte.')
      if (type === 12) {
        program[ch] = a
      } else if (type === 11 && a===0) {
        bank[ch] = (val<<7) | (bank[ch]! & 127)
      } else if (type === 11 && a===32) {
        bank[ch] = (bank[ch]! & 0x3f80) | val
      } else if (type === 11 && a === 64) {
        if (val >= 64) sustain.add(ch)
        else releasePedal(ch)
      } else if (type === 11 && a === 10) {
        pans[ch] = (val-64) / (val >= 64 ? 63 : 64)
      } else if (type === 9 && val > 0) {
        if (++noteCount > 250_000) throw new Error('Too many MIDI notes.')
        const key = 128 * ch + a
        const slot = [ch,bank[ch],program[ch],ch===9 ? a : 0].join('/')
        let channel = rack.get(slot)
        if (!channel) {
          if (project.channels.length >= 512) throw new Error('Too many MIDI channels.')
          const voice = ch===9 ? percussionVoice(a) : midiVoice(program[ch]!)
          const label = ch === 9 ? voice + ' ' + a : name || 'Channel ' + (ch+1)
          channel = makeChannel(voice, label, Math.min(500, project.channels.length+1))
          channel.midiProgram = program[ch]!
          channel.midiBank = bank[ch]!
          if (ch===9) channel.sampler = {root:a}
          rack.set(slot, channel)
          bends.attach(ch,channel)
          project.channels.push(channel)
        }
        const note: Note = {id: uid(), channel: channel.id, pitch: a, start: step(tick), length: 1,
          velocity: val / 127, pan: pans[ch]!}
        if(colorNotes)note.color=ch
        pattern.notes.push(note)
        const queue = pending.get(key) ?? {notes: [], next: 0}
        queue.notes.push(note)
        pending.set(key, queue)
      } else if (type === 8 || type === 9) {
        const key = 128 * ch + a
        const queue = pending.get(key)
        if (!queue) continue
        const note = queue.notes[queue.next++]!
        if (queue.next >= queue.notes.length) pending.delete(key)
        if (sustain.has(ch)) {
          const list = held.get(ch) ?? []
          list.push(note)
          held.set(ch, list)
        } else finish(note)
      } else if(!bends.read(ch,type,a,val,step(tick)))warnings.add('Aftertouch and unsupported MIDI controllers omitted.')
    }
    if (!pattern.notes.length) continue
    pitchBudget=bends.apply(project,pitchBudget)
    if (pending.size) warnings.add('Unclosed notes end at the track boundary.')
    for (const queue of pending.values()) queue.notes.slice(queue.next).forEach(finish)
    for (const list of held.values()) list.forEach(finish)
    const end = pattern.notes.reduce((last, n) => Math.max(last, n.start+n.length), step(tick))
    pattern.length = Math.max(1, Math.ceil(end - 1e-8))
    pattern.name = name || pattern.name
    pattern.color = rack.values().next().value!.color
    const lane = project.patterns.length
    if (lane >= 500) throw new Error('Too many populated MIDI tracks.')
    project.patterns.push(pattern)
    project.clips.push({id: uid(), pattern: pattern.id, start: 0, length: pattern.length, track: lane})
  }
  if (!noteCount) throw new Error('No notes were found in the MIDI file.')
  project.bpm=tempos.get(0)??120
  tempos.set(0,project.bpm)
  if(tempos.size>50_000)throw new Error('Too many MIDI tempo changes.')
  if(tempos.size>1){
    const ordered=[...tempos].sort(([a],[b])=>a-b)
    const changes=ordered.filter(([,v],i)=>!i||ordered[i-1]![1]!==v)
    if(changes.length>1)project.automation.unshift({
      id:uid(),insert:0,target:'tempo',
      points:changes.map(([tick,bpm])=>({step:step(tick),value:(bpm-10)/512,shape:'hold'})),
    })
  }
  warnings.add('MIDI programs use built-in voices. Import a matching SoundFont to assign bank and program sounds.')
  return finishImport(project, filename, warnings)
}

function vlq(value: number) {
  if (!Number.isSafeInteger(value) || value < 0 || value > 0x0fffffff) throw new Error('MIDI event time out of range.')
  const result = [value & 127]
  while ((value >>>= 7)) result.unshift(128 | (value & 127))
  return result
}

type Event = {tick: number; status: number; pitch: number; velocity: number; pan: number; output?:number}

// One conductor track and one track per audible rack channel. Using the same
// score iterator as playback preserves swing, sliced clips, phase and repeats.
export function exportMidi(project: Project, mode: Mode, patternId: string, selection?: TimeRange): Uint8Array {
  project=performanceProject(project,mode,patternId)
  const score = compileScore(project, mode, patternId, selection)
  if (selection && !score.range) throw new Error('Select a non-empty range for MIDI export.')
  const {start:from,end:until} = score.span
  const tracks = new Map<string, Event[]>()
  const ppq = 960
  const limit = Math.max(1,ticks(until-from))
  const solo = layerSolo(project)
  const { inputs, edges, audible, blocked } = routingPlan(project.inserts, project.channels.map(c => c.insert))
  const gates=channelGates(project,mode)
  const heard=sendAudibility(project,mode,score.span,blocked)
  const routed = new Map<number,boolean>()
  function connected(index:number):boolean {
    if (routed.has(index)) return routed.get(index)!
    const active = audible.has(index) && !project.inserts[index]?.muted &&
      (index===0 || edges[index]!.some(edge => heard(index,edge) && connected(edge.insert)))
    routed.set(index,active)
    return active
  }
  let count = 0
  visitWindow(score, from, until, true, (channel, note, start, _elapsed, duration) => {
    note=layerOutput(note)
    if(note.velocity<=0)return
    if (++count > 250_000) throw new Error('MIDI export exceeds 250,000 notes.')
    if (!triggerEnabled(gates,channel,_elapsed?score.clock.step(score.clock.time(start)-_elapsed):start) || (solo.size && !solo.has(channel.id)) || !channel.midiOut&&(!inputs.has(channel.insert) || !connected(channel.insert))) return
    const events = tracks.get(channel.id) ?? []
    const tick = clamp(ticks(start-from),0,limit-1)
    const end = clamp(ticks(score.clock.step(score.clock.time(start)+duration)-from),tick+1,limit)
    const pad=channel.drum&&drumPad(channel.drum,note.pitch)
    if(channel.drum&&(!pad||pad.muted||!pad.layers.length||(!pad.solo&&channel.drum.pads.some(p=>p.solo))))return
    const external=channel.midiOut
    const output=external?.colorChannels&&note.color!==undefined?note.color&15:external?.channel
    const pitch = external?clamp(note.pitch+Math.round(channel.tune),0,127):
      pad?.pitch ?? (note.pitch===60 && channel.midiProgram===undefined ? drumKeys[channel.voice] ?? 60 : note.pitch)
    const pan = clamp(Math.round(64 + 64 * ((note.pan ?? 0) + channel.pan)), 0, 127)
    const velocity = clamp(Math.round(note.velocity * 127), 1, 127)
    events.push({tick, status: 0x90, pitch, velocity, pan,output}, {tick: end, status: 0x80, pitch, velocity: 0, pan,output})
    tracks.set(channel.id, events)
  })
  if (!tracks.size) throw new Error('No unmuted notes to export.')
  const out: number[] = [77,84,104,100, 0,0,0,6, 0,1, (tracks.size+1) >> 8, (tracks.size+1) & 255, ppq >> 8, ppq & 255]
  const encoder = new TextEncoder()
  const appendTrack = (name: string, data: number[], end: number) => {
    const label = encoder.encode(safeName(name))
    const prefix = [0,255,3, ...vlq(label.length), ...label]
    const tail = [...vlq(Math.max(0, limit-end)), 255,47,0]
    const length = prefix.length + data.length + tail.length
    out.push(77,84,114,107, length >>> 24, (length >>> 16) & 255, (length >>> 8) & 255, length & 255, ...prefix)
    for (const b of data) out.push(b)
    out.push(...tail)
  }
  const meta=tempoEvents(project,mode,score.span,score.clock)
  const timeline=meterMap(project,mode==='song'?undefined:patternId)
  const key=timeline.keyAt(from)
  meta.push({tick:0,data:midiSignatureData(timeline.at(from).signature)})
  if(key)meta.push({tick:0,data:midiKeyData(key)})
  const conductor:number[]=[]
  let markerTick=0
  const markers=project.markers?.filter(m=>m.pattern===(mode==='song' ? undefined : patternId) &&
    m.step>=from && m.step<until).sort((a,b)=>a.step-b.step)
  for (const marker of markers ?? []) {
    const tick=ticks(marker.step-from)
    if(marker.step>from&&marker.signature)meta.push({tick,data:midiSignatureData(marker.signature)})
    if(marker.step>from&&marker.key)meta.push({tick,data:midiKeyData(marker.key)})
    const name=encoder.encode((marker.songLoop?'[Loop] ':'')+safeName(marker.name))
    meta.push({tick,data:[255,6,...vlq(name.length),...name]})
  }
  for(const {tick,data} of meta.sort((a,b)=>a.tick-b.tick)){
    conductor.push(...vlq(tick-markerTick),...data)
    markerTick=tick
  }
  appendTrack(project.name, conductor,markerTick)
  let melodic = 0
  const wheel=pitchEvents(project,mode,score.span)
  for (const channel of project.channels) {
    const events = tracks.get(channel.id)
    if (!events||channel.controller) continue
    if(channel.midiOut) {
      const data=[0,255,33,1,channel.midiOut.port]
      const outputs=new Set(events.map(e=>e.output!))
      for(const ch of outputs)for(const word of patchWords(channel,ch,project.masterPitch))data.push(0,...word)
      events.sort((a,b)=>a.tick-b.tick||a.status-b.status)
      let tick=0
      for(const e of events){
        data.push(...vlq(e.tick-tick),e.status|e.output!,e.pitch,e.velocity)
        tick=e.tick
      }
      appendTrack(channel.name,data,tick)
      continue
    }
    const drum = isPercussion(channel.voice)||!!channel.drum || drumKeys[channel.voice] !== undefined || channel.midiBank===128
    const slot = melodic % 15
    const ch = drum ? 9 : slot >= 9 ? slot+1 : slot
    const data: number[] = [0,255,33,1, drum ? 0 : Math.floor(melodic/15)]
    if (channel.midiBank!==undefined) {
      data.push(0,176+ch,0,channel.midiBank>>7, 0,176+ch,32,channel.midiBank&127)
    }
    const piano=channel.piano?(/rhodes|epiano/i.test(channel.piano.name)?4:/organ/i.test(channel.piano.name)?16:0):undefined
    if (!drum || channel.midiProgram!==undefined) data.push(0,192+ch,channel.midiProgram ?? piano ?? programs[channel.voice] ?? 0)
    const bend=!drum&&wheel(channel)
    if(bend){
      // Set pitch bend sensitivity, then deselect the RPN.
      for(const [key,value] of [[101,0],[100,0],[6,bend.range],[38,0],[101,127],[100,127]] as const)
        data.push(0,176+ch,key,value)
      for(const point of bend.events)events.push(point)
    }
    // At coincident times stop old notes, set the wheel, then attack.
    const order=(event:Event)=>event.status===0x80?0:event.status===0xe0?1:2
    events.sort((a,b)=>a.tick-b.tick||order(a)-order(b))
    if (!drum) melodic++
    let tick = 0, pan = 64
    for (const event of events) {
      if (!drum && event.status === 0x90 && event.pan !== pan) {
        data.push(...vlq(event.tick-tick), 176 + ch, 10, event.pan)
        tick = event.tick
        pan = event.pan
      }
      data.push(...vlq(event.tick-tick), event.status + ch, event.pitch, event.velocity)
      tick = event.tick
    }
    appendTrack(channel.name, data, tick)
  }
  return Uint8Array.from(out)
}
