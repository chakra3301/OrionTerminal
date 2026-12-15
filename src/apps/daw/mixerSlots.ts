import { MAX_EFFECT_SLOTS as slotCount } from './slotCount'
import { moveSlot } from './routingGraph'
import { cloneEffect, controls } from './fx'
import { uid, type Effect, type Project } from './model'
import { sidechainSources } from './audioRouting'
import { auxiliary, differenceOutputs } from './mixerReturns'
import { embeddedBytes } from './media'
import { bookSize } from './notebook'
import { maxFile } from './persistence'

export type Location={insert:number;slot:number}
export type ClipboardEffect=Location&{effect:Effect}
export {slotCount}
export function firstGap(rows:(Effect|null)[],from=0){
  if(!Number.isInteger(from)||from<0)return -1
  for(let i=from;i<slotCount;i++)if(!rows[i])return i
  return -1
}

// Reorder the original objects so instance state and comparison buffers
// travel with them. moveSlot also updates automation, MIDI and controllers.
export function orderEffect(d:Project,from:Location,to:number){
  const {insert,slot}=from
  if(!Number.isInteger(slot)||!Number.isInteger(to)||slot===to||to<0||to>=slotCount||!d.inserts[insert]?.effects[slot])return
  const step=to>slot?1:-1
  for(let at=slot;at!==to;at+=step)moveSlot(d,insert,at,insert,at+step)
}
export function insertSlot(d:Project,{insert,slot}:Location){
  const rows=d.inserts[insert]?.effects
  if(!rows||!Number.isInteger(slot)||slot<0)return
  const open=firstGap(rows,slot)
  if(open<0)return
  for(let i=open;i>slot;i--)moveSlot(d,insert,i-1,insert,i)
}
export function deleteSlot(d:Project,{insert,slot}:Location){
  const rows=d.inserts[insert]?.effects
  if(!rows||!Number.isInteger(slot)||slot<0||slot>=rows.length)return
  // Mark the removed effect's targets for cleanup by moving it to the tail.
  for(let i=slot;i<rows.length-1;i++){
    if(rows[i])moveSlot(d,insert,i,insert,i+1)
    else if(rows[i+1])moveSlot(d,insert,i+1,insert,i)
  }
  rows[rows.length-1]=null
}
function payload(fx:Effect){
  return (fx.impulse?.pcm.length??0)+(fx.edison?.sample.length??0)+(fx.edison?.footer?.length??0)+
    (fx.nativeState?.length??0)+(fx.native?.state?.length??0)+(fx.book?bookSize(fx.book)*2:0)+
    (fx.visual?.media.reduce((sum,m)=>sum+(m.data?.length??0),fx.visual.original?.length??0)??0)
}
function room(p:Project,copy:Effect){
  let n=payload(copy)
  if(!n)return true
  n+=embeddedBytes(p.channels)
  for(const ch of p.channels)n+=ch.native?.state?.length??0
  for(const t of p.inserts)for(const fx of t.effects)if(fx)n+=payload(fx)
  return n<maxFile
}
function remap(p:Project,from:ClipboardEffect,to:number){
  const {effect:fx,insert}=from
  const next:Record<string,number>={}
  if(to===insert)return next
  if(fx.native?.sidechain||fx.native?.outputs?.length)
    return 'Disconnect the native sidechain and extra outputs before transferring this effect.'
  const a=p.inserts[insert]!,b=p.inserts[to]!
  if(!fx.params)return next
  const specs=controls(fx.type,fx.amount)
  let inputs:number[][]|undefined
  for(const key of ['sidechain','modBus','carrierBus','sendBus','sendOut','lowOut','midOut','highOut','diff']){
    const param:number|undefined=fx.params[key]
    const spec=specs[key]
    if(param===undefined||!spec||key==='diff'&&fx.type!=='stereoshaper')continue
    const base=key==='sendBus'?0:1
    const ordinal:number=Math.round(param)-base
    if(ordinal<0)continue
    const input=key==='sidechain'||key==='modBus'||key==='carrierBus'
    if(input)inputs??=sidechainSources(p.inserts)
    const before=input?inputs![insert]!:key==='diff'?differenceOutputs(a):auxiliary(a)
    const after=input?inputs![to]!:key==='diff'?differenceOutputs(b):auxiliary(b)
    const source=before[key==='diff'?Math.min(before.length-1,ordinal):ordinal]
    if(source===undefined&&after[ordinal]===undefined)continue
    const position=source===undefined?-1:after.indexOf(source)
    if(position<0||position+base>spec.max)
      return 'Connect the same '+(input?'sidechain inputs':'outputs')+' on the destination track before transferring this effect.'
    next[key]=position+base
  }
  return next
}

// Drops on an occupied slot insert above it without replacing the processor.
// Cross-track moves keep their input and output bus references intact.
export function transferEffect(p:Project,from:ClipboardEffect,to:Location,copy:boolean){
  const row=p.inserts[to.insert]
  if(!row||!Number.isInteger(from.slot)||!Number.isInteger(to.slot)||to.slot<0||to.slot>=slotCount||!p.inserts[from.insert])return 'Choose an available mixer track and slot.'
  if(!copy&&p.inserts[from.insert]!.effects[from.slot]!==from.effect)return 'The source effect changed. Drag it again.'
  if(!copy&&from.insert===to.insert)return (d:Project)=>orderEffect(d,from,to.slot)
  if(firstGap(row.effects,to.slot)<0)return 'There is no free slot at or below this position.'
  if(copy&&!room(p,from.effect))return 'Copying this effect would exceed the project media limit.'
  const patch=remap(p,from,to.insert)
  if(typeof patch==='string')return patch
  const instance=copy&&from.effect.native?uid():undefined
  return (d:Project)=>{
    const effects=d.inserts[to.insert]!.effects
    insertSlot(d,to)
    if(copy){
      const fx=cloneEffect(from.effect)
      if(fx.native&&instance)fx.native.instance=instance
      while(effects.length<=to.slot)effects.push(null)
      effects[to.slot]=fx
    }else moveSlot(d,from.insert,from.slot,to.insert,to.slot)
    const result=effects[to.slot]
    if(result?.params)Object.assign(result.params,patch)
  }
}
