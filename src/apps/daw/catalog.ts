import { audioSources } from './editorsSources'
import { effects, kits, synths } from './project'
import { decodeTarget, targets } from './automation'
import type { Automation, Channel, EffectType, Pattern, Project, Voice } from './model'

export type PickerGroup='Generators'|'Effects'|'Patterns'|'Channels'|'Automation'
type Caption={id:string;name:string;category:string;hint?:string}
export type Instrument=Voice|'drums'|'slicer'|'granular'|'traveller'|'font'|'patcher'
export type Pick=Caption&(
  {group:'Generators';voice:Instrument}|
  {group:'Effects';fx:EffectType}|
  {group:'Patterns';pattern:Pattern;sample?:Channel;palette?:Map<string,string>}|
  {group:'Channels';channel:Channel}|
  {group:'Automation';lane:Automation}
)

const aliases:Record<string,string>={
  eq:'Fruity Parametric EQ 2',drive:'Fruity distortion',blood:'Fruity Blood Overdrive', delay:'Fruity Delay 2 Echo',
  reverb:'Fruity Reeverb 2', stereo:'Stereo Enhancer', compressor:'Dynamics',
  clipper:'Fruity Soft Clipper',bass:'Sub', osc3:'3x Osc',fm:'Sytrus DX10',
  additive:'Harmless Harmor',flkeys:'Piano Rhodes Organ',ogun:'Additive Autogun',gms:'Groove Machine Synth',
  granular:'Fruity Granulizer grains stretch',traveller:'Scratch vinyl turntable',keyctrl:'Fruity Keyboard Controller',envctrl:'Fruity Envelope Controller',slicer:'Slicex Fruity Slicer',drums:'FPC pads',font:'SF2 Soundfont Player',
  patcher:'Patcher preset FST',native:'AU CLAP VST3',midiout:'MIDI out',
}
// Shared by the Plugin picker and slot menus. Keeping complete groups here
// also catches newly registered effects that would be hard to find by name.
const effectSections:Record<string,EffectType[]>={
  'Analysis & displays':['visualizer','wavecandy','spectroman','dbmeter','notebook','notebook2','htmlnote'],
  Controllers:['surface','peak','formula','xyctrl','xyzctrl'],
  'Delay & reverb':['reverb','delay','delay1','delay3','delaybank','convolver','luxeverb'],
  Distortion:['waveshaper','drive','blood','fastdist','clipper','distructor','hardcore','squeeze'],
  Dynamics:['limiter','compressor','multiband','maximus','gate','multicomp','transient','soundgoodizer'],
  'Filter & EQ':['eq','equo','filter','fastlp','lowpass','highpass','lovephilter','bassboost','center',
    'lowlifter','emphasis','emphasizer'],
  Modulation:['phaser','flphaser','vintagephaser','flanger','flangus','chorus','vintagechorus','hyperchorus','effector'],
  'Pitch & time':['pitcher','grossbeat','pitchshift','frequencys','scratcher','vocoder','vocodex'],
  'Recording & routing':['edison','splitter','flsend','transporter'],
  'Stereo & level':['balance','mute2','stereo','stereoshaper','spreader','panomatic'],
  Plugins:['native'],
}
const groups=new Map(Object.entries(effectSections).flatMap(([name,ids])=>ids.map(id=>[id,name] as const)))
function effectGroup(id:EffectType){return groups.get(id)??'Other'}
export function plugins(native:boolean):Pick[] {
  const instrument=(voice:Instrument,name:string,category:string):Pick=>({
    group:'Generators',id:voice==='native'?'instrument.native':voice,name,voice,category,hint:aliases[voice],
  })
  const entries:Pick[]=[
    ...synths.map(([v,name])=>instrument(v,name.replace(' · Orion tones',''),
      v==='keyctrl'||v==='envctrl'?'Controllers':v==='midiout'?'MIDI':v==='flkeys'||v==='keys'?'Keys':'Synth')),
    ...kits.map(([v,name])=>instrument(v,name,'Drums')),
    instrument('drums','Drum pads','Drums'),instrument('sample','Sampler','Sampler'),
    instrument('slicer','Slicer','Sampler'),instrument('granular','Granulizer','Sampler'),instrument('traveller','Wave Traveller','Sampler'),instrument('font','SoundFont 2','Sampler'),
    instrument('patcher','Patcher','Plugins'),
  ]
  if(native)entries.push(instrument('native','Native instrument','Plugins'))
  for(const fx of Object.keys(effects) as EffectType[]) {
    if(fx==='native'&&!native)continue
    entries.push({group:'Effects',id:fx,fx,name:fx==='native'?'Native effect':fx==='flphaser'?'Phaser · Classic':effects[fx],
      category:effectGroup(fx),hint:'Fruity '+(aliases[fx]??'')})
  }
  return entries.sort((a,b)=>a.name.localeCompare(b.name,undefined,{numeric:true}))
}

// Keep a bidirectional index. Pointer movement in the picker must not rescan
// a large arrangement, even when it contains hundreds of thousands of notes.
export function projectCatalog(p:Project) {
  const connections=new Map<string,Set<string>>()
  const attach=(a:string,b:string)=>{
    let set=connections.get(a)
    if(!set)connections.set(a,set=new Set())
    set.add(b)
  }
  const link=(a:string,b:string)=>{attach(a,b);attach(b,a)}
  const names=new Map<number,Map<string,string>>()
  const count=new Map<string,number>()
  for(const clip of p.clips)count.set(clip.pattern,(count.get(clip.pattern)??0)+1)
  const entries:Pick[]=[]
  const samples=audioSources(p)
  const palette=new Map(p.channels.map(c=>[c.id,c.color]))
  const layers=new Map(p.layers?.filter(r=>r.enabled).map(r=>[r.source,r.branches.filter(b=>b.enabled).map(b=>b.target)]))
  const placed=new Set<string>()
  for(const pattern of p.patterns) {
    const id='p:'+pattern.id
    const placements=count.get(pattern.id)??0
    const channels=new Set(pattern.notes.map(n=>n.channel))
    for(const lane of pattern.events??[]) {
      const target=decodeTarget(lane.target)
      if(target?.kind==='channel')channels.add(target.id)
    }
    for(const n of channels) {
      for(const child of layers.get(n)??[])channels.add(child)
      link(id,'c:'+n)
      if(placements)placed.add(n)
    }
    const sample=samples.get(pattern.id)
    const events=pattern.events?.length
    const score=sample?'Audio · '+sample.name:pattern.notes.length+' notes'+(events?' · '+events+' controls':'')
    entries.push({group:'Patterns',id,pattern,sample,palette,name:pattern.name,category:sample?'Audio clips':placements?'Arranged':'Unused',
      hint:score+' · '+placements+' clips'})
  }
  for(const channel of p.channels)entries.push({group:'Channels',id:'c:'+channel.id,
    channel,name:channel.name,category:channel.audioClip?'Audio channels':'Instruments',
    hint:(p.inserts[channel.insert]?.name??'')+' · '+(channel.native?.name??channel.voice)+(placed.has(channel.id)?' · Arranged':'')})
  for(const lane of p.automation) {
    const id='a:'+lane.id
    const control=decodeTarget(lane.target)
    if(control?.kind==='channel')link(id,'c:'+control.id)
    else for(const ch of p.channels)if(lane.insert===0||ch.insert===lane.insert)link(id,'c:'+ch.id)
    if(!names.has(lane.insert))names.set(lane.insert,new Map(targets(p,lane.insert).map(t=>[t.target,t.name])))
    entries.push({group:'Automation',id,lane,category:'Automation',
      name:names.get(lane.insert)?.get(lane.target)??lane.target,hint:p.inserts[lane.insert]?.name})
  }
  return {entries,connections}
}

export function searchCatalog(entries:Pick[],search:string,category:string,favorites:string[]) {
  const words=search.toLowerCase().trim().split(/\s+/)
  return entries.filter(item=>{
    if(category==='Favorites'?!favorites.includes(item.id):
      category!=='All'&&category!==item.category&&category!==item.group)return false
    const text=(item.name+' '+item.category+' '+item.group+' '+(item.hint??'')).toLowerCase()
    return words.every(word=>text.includes(word))
  })
}
