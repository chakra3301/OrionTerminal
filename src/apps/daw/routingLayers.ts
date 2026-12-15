import { applyLevels, cloneVfx, hasSplitter, splitVelocity, validVfx, type Vfx } from './routingVfx'
import { clamp, type Channel, type Note, type Project } from './model'
import { keyAllowed } from './channelFunctions'
import { faderGain, velocityGain } from './levels'

// A MIDI rack fans out once, before the score builds slide/portamento curves.
// Its destinations are ordinary generators with their own mixer inputs.
export interface LayerBranch extends Vfx {
  target:string
  enabled:boolean
  low:number
  high:number
  min:number
  max:number
  transpose:number
  gain:number // MIDI velocity multiplier, before sampler zone selection
}
export type LayerField='gain'|'transpose'|'volume'|'pan'|'cutoff'|'attack'|'release'|`mix:${number}`
export type LayerLink={target:string;field:LayerField;from:number;to:number}
export type LayerMacro={name:string;value:number;links:LayerLink[]}
export type LayerRack={
  source:string;enabled:boolean;thru:boolean;branches:LayerBranch[];macros:LayerMacro[]
  native?:boolean // apply input channel controls to every child, as in FL Layer
  random?:boolean // pick one enabled child before its key and velocity filters
  crossfade?:boolean // retain the source mode and play its initial position
}

export const branchLimit=16
export const macroLimit=8
export const linkLimit=64
export function branch(target:string):LayerBranch {
  return {target,enabled:true,low:0,high:127,min:1,max:127,transpose:0,gain:1}
}
export function emptyRack(source:string):LayerRack {
  return {source,enabled:true,thru:true,branches:[],macros:[]}
}
export function cloneLayers(layers?:LayerRack[]) {
  return layers?.map(r=>({...r,branches:r.branches.map(cloneVfx),
    macros:r.macros.map(m=>({...m,links:m.links.map(l=>({...l}))}))}))
}
export function removeBranch(r:LayerRack,id:string) {
  r.branches=r.branches.filter(b=>b.target!==id)
  for(const macro of r.macros)macro.links=macro.links.filter(l=>l.target!==id)
}
export function removeLayerChannel(p:Project,id:string) {
  if(!p.layers)return
  for(const rack of p.layers)removeBranch(rack,id)
  p.layers=p.layers.filter(r=>r.source!==id&&r.branches.length)
}
const num=(v:number,a=0,b=1)=>Number.isFinite(v)&&v>=a&&v<=b
const int=(v:number,a:number,b:number)=>Number.isInteger(v)&&num(v,a,b)
export function validateLayers(p:Project) {
  if(p.layers===undefined)return true
  if(!Array.isArray(p.layers)||p.layers.length>512)return false
  const ids=new Set(p.channels.map(c=>c.id))
  const sources=new Set(p.layers.map(r=>r?.source))
  if(sources.size!==p.layers.length)return false
  for(const r of p.layers) {
    if(!r||!ids.has(r.source)||typeof r.enabled!=='boolean'||typeof r.thru!=='boolean'||
        r.native!==undefined&&typeof r.native!=='boolean'||r.random!==undefined&&typeof r.random!=='boolean'||
        r.crossfade!==undefined&&typeof r.crossfade!=='boolean'||
        !Array.isArray(r.branches)||r.branches.length>branchLimit||!r.branches.length||
        !Array.isArray(r.macros)||r.macros.length>macroLimit)return false
    const targets=new Set<string>()
    for(const b of r.branches) {
      if(!b||!ids.has(b.target)||targets.has(b.target)||sources.has(b.target)||
        typeof b.enabled!=='boolean'||!int(b.low,0,127)||!int(b.high,b.low,127)||
        !int(b.min,1,127)||!int(b.max,b.min,127)||!int(b.transpose,-48,48)||!num(b.gain,0,2)||
        !validVfx(b))return false
      targets.add(b.target)
    }
    const mapped=new Set<string>()
    for(const m of r.macros) {
      if(!m||typeof m.name!=='string'||m.name.length>160||!num(m.value)||!Array.isArray(m.links)||m.links.length>linkLimit)return false
      for(const l of m.links) {
        if(!l||!targets.has(l.target)||typeof l.field!=='string'||!num(l.from)||!num(l.to)||
          !/^(gain|transpose|volume|pan|cutoff|attack|release|mix:[0-9])$/.test(l.field))return false
        const id=l.field+'/'+l.target
        if(mapped.has(id))return false
        mapped.add(id)
      }
    }
  }
  return true
}

// Store source identity outside the persisted note object. Slides reach
// previously sounding branches even when the slide crosses a keyboard split.
// An enumerable symbol survives score-only copies for swing and arpeggios
// without adding a field to project JSON.
const origin=Symbol('Layer source')
const mix=Symbol('Layer mix')
type LayerNote=Note&{[origin]?:string;[mix]?:{gain:number;pan:number;tune:number}}
export const layerOrigin=(note:LayerNote)=>note[origin]??''
export const layerMix=(note:LayerNote)=>note[mix]
function parentMix(c:Channel) {
  return {
    gain:faderGain(c.volume)*faderGain(c.multiplier??1),pan:c.pan,
    tune:c.tune+(c.bend??0)+60-(c.sampler?.root??60)+(c.sampler?.fine??0)/100,
  }
}
// Independent child scores have no parent controls. Bake the pitch and
// fader into the destination note only when printing or exporting the part.
export function layerOutput(note:LayerNote) {
  const controls=note[mix]
  if(!controls)return note
  const {gain,pan,tune}=controls
  const out={...note}
  delete out[mix]
  if(tune){
    const key=note.pitch+tune+(note.fine??0)/100
    out.pitch=clamp(Math.round(key),0,127)
    out.fine=clamp(Math.round((key-out.pitch)*100),-1200,1200)
  }
  if(pan)out.pan=clamp((note.pan??0)+pan,-1,1)
  if(gain!==1)out.velocity=clamp(Math.log1p(10*gain*velocityGain(note.velocity))/Math.log(11)/1.28,0,1)
  return out
}
// A stable choice makes transport restarts, offline bounces and partial
// renders agree. Slides must still reach already sounding child notes.
function choose(r:LayerRack,n?:Note) {
  if(n?.slide)return r.branches
  if(!r.random)return r.crossfade?r.branches.slice(0,1):r.branches
  const active=r.branches.filter(b=>b.enabled)
  if(active.length<2)return active
  let seed=n?Math.round(n.start*960)^(n.pitch<<17)^((n.color??0)<<25):0
  seed=Math.imul(seed^seed>>>16,0x7feb352d)
  seed=Math.imul(seed^seed>>>15,0x846ca68b)
  const fraction=n?((seed^seed>>>16)>>>0)/0x100000000:Math.random()
  const selected=active[Math.floor(fraction*active.length)]!
  return r.crossfade&&selected!==r.branches[0]?[]:[selected]
}
export function layerSolo(p:Project) {
  const result=new Set(p.channels.filter(c=>c.solo).map(c=>c.id))
  if(result.size)for(const rack of p.layers??[])if(rack.enabled&&result.has(rack.source)) {
    for(const b of rack.branches)if(b.enabled)result.add(b.target)
  }
  return result
}
// Branch filters act on the incoming note. Remapping then creates up to
// eight pitches, each transposed before it reaches the destination.
export function routedPitches(b:LayerBranch,pitch:number,velocity:number,slide=false,color=0) {
  if(!b.enabled||!b.gain||!slide&&velocity<=0||b.colors!==undefined&&!(b.colors&(1<<color)))return []
  const v=clamp(Math.round(velocity*127),1,127)
  if(!slide&&(pitch<b.low||pitch>b.high||v<b.min||v>b.max))return []
  if(!slide&&hasSplitter(b)&&!splitVelocity(b,pitch,velocity))return []
  const mapped=b.keys?.[pitch]
  if(slide) {
    // The expression engine treats one slide as a chord-wide pitch offset
    // relative to the highest key. Do not emit one competing slide per tone.
    if(mapped&&!mapped.length)return []
    return [clamp((mapped?.at(-1)??pitch)+b.transpose,0,127)]
  }
  if(mapped)return mapped.map(key=>key+b.transpose).filter(key=>key>=0&&key<128)
  const key=pitch+b.transpose
  return key<0||key>127?[]:[key]
}
export function routedPitch(b:LayerBranch,pitch:number,velocity:number,slide=false,color=0) {
  return routedPitches(b,pitch,velocity,slide,color)[0]
}
export function switches(r:LayerRack) {
  const result=new Set<number>()
  for(const b of r.branches)if(b.trigger!==undefined)result.add(b.trigger)
  return result
}
const initial=(r:LayerRack)=>r.branches.find(b=>b.enabled&&b.trigger!==undefined)?.trigger
// Pattern notes are editable in any order. Resolve switches before
// rendering, including a switch that coincides with a chord or is before
// the current Playlist trim. A second pattern starts with a fresh latch.
function switchTable(p:Project,racks:Map<string,LayerRack>) {
  const inputs=new Map<string,Set<number>>()
  for(const [source,r] of racks) {
    const keys=switches(r)
    if(keys.size)inputs.set(source,keys)
  }
  if(!inputs.size)return
  const state=new WeakMap<Note,number>()
  for(const pattern of p.patterns) {
    const lanes=new Map<string,Note[]>()
    for(const n of pattern.notes) {
      if(!inputs.has(n.channel))continue
      let notes=lanes.get(n.channel)
      if(!notes)lanes.set(n.channel,notes=[])
      notes.push(n)
    }
    for(const [id,notes] of lanes) {
      const keys=inputs.get(id)!
      const control=(n:Note)=>!n.slide&&keys.has(n.pitch)
      notes.sort((a,b)=>a.start-b.start||Number(control(b))-Number(control(a)))
      let current=initial(racks.get(id)!)
      for(const n of notes) {
        if(control(n)&&!n.muted&&n.velocity>0)current=n.pitch
        if(current!==undefined)state.set(n,current)
      }
    }
  }
  return {inputs,state}
}
function routedNote(n:Note,b:LayerBranch,pitch:number):Note {
  const note={...n,id:b.target.length+':'+b.target+pitch+':'+n.id,channel:b.target,pitch}
  if(b.remapColors)note.color=b.remapColors[n.color??0]!
  // Splitter weights use the incoming key and velocity. A splitter drives
  // the level scaler, while a plain layer retains its post-scaler trim.
  const split=hasSplitter(b)&&!n.slide
  if(split)note.velocity=clamp(splitVelocity(b,n.pitch,n.velocity)*b.gain,0,1)
  applyLevels(note,b.levels)
  if(!split)note.velocity=clamp(note.velocity*b.gain,0,1)
  return note
}
export function layerRouter(p:Project,playback=false) {
  const racks=new Map(p.layers?.filter(r=>r.enabled&&r.branches.length).map(r=>[r.source,r]))
  if(!racks.size)return (n:Note)=>[n]
  const channels=new Map(p.channels.map(c=>[c.id,c]))
  const parents=new Map<string,ReturnType<typeof parentMix>>()
  for(const [id,rack] of racks)if(rack.native&&channels.has(id))parents.set(id,parentMix(channels.get(id)!))
  const latches=switchTable(p,racks)
  // A soloed source opens its child buses. Exclude unrelated notes on those
  // buses while preserving a separate explicit solo on a destination.
  const solo=layerSolo(p)
  const borrowed=(id:string)=>solo.has(id)&&!channels.get(id)?.solo
  let count=0
  return (n:Note):Note[]=>{
    const rack=racks.get(n.channel)
    if(!rack)return borrowed(n.channel)?[]:[n]
    if(!n.slide&&latches?.inputs.get(n.channel)?.has(n.pitch))return []
    const trigger=latches&&(latches.state.get(n)??initial(rack))
    const output=rack.thru?[n]:[]
    const input=channels.get(n.channel)
    if(!input||input.muted||n.muted||rack.native&&!n.slide&&!keyAllowed(input,n.pitch))return output
    const controls=parents.get(n.channel)
    for(const b of choose(rack,n)) {
      if(!input.solo&&borrowed(b.target))continue
      if(!n.slide&&b.trigger!==undefined&&b.trigger!==trigger)continue
      for(const pitch of routedPitches(b,n.pitch,n.velocity,n.slide,n.color)) {
        if(controls&&!n.slide&&!keyAllowed(channels.get(b.target)!,pitch))continue
        if(++count>1_000_000)throw new Error('Over one million layered notes. Reduce the number of active layers.')
        const note:LayerNote=routedNote(n,b,pitch)
        note[origin]=n.channel
        if(controls)note[mix]=controls
        output.push(playback?note:layerOutput(note))
      }
    }
    return output
  }
}

type Preview={channel:Channel;pitch:number;velocity:number;note?:Note}
// Live audition has its own latch. It cannot alter arranged playback, and
// the source's lifetime bounds state retained by an audition session.
const liveSwitch=new WeakMap<Channel,number>()
export function previewSwitch(rack:LayerRack,channel:Channel) {
  const last=liveSwitch.get(channel)
  return last!==undefined&&rack.branches.some(b=>b.trigger===last)?last:initial(rack)
}
export function layerPreview(p:Project,channel:Channel,pitch:number,velocity:number,color=0):Preview[] {
  const rack=p.layers?.find(r=>r.source===channel.id&&r.enabled&&r.branches.length)
  const output:Preview[]=!rack||rack.thru?[{channel,pitch,velocity}]:[]
  if(rack&&!channel.muted&&(!rack.native||keyAllowed(channel,pitch))) {
    if(rack.branches.some(b=>b.trigger===pitch)) {
      liveSwitch.set(channel,pitch)
      return []
    }
    const trigger=previewSwitch(rack,channel)
    for(const b of choose(rack)) {
      if(b.trigger!==undefined&&b.trigger!==trigger)continue
      const c=p.channels.find(c=>c.id===b.target)
      if(!c||c.muted)continue
      for(const key of routedPitches(b,pitch,velocity,false,color)) {
        if(rack.native&&!keyAllowed(c,key))continue
        const note:LayerNote=routedNote({id:'',channel:channel.id,pitch,velocity,color,start:0,length:1},b,key)
        if(rack.native)note[mix]=parentMix(channel)
        if(note.velocity>0)output.push({channel:c,pitch:key,velocity:note.velocity,...b.levels||b.remapColors||rack.native?{note}:{}})
      }
    }
  }
  return output
}

// Macros write ordinary note-routing, channel and mixer controls in the
// same undo transaction. Limits are normalized so the end points can invert.
export function setLayerMacro(p:Project,rack:LayerRack,index:number,value:number) {
  const macro=rack.macros[index]
  if(!macro)return
  macro.value=clamp(value,0,1)
  for(const link of macro.links) {
    const b=rack.branches.find(b=>b.target===link.target)
    const c=p.channels.find(c=>c.id===link.target)
    if(!b||!c)continue
    const v=link.from+(link.to-link.from)*macro.value
    switch(link.field) {
      case 'gain': b.gain=2*v; break
      case 'transpose': b.transpose=Math.round(v*96)-48; break
      case 'volume': c.volume=1.25*v; break
      case 'pan': c.pan=v*2-1; break
      case 'cutoff': c.cutoff=20*1000**v; break
      case 'attack': c.attack=4*v*v; break
      case 'release': c.release=8*v*v; break
      default: {
        const fx=p.inserts[c.insert]?.effects[Number(link.field.slice(4))]
        if(fx)fx.mix=v
      }
    }
  }
}
