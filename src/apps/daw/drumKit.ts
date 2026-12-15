import { clamp, palette, type Channel } from './model'
import { faderGain } from './levels'

export const drumGenerators = { kick:'Kick', snare:'Snare', clap:'Clap', hat:'Hat', openhat:'Open hat', tom:'Tom' }
export type DrumGenerator = keyof typeof drumGenerators
export type DrumLayer = {
  voice:DrumGenerator|'sample'
  source?:string
  sample?:string
  duration?:number
  peaks?:number[]
  min:number
  max:number
  volume:number
  pan:number
  tune:number
  reverse:boolean
  start:number
  end:number
}
export type DrumPad = {
  pitch:number
  name:string
  color:string
  volume:number
  pan:number
  tune:number
  cut:number
  cutBy:number
  muted:boolean
  solo:boolean
  layers:DrumLayer[]
}
export type DrumKit = { bank:number; pads:DrumPad[] }
export const maxDrumLayers=32
export const drumKeys = 'ZXCVASDFQWER1234'
export const drumLabel = (layer:DrumLayer)=>layer.source ?? (layer.voice==='sample' ? 'Sample' : drumGenerators[layer.voice])
export function drumLayer(voice:DrumLayer['voice']):DrumLayer {
  return {voice,min:1,max:127,volume:1,pan:0,tune:0,reverse:false,start:0,end:1}
}

const presets:[number,DrumGenerator,string?,number?][]=[
  [36,'kick'],[38,'snare'],[42,'hat','Closed'],[46,'openhat','Open'],
  [39,'clap'],[37,'snare','Rim',8],[44,'hat','Pedal',-5],[49,'openhat','Crash',-7],
  [41,'tom','Floor',-8],[45,'tom','Low',-3],[47,'tom','Mid',2],[50,'tom','High',7],
  [35,'kick','Sub',-6],[40,'snare','Snare B',-5],[54,'hat','Shake',6],[51,'openhat','Ride',4],
]
export function createDrumKit():DrumKit {
  const pads=Array.from({length:32},(_,index)=>{
    const preset=presets[index]
    const pitch=preset?.[0] ?? 64+index-16
    const choke=[42,44,46].includes(pitch)?1:0
    return {
      pitch,volume:1,pan:0,tune:preset?.[3]??0,cut:choke,cutBy:choke,muted:false,solo:false,
      name:preset ? preset[2]??drumGenerators[preset[1]] : '',color:palette[(index%4+Math.floor(index/4)*2)%palette.length]!,
      layers:preset?[drumLayer(preset[1])]:[],
    }
  })
  return {bank:0,pads}
}
export function cloneDrumKit(kit:DrumKit):DrumKit {
  return {...kit,pads:kit.pads.map(p=>({...p,layers:p.layers.map(l=>({...l}))}))}
}
export function assignPad(kit:DrumKit,index:number,pitch:number) {
  const prev=kit.pads.find(p=>p.pitch===pitch)
  const pad=kit.pads[index]!
  if(prev)prev.pitch=pad.pitch
  pad.pitch=pitch
}
export function spreadLayers(pad:DrumPad) {
  const size=127/pad.layers.length
  pad.layers.forEach((layer,i)=>{
    layer.min=Math.round(i*size)+1
    layer.max=Math.round((i+1)*size)
  })
}
export function drumKey(channel:Channel,code:string) {
  if(!channel.drum || !/^(Key[A-Z]|Digit[0-9])$/.test(code))return
  const i=drumKeys.indexOf(code.slice(-1))
  if(i>=0)return channel.drum.pads[channel.drum.bank*16+i]!.pitch
}
export function drumTrigger(channel:Channel,pitch:number,velocity:number) {
  if(channel.drum)window.dispatchEvent(new CustomEvent('orion:drum-trigger',{detail:{id:channel.id,pitch,velocity}}))
}
export function drumPad(kit:DrumKit,pitch:number) {
  // The step sequencer initially emits C5 for any channel.
  const pad=kit.pads.find(p=>p.pitch===pitch)
  return pitch===60&&!pad?.layers.length?kit.pads.find(p=>p.layers.length)??pad:pad
}
export function drumBytes(kit:DrumKit) {
  let size=0
  for(const pad of kit.pads)for(const layer of pad.layers)size+=layer.sample?.length??0
  return size
}
export function drumLayerId(id:string,pad:number,layer:number) {return id+'/pad/'+pad+'/'+layer}
export function drumReferences(channel:Channel) {
  const entries:{id:string;source:string;layer:DrumLayer}[]=[]
  channel.drum?.pads.forEach((pad,p)=>pad.layers.forEach((layer,l)=>{
    if(layer.source&&!layer.sample)entries.push({id:drumLayerId(channel.id,p,l),source:layer.source,layer})
  }))
  return entries
}
export function linkDrum(layer:DrumLayer,audio:{sample:string;duration:number;peaks:number[]}) {
  layer.voice='sample'
  layer.sample=audio.sample
  layer.duration=audio.duration
  layer.peaks=audio.peaks
}
function source(ch:Channel,pad:DrumPad,layer:DrumLayer,index:number):Channel {
  return {
    ...ch,id:drumLayerId(ch.id,pad.pitch,index),voice:layer.voice,drum:undefined,font:undefined,osc3:undefined,
    name:drumLabel(layer),sample:layer.sample,sampleStart:layer.start,sampleEnd:layer.end,
    tune:ch.tune+pad.tune+layer.tune,reverse:layer.reverse!==ch.reverse,loopSample:false,
    sampler:{cut:pad.cut,cutBy:pad.cutBy},
  }
}
export function drumSources(channel:Channel) {
  return channel.drum?.pads.flatMap(p=>p.layers.map((l,i)=>source(channel,p,l,i)))??[]
}
// Pad level is independent of the note that selects a velocity zone.
// Normalize the measured 0..127 fader curve to unity at maximum.
const drumGain=(value:number)=>faderGain(Math.round(value*127)/100)/faderGain(1.27)
export function drumVoices(channel:Channel,pitch:number,velocity:number) {
  const kit=channel.drum
  const pad=kit && drumPad(kit,pitch)
  if(!kit||!pad||pad.muted||(!pad.solo&&kit.pads.some(p=>p.solo))||!pad.volume||velocity<=0)return []
  // floor(v*128) recovers both FL's n/128 and MIDI's n/127 input values.
  const v=clamp(Math.floor(velocity*128),1,127)
  const hits:{channel:Channel;pitch:number;velocity:number;pan:number;gain:number}[]=[]
  pad.layers.forEach((layer,i)=>{
    if(hits.length<8&&layer.min<=v&&v<=layer.max&&layer.volume)hits.push({
      channel:source(channel,pad,layer,i),pitch:60,velocity,pan:layer.pan+pad.pan,
      gain:drumGain(layer.volume)*drumGain(pad.volume),
    })
  })
  return hits
}

export function validateDrumKit(value:unknown) {
  const kit=value as DrumKit
  const bounded=(v:number,a:number,b:number)=>Number.isFinite(v)&&v>=a&&v<=b
  const int=(v:number,a:number,b:number)=>Number.isInteger(v)&&bounded(v,a,b)
  const levels=(x:DrumPad|DrumLayer)=>bounded(x.volume,0,1)&&bounded(x.pan,-1,1)&&bounded(x.tune,-48,48)
  const pitches=new Set<number>()
  if(!kit||!int(kit.bank,0,1)||!Array.isArray(kit.pads)||kit.pads.length!==32)throw new Error('Invalid drum kit.')
  for(const pad of kit.pads) {
    if(!pad||typeof pad.name!=='string'||pad.name.length>160||typeof pad.color!=='string'||!/^#[0-9a-f]{6}$/i.test(pad.color)||
      !int(pad.pitch,0,127)||pitches.has(pad.pitch)||!levels(pad)||!int(pad.cut,0,99)||!int(pad.cutBy,0,99)||
      typeof pad.solo!=='boolean'||typeof pad.muted!=='boolean'||!Array.isArray(pad.layers)||pad.layers.length>maxDrumLayers)
      throw new Error('Invalid drum pad.')
    pitches.add(pad.pitch)
    for(const l of pad.layers) {
      if(!l||!levels(l)||!int(l.min,1,127)||!int(l.max,l.min,127)||!bounded(l.start,0,1)||!bounded(l.end,0,1)||l.start>=l.end||
        typeof l.voice!=='string'||typeof l.reverse!=='boolean'||
        (l.source!==undefined&&(typeof l.source!=='string'||l.source.length>255||/[\\/\0]/.test(l.source)))||
        (l.duration!==undefined&&!bounded(l.duration,0,86400))||
        (l.peaks!==undefined&&(!Array.isArray(l.peaks)||l.peaks.length>4096||!l.peaks.every(v=>bounded(v,0,1))))||
        (l.voice==='sample' ? typeof l.sample!=='string'||l.sample.length>129*1024*1024||
          !/^data:(?:audio\/[\w.+-]+|application\/octet-stream)?;base64,[A-Za-z0-9+/]+={0,2}$/.test(l.sample) :
          !Object.hasOwn(drumGenerators,l.voice)||l.sample!==undefined))throw new Error('Invalid drum pad layer.')
    }
  }
  return drumBytes(kit)
}
