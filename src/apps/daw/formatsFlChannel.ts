import { clamp, uid, type Channel, type Note, type Project } from './model'
import { assignPad, createDrumKit, drumGenerators, drumLayer, type DrumGenerator } from './drumKit'
import { percussionVoice } from './formatsBinary'
import { readModulation } from './formatsModulation'
import { readPreBlock } from './formatsFlPre'
import { branch, branchLimit, emptyRack, layerRouter, type LayerRack } from './routingLayers'
import { hasVfx } from './routingVfx'

export type RackEntry = {
  channel: Channel
  type: number
  plugin: string
  file: string
  levels?: DataView
  envelope?: DataView
  embeddedModulation?:DataView
  envelopes?:DataView[]
  volumeEnvelope?: DataView
  envelopeIndex?: number
  tracker?:boolean
  root?: number
  children?: Set<number>
  layerMode?: number
  stretch?: boolean
  shift?: number
}

// Only one-to-many routes without independent note transformations can
// remain native. Other routes are printed to each child's Piano roll.
export function nativeLayer(r:LayerRack,source:Channel|undefined) {
  return !!r.native&&r.enabled&&!r.thru&&!r.macros.length&&r.branches.length>0&&
    source?.voice==='sample'&&!source.audioClip&&!source.source&&!source.sample&&!source.font&&
    !source.directWave&&!source.granular&&!source.traveller&&!source.slices&&!source.drum&&
    r.branches.every(b=>b.enabled&&!b.transpose&&b.gain===1&&b.low===0&&b.high===127&&
      b.min===1&&b.max===127&&!hasVfx(b))
}

// FL score exchange has no Orion layer macros. Resolve their current
// state before writing notes, keeping the source project unchanged. A
// score export retains muted and non-solo data for editing in FL Studio.
export function flattenLayers(project:Project,patternId?:string,keepNative=false):Project {
  if(!project.layers?.length)return project
  const retain=new Set(keepNative?project.layers.filter(r=>nativeLayer(r,project.channels.find(c=>c.id===r.source))):[])
  const layers=project.layers.filter(r=>r.enabled&&!retain.has(r))
  const preserved=retain.size?[...retain]:undefined
  if(!layers.length)return {...project,layers:preserved}
  const muted=new Set(project.channels.filter(c=>c.muted).map(c=>c.id))
  const route=layerRouter({...project,layers,channels:project.channels.map(c=>({...c,muted:false,solo:false}))})
  let count=0
  const patterns=project.patterns.map(pattern=>{
    if(patternId&&pattern.id!==patternId)return pattern
    const notes:Note[]=[]
    for(const note of pattern.notes) {
      for(const mapped of route(note.muted?{...note,muted:false}:note)) {
        if(++count>250_000)throw new Error('FL score export exceeds 250,000 layered notes.')
        notes.push(note.muted||mapped.channel!==note.channel&&muted.has(note.channel)?{...mapped,muted:true}:mapped)
      }
    }
    return {...pattern,notes}
  })
  return {...project,patterns,layers:preserved}
}

// Event 215 stores normalized source controls separately from Playlist trims.
// Reverse and normalization apply to the source, also after manual relinking.
export function samplerSettings(entry: RackEntry, data: DataView) {
  const {channel} = entry
  readPreBlock(channel,data,entry.type===4)
  if (data.byteLength >= 81) channel.normalize = data.getUint8(80) === 1
  if (data.byteLength>=112) {
    entry.stretch = data.getInt32(108,true)!==0
    entry.shift = clamp(data.getInt32(100,true)/100,-48,48)
    const multiplier=data.getInt32(104,true)
    if(Math.abs(multiplier)>1 && Math.abs(multiplier)<=30000)channel.sampler={...channel.sampler,time:2**(multiplier/10000)}
  }
  if (data.byteLength < 144) return
  const start = data.getFloat64(128,true)
  const length = data.getFloat64(136,true)
  const end = start + (1-start)*length
  if (start>=0 && start<end && end<=1) {
    channel.sampleStart = start
    channel.sampleEnd = end
  }
}

export function channelSettings(entry: RackEntry, bpm:number, warnings:Set<string>) {
  const {channel,type,levels,root,volumeEnvelope} = entry
  if (type===5) return
  if (type===4) channel.audioClip=true
  const shift = levels && levels.byteLength>=12 ? levels.getInt32(8,true)/100 : 0
  const key = root!==undefined && root<=127 ? root : 60
  channel.tune = clamp(shift+(entry.shift ?? 0),-120,120)
  if (key!==60) channel.sampler = {...channel.sampler,root:key}
  if (entry.stretch) channel.sampler = {...channel.sampler,mode:'stretch',sourceBpm:clamp(bpm,10,522)}
  if (channel.controller || channel.osc3 || channel.drum || channel.mini || channel.ogun || channel.gms || channel.transistor || channel.classic || channel.percussion || channel.piano || channel.granular || channel.traveller || channel.slices || channel.flex) {
    channel.attack = 0
    channel.release = .01
  } else if (type===4 || (type===0 && entry.file)) {
    channel.attack = 0
    channel.release = .006
  }
  readModulation(channel,bpm,entry.embeddedModulation,entry.envelopes,levels)
  if(type===0&&entry.file&&!channel.modulation?.[18]&&
      (!volumeEnvelope||volumeEnvelope.byteLength<8||volumeEnvelope.getInt32(4,true)===0))
    channel.sampler={...channel.sampler,oneShot:true}
  if (!channel.modulation && volumeEnvelope && volumeEnvelope.byteLength>=32 && volumeEnvelope.getInt32(4,true)!==0) {
    // Native attack/release renders put the end of the range at 64 seconds.
    const sync = volumeEnvelope.getUint8(0)&1
    const scale = sync ? 120/clamp(bpm,10,522) : 1
    const time = (offset:number) => {
      const n=clamp(volumeEnvelope.getInt32(offset,true),0,65536)
      if(n===100)return 0
      return clamp(scale*.064*Math.expm1(Math.log(1001)*n/65536),.007,30)
    }
    channel.attack = time(12)
    channel.release = time(28)
    channel.sampler = {
      ...channel.sampler,hold:time(16),decay:time(20),sustain:clamp(volumeEnvelope.getInt32(24,true)/128,0,1),
    }
    warnings.add('Volume envelope timing is approximate.')
  }
}

// Preserve an instrument as a single MIDI-addressable kit, including its
// mixer route. Unknown synth patch data uses synthesized percussion per key.
export function mapKits(rack:Map<number,RackEntry>,project:Project,warnings:Set<string>) {
  const kits=new Map<string,Set<number>>()
  for(const {channel,plugin} of rack.values()) {
    if(channel.percussion||!/^(FPC|Drumaxx|Fruity DrumSynth Live)$/i.test(plugin))continue
    channel.voice='sample'
    channel.midiBank=128
    channel.midiProgram=0
    if(channel.drum) {
      warnings.add('FPC pad keys, layers and velocity ranges imported. Tuning, levels and overlaps are approximate. Effects and pad routing are omitted.')
      continue
    }
    kits.set(channel.id,new Set())
    warnings.add('Drum plugins without readable pad data use built-in General MIDI percussion.')
  }
  if(!kits.size)return
  for(const p of project.patterns)for(const n of p.notes)kits.get(n.channel)?.add(n.pitch)
  for(const c of project.channels) {
    const pitches=kits.get(c.id)
    if(!pitches)continue
    const kit=c.drum=createDrumKit()
    let i=0
    for(const key of pitches) {
      if(i>=kit.pads.length){warnings.add('Only the first 32 distinct drum notes are assigned to pads.');break}
      const voice=percussionVoice(key) as DrumGenerator
      assignPad(kit,i,key)
      const group=key===42||key===44||key===46?1:0
      Object.assign(kit.pads[i++]!,{layers:[drumLayer(voice)],name:drumGenerators[voice],tune:0,cut:group,cutBy:group})
    }
  }
}

// Event 94 points to a child channel number. Preserve the parent notes so
// layers remain editable and an FLP source copy retains their identities.
export function importLayers(
  rack: Map<number,RackEntry>, project:Project, total: number, warnings: Set<string>,
) {
  const layers = new Map<string,{parent:Channel; children:Channel[]; alternate:boolean; index:number}>()
  for (const entry of rack.values()) {
    if (entry.type!==3 || !entry.children) continue
    const children: Channel[] = []
    let unsafe=false
    for (const index of entry.children) {
      const child = rack.get(index)
      if(!child||child.type===3||child.type===5||/^Patcher$/i.test(child.plugin))unsafe=true
      if (child && child.type!==3 && child.type!==5) children.push(child.channel)
    }
    const mode=entry.layerMode??0
    if(!unsafe&&children.length&&children.length<=branchLimit&&mode>=0&&mode<=3) {
      const layer=emptyRack(entry.channel.id)
      layer.native=true
      layer.thru=false
      if(mode&1)layer.random=true
      if(mode&2) {
        layer.crossfade=true
        warnings.add('Layer crossfades use the initial first child. Disable the crossfade under Split to play the entire stack.')
      }
      layer.branches=children.map(c=>branch(c.id))
      ;(project.layers??=[]).push(layer)
      continue
    }
    warnings.add('Unsupported nested or oversized Layer routes use the available child notes.')
    if(mode&2)children.splice(1)
    if (children.length) layers.set(entry.channel.id,{
      parent:entry.channel, children, alternate:!!((entry.layerMode ?? 0)&1), index:0,
    })
  }
  if (!layers.size) return
  for (const pattern of project.patterns) {
    const extra: Note[] = []
    for (const note of pattern.notes) {
      const layer = layers.get(note.channel)
      if (!layer) continue
      const {parent,children,alternate} = layer
      if (alternate) {
        note.channel = children[layer.index++ % children.length]!.id
        warnings.add('Random layers alternate between child voices.')
      } else {
        if (total+children.length-1>250_000) {
          warnings.add('Some layered voices could not be expanded within the note limit.')
          continue
        }
        note.channel = children[0]!.id
      }
      if (parent.muted) note.muted = true
      if (!alternate) for (let i=1; i<children.length; i++) {
        extra.push({...note,id:uid(),channel:children[i]!.id})
        total++
      }
    }
    if (extra.length) pattern.notes = pattern.notes.concat(extra).sort((a,b) => a.start-b.start)
  }
}
