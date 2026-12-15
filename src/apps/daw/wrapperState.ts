import type { Channel, Effect, Project } from './model'
import { decodeTarget, targets, type Target } from './automation'
import { refreshAudioClips } from './editorsAudio'
import { embeddedBytes } from './media'
import { cloneEffect } from './fx'
import { continueEffect, effectInstance } from './wrapperInstance'
import type { Instrument } from './catalog'

export type WrapperLocation={channel:string}|{insert:number;slot:number}
type Stored={channel:Channel}|{effect:Effect}
export type WrapperParameter=Target&{name:string;initial:number;key:string}
export function generatorId(c:Channel):Instrument {
  if(c.voice!=='sample')return c.voice
  return c.drum?'drums':c.font?'font':c.granular?'granular':c.traveller?'traveller':c.slices?'slicer':'sample'
}

const instance=(s:Stored)=>'channel' in s?s.channel.id:effectInstance(s.effect)
const busKeys=['sidechain','carrierBus','modBus','sendBus','sendOut','lowOut','midOut','highOut']
function restoredEffect(current:Effect,saved:Effect){
  const copy=cloneEffect(saved)
  copy.mix=current.mix
  copy.enabled=current.enabled
  copy.name=current.name
  copy.color=current.color
  // Selectors index the active bus connections. A send edit or track move
  // since storing a spare can give the same number a different destination.
  for(const key of current.type==='stereoshaper'?['diff']:busKeys){
    const at=current.params?.[key]
    if(at===undefined)delete copy.params?.[key]
    else (copy.params??={})[key]=at
  }
  return continueEffect(current,copy)
}

function state(p:Project,loc:WrapperLocation):Stored|undefined {
  if('channel' in loc){
    const channel=p.channels.find(c=>c.id===loc.channel)
    // External-unit state and physical MIDI ports use explicit host flows.
    if(channel&&!channel.native&&channel.voice!=='native'&&channel.voice!=='midiout')return {channel}
  }else{
    const effect=p.inserts[loc.insert]?.effects[loc.slot]
    if(effect&&!effect.native&&effect.type!=='native'&&effect.type!=='edison')return {effect}
  }
}
function compatible(a:Stored,b:Stored) {
  if('effect' in a)return 'effect' in b&&a.effect.type===b.effect.type
  return 'channel' in b&&generatorId(a.channel)===generatorId(b.channel)&&
    !!a.channel.directWave===!!b.channel.directWave&&!!a.channel.audioClip===!!b.channel.audioClip
}
const weight=(s:Stored)=>'channel' in s?embeddedBytes([s.channel]):
  (s.effect.impulse?.pcm.length??0)+(s.effect.nativeState?.length??0)
const maxRetained=192*1024*1024

// Project snapshots are immutable. Hold just the source object, never the
// arrangement or a duplicate of its media. Bound the manager per workspace.
export class SpareStates {
  private rows=new Map<string|symbol,Stored>()
  private remember(value:Stored) {
    const key=instance(value)
    this.rows.delete(key)
    this.rows.set(key,value)
    let bytes=0,index=0
    for(const [id,row] of [...this.rows].reverse()){
      bytes+=weight(row)
      index++
      if(id!==key&&(bytes>maxRetained||index>32))this.rows.delete(id)
    }
  }
  available(p:Project,loc:WrapperLocation) {
    const current=state(p,loc)
    const saved=current&&this.rows.get(instance(current))
    return current?{ready:!!saved&&compatible(current,saved)}:undefined
  }
  store(p:Project,loc:WrapperLocation) {
    const current=state(p,loc)
    if(current)this.remember(current)
  }
  flip(p:Project,loc:WrapperLocation) {
    const current=state(p,loc)
    const saved=current&&this.rows.get(instance(current))
    if(!current||!saved||!compatible(current,saved))return
    // A/B changes must not push a previously valid small project past
    // the media limit if samples have been added since the state was stored.
    if(weight(saved)>weight(current)){
      const size=embeddedBytes(p.channels)+p.inserts.reduce((sum,t)=>sum+t.effects.reduce((n,row)=>
        n+(row?weight({effect:row})+(row.native?.state?.length??0)+(row.edison?.sample.length??0):0),0),0)
      if(size-weight(current)+weight(saved)>235*1024*1024)return 'Free up embedded media before restoring this state.'
    }
    this.remember(current)
    // Keep this callback pure: React may evaluate a draft more than once.
    return (d:Project)=>{
      const active=state(d,loc)
      if(!active||instance(active)!==instance(current)||!compatible(saved,active))return
      if('effect' in saved&&'effect' in active&&'slot' in loc){
        d.inserts[loc.insert]!.effects[loc.slot]=restoredEffect(active.effect,saved.effect)
      }else if('channel' in saved&&'channel' in active){
        const row=active.channel
        const {id,name,color,icon,rackGroup,zipped,insert,volume,pan,muted,solo,tune,bend,bendRange,
          multiplier,ignoreMasterPitch,misc,keys,midiBank,midiProgram,midiThrough}=row
        const next={...saved.channel,id,name,color,icon,rackGroup,zipped,insert,volume,pan,muted,solo,
          tune,bend,bendRange,multiplier,ignoreMasterPitch,misc,keys,midiBank,midiProgram,midiThrough}
        refreshAudioClips(d,row,next)
        d.channels[d.channels.indexOf(row)]=next
      }
    }
  }
}

export function wrapperParameters(p:Project,loc:WrapperLocation):WrapperParameter[]{
  const c='channel' in loc?p.channels.find(c=>c.id===loc.channel):undefined
  const insert='insert' in loc?loc.insert:c?.insert
  if(insert===undefined)return []
  // Avoid materializing every controller in the insert on each value edit.
  const row=p.inserts[insert]
  if(!row)return []
  const effects='slot' in loc?row.effects.map((fx,i)=>i===loc.slot?fx:null):[]
  const inserts=p.inserts.slice()
  inserts[insert]={...row,effects}
  const view={...p,inserts,channels:c?[c]:[]}
  const rows:WrapperParameter[]=[]
  for(const {name,target,initial} of targets(view,insert)){
    const decoded=decodeTarget(target)
    if(!decoded||('channel' in loc?decoded.kind!=='channel'||decoded.id!==loc.channel:
        decoded.kind!=='effect'||decoded.slot!==loc.slot))continue
    const label=c?name.slice(c.name.length+3):name.split(' · ').slice(2).join(' · ')
    rows.push({name:label||name,target,insert,initial,key:decoded.key})
  }
  return rows
}
