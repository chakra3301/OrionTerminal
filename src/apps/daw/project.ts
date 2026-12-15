import { copyClipLfo, lfoPoints } from './automationLfo'
import { cloneClassic, classicNames } from './classicSynth'
import { clonePercussion, percussionNames } from './percussion'
import { cloneNoteController } from './noteController'
import { cloneGranular } from './granular'
import { cloneTraveller } from './traveller'
import { cloneTransistor } from './transistor'
import { cloneGms } from './gms'
import { cloneOgun } from './ogun'
import { cloneMidiOut } from './midiOutSettings'
import { cloneSlices } from './formatsSlices'
import { syncTrackLinks } from './editorsLinks'
import { decodeTarget, updateTargets } from './automation'
import { cloneLayers, removeLayerChannel } from './routingLayers'
import { cloneFm } from './fm'
import { cloneAdditive } from './additive'
import { cloneNative } from './unitNative'
import { cloneDirectWave } from './formatsDirectWave'
import { cloneOsc3 } from './synth'
import { cloneDrumKit } from './drumKit'
import { cloneSampler } from './samplerSettings'
import { cloneEffect } from './fx'
import { continueEffect } from './wrapperInstance'
import { clamp, emptyProject, makeChannel, makeInsert, makePattern, palette, uid, type Arrangement, type Channel, type Pattern, type Project, type Voice } from './model'

export const kits: [Voice,string][] = [
  ['kick','Kick'],['clap','Clap'],['hat','Hat'],['snare','Snare'],['openhat','Open hat'],['tom','Tom'],
  ...Object.entries(percussionNames) as [Voice,string][],
]
export const synths: [Voice,string][] = [
  ['bass','Sub bass'],['keys','Electric piano'],['pluck','Pluck'],['pad','Atmosphere'],['saw','Saw lead'],['sine','Sine'],['osc3','Three Oscillator'],['fm','FM Operator'],
  ['additive','Harmonic'],['mini','MiniSynth'],['flkeys','FL Keys'],['ogun','Ogun'],['gms','GMS'],['transistor','Transistor Bass'],
  ...Object.entries(classicNames) as [Voice,string][],
  ['flex','FLEX · Orion tones'],['midiout','MIDI Out'],['keyctrl','Keyboard Controller'],['envctrl','Envelope Controller'],
]
export { effects } from './effectNames'
export { activeArrangement, arrangements, createArrangement, removeArrangement, renameArrangement, switchArrangement } from './arrangements'

export function addChannel(p: Project, voice: Voice, name: string) {
  const used = new Set(p.channels.map(c => c.insert))
  for(const ch of p.channels)for(const output of ch.native?.outputs??[])used.add(output.insert)
  for(const [i,track] of p.inserts.entries()){
    if(track.noOutput||track.effects.some(Boolean))used.add(i)
    for(const fx of track.effects)for(const output of fx?.native?.outputs??[])used.add(output.insert)
  }
  for(const row of [p,...p.alternates??[]])for(const t of Object.values(row.tracks??{}))if(t.insert)used.add(t.insert)
  let i = 1
  while (used.has(i) && i < 500) i++
  if(used.has(i))i=0
  while (!p.inserts[i]) p.inserts.push(makeInsert(p.inserts.length))
  const c = makeChannel(voice, name, i)
  if (voice === 'pad') Object.assign(c, { attack: .12, release: .7 })
  if (voice === 'bass') Object.assign(c, { cutoff: 820, release: .065 })
  p.channels.push(c)
  return c
}

// Replace the instrument while retaining the rack row. Reusing only the
// row settings keeps old sample data and plugin state out of the new voice.
export function replaceInstrument(p:Project,id:string,next:Channel) {
  const index=p.channels.findIndex(c=>c.id===id)
  const row=p.channels[index]
  if(!row)return
  const {color,icon,rackGroup,zipped,insert,volume,pan,muted,solo,tune,bend,bendRange,
    multiplier,ignoreMasterPitch,misc,keys,midiBank,midiProgram}=row
  p.channels[index]=Object.assign(next,{id,color,icon,rackGroup,zipped,insert,volume,pan,muted,
    solo,tune,bend,bendRange,multiplier,ignoreMasterPitch,misc,keys,midiBank,midiProgram})
  return next
}

export function newProject(): Project {
  const p = emptyProject()
  for (const [voice,name] of kits.slice(0,4)) addChannel(p, voice, name)
  return p
}

export function stepNote(channel: string, start: number, pitch=60, length=1, velocity=.82) {
  return {id: uid(), channel, start, length, velocity, pitch}
}

export function demoProject(): Project {
  const p = newProject()
  p.triggerPatterns=true
  p.chaseNotes=false
  p.name = 'Afterglow'
  p.bpm = 118
  p.swing = .11
  for (const [voice, name] of synths.slice(0,4)) addChannel(p, voice, name)
  const names = ['Kick','Clap','Closed hat','Snare','Sub bass','EP keys','Glass pluck','Soft pad']
  const volumes = [.91,.65,.60,.52,.86,.65,.62,.48]
  p.channels.forEach((c,i) => {
    c.name = names[i]!
    c.volume = volumes[i]!
    p.inserts[c.insert]!.name = c.name
  })
  p.channels[2]!.pan = .11
  p.channels[5]!.pan = -.13
  p.channels[6]!.pan = .16
  p.inserts[7]!.effects[0] = {type:'delay', amount:.34, mix:.28, enabled:true}
  p.inserts[6]!.effects[0] = {type:'reverb', amount:.35, mix:.2, enabled:true}
  p.inserts[8]!.effects[0] = {type:'chorus', amount:.38, mix:.32, enabled:true}
  const groove = p.patterns[0]!
  groove.name = 'Main drums'
  groove.color = '#c38f86'
  function write(to: Pattern, index: number, start: number, pitch=60, length=1, velocity=.82) {
    to.notes.push(stepNote(p.channels[index]!.id, start, pitch, length, velocity))
  }
  function pattern(name:string, color:string, length=64) {
    const a = makePattern(p.patterns.length+1,length)
    a.name = name
    a.color = color
    p.patterns.push(a)
    return a
  }
  for (const beat of [0,4,8,10,12]) write(groove,0,beat,60,1,beat===10?.53:.9)
  for (const beat of [4,12]) write(groove,1,beat)
  for (const beat of [0,2,5,6,8,10,13,14,15]) write(groove,2,beat,60,1,beat%4===2?.84:.42)
  for (const beat of [7,12,15]) write(groove,3,beat,60,1,beat===12?.76:.38)
  const bass = pattern('Offbeat bass','#bc9bca')
  const keys = pattern('Electric keys','#8ab8cf')
  const pluck = pattern('Glass melody','#d6b26e')
  const pad = pattern('Air','#7eb2ad')
  const fill = pattern('Fill','#bd839d',16)
  p.tracks=Object.fromEntries([groove,bass,keys,pluck,pad].map((pat,i)=>[i,{name:pat.name,color:pat.color}]))
  const changes = [[38,53,57,60,64],[34,53,57,60,62],[41,53,57,60,67],[36,52,55,60,62]]
  const melody = [[76,81,79,77,72,74],[77,81,84,81,77,74],[76,79,81,84,81,79],[76,72,74,79,76,72]]
  changes.forEach(([root,...chord],i) => {
    const bar = i * 16
    for (const at of [0,3,6,10,14]) write(bass,4,bar+at,root!+(at===10?12:0),at===0?2.5:1.6,at===0?.86:.73)
    for (const pitch of chord) {
      for (const at of [2,6,11]) write(keys,5,bar+at,pitch,at===11?3.75:2.5,at===2?.71:.55)
      write(pad,7,bar,pitch+12,15.8,.48)
    }
    ;[0,3,6,9,10,14].forEach((at,k) => write(pluck,6,bar+at,melody[i]![k],k===0?2.5:1.3,.8-k*.047))
  })
  for (const beat of [0,4,8]) write(fill,0,beat)
  for (const beat of [4,7,10,11,12,13,14,15]) write(fill,3,beat,60,1,beat<10?.65:.35+.09*(beat-10))
  for (const beat of [2,6,10,14]) write(fill,2,beat)
  const place = (a:Pattern,track:number,bar:number) => p.clips.push({id:uid(), pattern:a.id, start:bar*16, length:a.length, track})
  for (let bar = 0; bar < 16; bar++) {
    if (bar !== 8 && bar !== 9) place(bar%4===3?fill:groove,0,bar)
    if (bar%4) continue
    if (bar !== 8) place(bass,1,bar)
    place(keys,2,bar)
    if (bar !== 0) place(pluck,3,bar)
    if (bar !== 4) place(pad,4,bar)
  }
  return p
}

export function removeChannel(p:Project, id:string) {
  if (p.channels.length === 1) return
  removeLayerChannel(p,id)
  p.channels = p.channels.filter(c=>c.id!==id)
  for (const pat of p.patterns) {
    pat.notes = pat.notes.filter(n=>n.channel!==id)
    if(pat.rackLoop)delete pat.rackLoop.points[id]
  }
}
export function removePattern(p:Project, id:string) {
  if (p.patterns.length === 1) return
  p.patterns = p.patterns.filter(a=>a.id!==id)
  for(const row of [p,...p.alternates??[]])row.clips=row.clips.filter(c=>c.pattern!==id)
  if(p.markers)p.markers=p.markers.filter(m=>m.pattern!==id)
}

export function resizePattern(p:Project, id:string, steps:number) {
  const pat = p.patterns.find(a=>a.id===id)!
  const previous = pat.length
  pat.length = clamp(steps,1/1024,1_000_000)
  if(pat.events&&pat.length<previous){
    for(const lane of pat.events)lane.points=lane.points.filter(n=>n.step<=pat.length)
    pat.events=pat.events.filter(lane=>lane.points.length)
    if(!pat.events.length)delete pat.events
  }
  for(const row of [p,...p.alternates??[]])for (const clip of row.clips) {
    if (clip.pattern===id && !clip.offset && clip.length===previous) clip.length=pat.length
  }
}

export function copyPattern(p:Project, a:Pattern, channel?:Channel, id=uid()) {
  const clone = {...a, id, color:palette[p.patterns.length%palette.length]!, name:channel?.name.slice(0,160) ?? a.name.slice(0,157)+' #2',
    notes: a.notes.filter(n=>!channel||n.channel===channel.id).map(n=>({...n,id:uid()}))}
  if(a.rackLoop)clone.rackLoop={...a.rackLoop,points:{...a.rackLoop.points}}
  if(a.events) {
    clone.events=a.events.filter(lane=>{
      const t=decodeTarget(lane.target)
      return !channel||t?.kind==='channel'&&t.id===channel.id
    }).map(lane=>({...lane,id:uid(),points:lane.points.map(point=>({...point}))}))
    if(!clone.events.length)delete clone.events
  }
  if(p.markers){
    const source=p.markers.filter(m=>m.pattern===a.id)
    const shared=p.markers.filter(m=>m.pattern!==undefined).length
    if(source.length&&p.markers.length+source.length<=1024&&
      (p.alternates??[]).every(row=>(row.markers?.length??0)+shared+source.length<=1024)){
      p.markers.push(...source.map(m=>({...m,id:uid(),pattern:id,key:m.key&&{...m.key},signature:m.signature&&{...m.signature}})))
    }
  }
  p.patterns.push(clone)
  return clone
}

export function canSplit(p:Project,a:Pattern) {
  const extra=new Set(a.notes.map(n=>n.channel)).size-1
  if(extra<1||p.patterns.length+extra>1024)return false
  return [p,...p.alternates??[]].every(row=>{
    const count=row.clips.reduce((n,c)=>n+Number(c.pattern===a.id),0)
    if(!count)return true
    const automated=row.automation.flatMap(a=>a.clips??[])
    const occupied=new Set([...row.clips.map(c=>c.track),...automated.map(c=>c.track),...row.mutedTracks])
    return row.clips.length+automated.length+count*extra<=100000&&occupied.size+extra<=500
  })
}

export function splitChannels(p:Project, id:string) {
  const pat = p.patterns.find(a=>a.id===id)
  if (!pat || !canSplit(p,pat)) return
  const used = new Set(pat.notes.map(n=>n.channel))
  const channels = p.channels.filter(c=>used.has(c.id))
  const copies=channels.slice(1).map(c=>copyPattern(p,pat,c))
  for(const row of [p,...p.alternates??[]]) {
    const originals=row.clips.filter(c=>c.pattern===id)
    if(!originals.length)continue
    const taken=new Set([...row.clips.map(c=>c.track),...row.mutedTracks])
    for(const lane of row.automation)for(const clip of lane.clips??[])taken.add(clip.track)
    let next=row.clips.reduce((max,c)=>Math.max(c.track+1,max),0)%500
    for(const copy of copies) {
      while(taken.has(next))next=(next+1)%500
      taken.add(next)
      for(const clip of originals)row.clips.push({...clip,id:uid(),pattern:copy.id,track:next,
        muted:clip.muted||row.mutedTracks.includes(clip.track)})
    }
  }
  pat.notes = pat.notes.filter(n=>n.channel===channels[0]!.id)
  pat.name = channels[0]!.name
  if(pat.events)pat.events=pat.events.filter(lane=>{
    const t=decodeTarget(lane.target)
    return t?.kind!=='channel'||!used.has(t.id)||t.id===channels[0]!.id
  })
}

// A mixer drag must not copy a quarter of a million piano roll notes.
// Copy each collection on the first read by a mutable edit. For arrays of
// notes or automation points, wait until that particular row is accessed.
// Before publishing, restore untouched values as ordinary data properties
// so saved projects, React and IndexedDB never see accessors or proxies.
function draft(p:Project, mutate?: (d:Project)=>void) {
  const d={...p}
  const finish:(()=>void)[]=[]
  function field<T extends object,K extends keyof T>(owner:T,key:K,copy:(source:T[K])=>T[K]) {
    const original=owner[key]
    if (!mutate) {owner[key]=copy(original);return}
    const set=(value:T[K])=>{
      Object.defineProperty(owner,key,{value,writable:true,enumerable:true,configurable:true})
      return value
    }
    const get=()=>set(copy(original))
    Object.defineProperty(owner,key,{get,set,enumerable:true,configurable:true})
    finish.push(()=>{if(Object.getOwnPropertyDescriptor(owner,key)?.get===get)set(original)})
  }
  field(d,'channels',channels=>channels.map(c=>{
    const row={...c,
    piano:c.piano&&{...c.piano,values:c.piano.values.slice()},
    midiOut:c.midiOut&&cloneMidiOut(c.midiOut),keys:c.keys&&{...c.keys},sampler:cloneSampler(c.sampler),misc:c.misc&&{...c.misc},osc3:c.osc3&&cloneOsc3(c.osc3),modulation:c.modulation?.slice(),
    mini:c.mini?.slice(),fm:c.fm&&cloneFm(c.fm),drum:c.drum&&cloneDrumKit(c.drum),additive:c.additive&&cloneAdditive(c.additive),
    native:c.native&&cloneNative(c.native),flex:c.flex&&{...c.flex,values:c.flex.values.slice()},
    slices:c.slices&&cloneSlices(c.slices),directWave:c.directWave&&cloneDirectWave(c.directWave)}
    if(c.classic)field(row,'classic',patch=>patch&&cloneClassic(patch))
    if(c.percussion)field(row,'percussion',patch=>patch&&clonePercussion(patch))
    if(c.controller)field(row,'controller',v=>v&&cloneNoteController(v))
    if(c.granular)field(row,'granular',v=>v&&cloneGranular(v))
    if(c.traveller)field(row,'traveller',v=>v&&cloneTraveller(v))
    if(c.transistor)field(row,'transistor',patch=>patch&&cloneTransistor(patch))
    if(c.gms)field(row,'gms',patch=>patch&&cloneGms(patch))
    if(c.ogun)field(row,'ogun',patch=>patch&&cloneOgun(patch))
    return row
  }))
  field(d,'patterns',rows=>rows.map(pattern=>{
    const row={...pattern}
    field(row,'notes',notes=>notes.map(n=>({...n})))
    if(pattern.rackLoop)row.rackLoop={...pattern.rackLoop,points:{...pattern.rackLoop.points}}
    if(pattern.events)field(row,'events',lanes=>lanes?.map(event=>{
      const lane={...event}
      field(lane,'points',points=>points.map(point=>({...point})))
      return lane
    }))
    return row
  }))
  function timeline(row:Pick<Arrangement,'automation'|'clips'|'markers'|'mutedTracks'|'tracks'>) {
    field(row,'automation',rows=>rows.map(a=>{
      const lane={...a}
      field(lane,'points',points=>points.map(point=>({...point})))
      if(a.lfo)field(lane,'lfo',copyClipLfo)
      if(a.clips)field(lane,'clips',clips=>clips?.map(clip=>{
        const placement={...clip}
        if(clip.lfo)field(placement,'lfo',copyClipLfo)
        if(clip.points)field(placement,'points',points=>points?.map(point=>({...point})))
        return placement
      }))
      return lane
    }))
    field(row,'clips',rows=>rows.map(c=>({...c})))
    field(row,'markers',rows=>rows?.map(m=>({...m,key:m.key&&{...m.key},signature:m.signature&&{...m.signature}})))
    field(row,'mutedTracks',rows=>[...rows])
    field(row,'tracks',rows=>rows&&Object.fromEntries(Object.entries(rows).map(([n,t])=>[n,{...t}])))
  }
  timeline(d)
  field(d,'arrangement',a=>a&&{...a})
  field(d,'alternates',rows=>rows?.map(a=>{
    const row={...a}
    timeline(row)
    return row
  }))
  field(d,'controllers',rows=>rows?.map(link=>({...link})))
  field(d,'links',rows=>rows?.map(link=>({...link})))
  field(d,'layers',cloneLayers)
  field(d,'signature',meter=>meter&&{...meter})
  field(d,'inserts',rows=>rows.map(t=>({...t,eq:t.eq?.map(b=>({...b})),sends:t.sends?.map(send=>({...send})),
    effects:t.effects.map(fx=>fx&&continueEffect(mutate?fx:undefined,cloneEffect(fx)))})))
  if (mutate) {
    mutate(d)
    for (const end of finish)end()
    syncTrackLinks(p,d)
    updateTargets(d)
  }
  return d
}

export function cloneProject(p:Project):Project {
  return draft(p)
}

export type Edit = (mutate:(draft:Project)=>void, group?:string) => void
export type History = { past:Project[]; current:Project; future:Project[]; group?:string; error?:string }
export const startHistory = (current:Project):History => ({past:[], current, future:[]})
export function change(h:History, mutate:(draft:Project)=>void, group?:string):History {
  const next = draft(h.current,mutate)
  const count=next.patterns.reduce((sum,p)=>sum+p.notes.length,0)
  let clips=0,points=0,oversized=(next.alternates?.length??0)>=32
  let eventCount=0,lanes=0
  for(const pat of next.patterns)if(pat.events) {
    lanes+=pat.events.length
    if(pat.events.length>1024)oversized=true
    for(const lane of pat.events) {
      eventCount+=lane.points.length
      if(lane.points.length>50000||(lane.points.at(-1)?.step??0)>pat.length+1e-7)oversized=true
    }
  }
  if(eventCount>1000000||lanes>4096)oversized=true
  const common=next.markers?.filter(m=>m.pattern!==undefined).length??0
  for(const row of [next,...next.alternates??[]]) {
    let entries=row.clips.length,local=0
    for(const lane of row.automation) {
      entries+=lane.clips?.length??0
      local+=lane.points.length+lfoPoints(lane.lfo)
      if(lane.points.length>50000)oversized=true
      for(const c of lane.clips??[])if(c.points) {
        local+=c.points.length+lfoPoints(c.lfo)
        if(c.points.length>50000)oversized=true
      }
    }
    if(entries>100000||local>1000000||row.automation.length>1024||
      (row.markers?.length??0)+(row===next?0:common)>1024)oversized=true
    clips+=entries
    points+=local
  }
  if(count>250000||clips>500000||next.patterns.length>1024||next.channels.length>512||points>2000000||oversized)
    return {...h,error:'This edit exceeds the project limits. Try a smaller selection.'}
  const weight = count + clips + next.patterns.length + next.inserts.length * 3 + next.channels.length * 4 +
    next.automation.length + points + lanes + eventCount +
    next.channels.reduce((sum,c)=>sum+(c.ogun?.maps.reduce((n,m)=>n+m.length,0)??0)/8,0)
  const max = clamp(Math.floor(240000/Math.max(1,weight)), 3, 80)
  const past = group && group===h.group ? h.past : [...h.past.slice(1-max), h.current]
  return {current:next, past, future:[], group}
}
export function travel(h:History, redo:boolean):History {
  if (redo) return h.future.length ? {past:[...h.past,h.current], current:h.future[0]!, future:h.future.slice(1)} : h
  return h.past.length ? {past:h.past.slice(0,-1), current:h.past.at(-1)!, future:[h.current,...h.future]} : h
}
