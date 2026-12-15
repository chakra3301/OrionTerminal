import type { Effect, EffectType } from './model'
import { visualControls, visualValue, vizId } from './visualizer'
import { isNoteBook } from './notebook'
import { colorBytes, except, same, type FlChanges, type Field } from './formatsFlLayout'
import { mixerAddress } from './formatsFlAutomation'
import { readEffect, writeEffect } from './formatsFlEffects'

type SlotChange={commands:Map<number,number>;state:boolean;balance:boolean}
const numeric=new Set<EffectType>(['balance','clipper','stereo','eq','compressor','fastlp','filter','fastdist',
  'soundgoodizer','center','chorus','delay','reverb','panomatic','blood','transient','spreader','flangus','stereoshaper','multicomp'])
const viewOf=(b:Uint8Array)=>new DataView(b.buffer,b.byteOffset,b.length)
const different=(a:Uint8Array,b:Uint8Array)=>a.length!==b.length||a.some((v,i)=>b[i]!==v)

// Notebook pages and visualizer layers are variable length. Only accept a complete encoding
// when every original byte can be reconstructed and the new stream
// decodes without losing the requested edits.
function variableEdit(plan:FlChanges,field:Field,name:string,before:Effect,after:Effect,change:SlotChange){
  const visual=before.type==='visualizer'
  if(visual?!except(before,after,['mix','enabled','params','visual']):!isNoteBook(before.type)||!except(before,after,['mix','enabled','params','book']))return false
  // An edited FLP has nowhere to store local movie payloads.
  if(visual&&after.visual?.media.some(m=>!!m.data))return false
  const a=writeEffect(before),b=writeEffect(after)
  if(!a||!b||a.name.toLowerCase()!==name||b.name!==a.name||different(a.state,plan.data(field)))return false
  const decoded=readEffect(name,viewOf(b.state),120)
  if(!decoded||decoded.type!==before.type)return false
  const check=writeEffect(decoded)
  if(!check||different(check.state,b.state))return false
  if(visual){
    for(const [key] of visualControls(after)){
      const value=after.params?.[key]??visualValue(after,key)
      if(value!==(before.params?.[key]??visualValue(before,key)))
        change.commands.set(0x8000+vizId(key),Math.round(value*1000))
    }
  }else if(before.params?.page!==after.params?.page)change.commands.set(0x8000,Math.round(after.params?.page??1))
  plan.replace(field,b.state)
  return true
}

// The exchange writer normalizes versions, resets unknown fields and may
// quantize a control. It must never replace an original plug-in blob. Use
// the delta of two encodings as a mask, after verifying the corresponding
// original numeric words. Older EQ2/Compressor states share a fixed prefix.
function parameterEdit(plan:FlChanges,field:Field,name:string,bpm:number,before:Effect,after:Effect,change:SlotChange) {
  if(!numeric.has(before.type)||!except(before,after,['mix','enabled','params','bands']))return false
  const input=writeEffect(before,bpm),output=writeEffect(after,bpm)
  if(!input||!output||input.name.toLowerCase()!==name||output.name!==input.name)return false
  const a=input.state,b=output.state
  if(a.length!==b.length||a.length>4096)return false
  if(before.type==='center'&&field.size!==8||before.type==='chorus'&&field.size!==52)return false
  const eq=before.type==='eq'
  if(a.length!==field.size&&!eq&&before.type!=='compressor')return false
  const keys=new Set([...Object.keys(before.params??{}),...Object.keys(after.params??{})])
  for(const key of keys){
    const value=after.params?.[key]
    if(value===before.params?.[key])continue
    if(key==='native'||value===undefined||before.params?.[key]===undefined)return false
    const trial=writeEffect({...before,params:{...before.params,[key]:value}},bpm)
    if(!trial||!different(a,trial.state))return false
  }
  if(!same(before.bands,after.bands)&&(!eq||before.bands?.length!==7||after.bands?.length!==7))return false
  const bytes=plan.data(field),result=bytes.slice()
  let changed=0
  const limit=eq?148:before.type==='compressor'?28:a.length
  for(let i=0;i<a.length;i+=4) {
    const end=Math.min(i+4,a.length)
    if(!different(a.subarray(i,end),b.subarray(i,end)))continue
    if(end>limit||end>result.length)return false
    const value=b.subarray(i,end)
    if(change.balance)change.commands.set(0x8000+i/4,viewOf(value).getInt32(0,true))
    else if(different(a.subarray(i,end),bytes.subarray(i,end)))return false
    result.set(value,i)
    changed++
  }
  const decoded=readEffect(name,viewOf(result),bpm)
  if(!changed||decoded?.type!==before.type)return false
  const round=writeEffect(decoded,bpm)
  if(!round||different(round.state.subarray(0,limit),b.subarray(0,limit)))return false
  plan.replace(field,result)
  change.state=true
  return true
}

export class EffectEdits {
  private slots=new Map<number,SlotChange>()
  constructor(private plan:FlChanges,private bpm:number){}
  change(strip:number,slot:number,before:Effect,after:Effect) {
    const {plan}=this,{layout}=plan
    const index=strip*64+slot,fields=layout.slots.get(index)
    const label=fields?.get(201),wrapper=fields?.get(212),state=fields?.get(213)
    if(!label||!wrapper||!state||wrapper.size<8||label.size>256||state.size>512*1024||
      layout.duplicateSlots.has(index)||layout.version<10_000_000||strip>=layout.insertCount-1||strip>=layout.generatedFrom||
      label.start>=wrapper.start||wrapper.start>=state.start){
      plan.block('Effect edits need one known, unambiguous original FL mixer slot.')
      return
    }
    const address=viewOf(plan.data(wrapper))
    const name=new TextDecoder(layout.version<11_005_005?'windows-1252':'utf-16le')
      .decode(plan.data(label)).replace(/\0+$/,'').toLowerCase()
    if(name==='fruity wrapper'){
      plan.block('External wrapper slots keep their original plug-in state. Use score exchange for changes to a substitute effect.')
      return
    }
    const raw=readEffect(name,viewOf(plan.data(state)),this.bpm)
    if((after.type==='pitcher'||after.type==='grossbeat')&&(after.params?.midiPort??-1)>=0){
      plan.block('Save the internal mixer MIDI port in an Orion project or turn it off before editing this FLP.')
      return
    }
    if(raw?.type!==before.type||address.getUint32(0,true)!==strip||address.getUint32(4,true)!==slot){
      plan.block('Effect slots must still match their original insert, position and native plug-in.')
      return
    }
    if(before.name!==after.name||before.color!==after.color){
      const alias=fields!.get(203),tint=fields!.get(128)
      if([alias,tint].some(f=>f&&(f.start<=wrapper.start||f.start>=state.start))){
        plan.block('Mixer slot labels require an unambiguous wrapper.')
        return
      }
      if(before.name!==after.name){
        if(after.name){
          const bytes=plan.text(after.name,160)
          if(bytes){
            if(alias)plan.replace(alias,bytes)
            else plan.add(wrapper,203,bytes)
          }
        }else if(alias)plan.remove(alias)
      }
      if(before.color!==after.color){
        if(!tint)plan.block('This legacy slot has no editable color field.')
        else{
          const value=after.color?colorBytes(after.color):0x565148
          const flags=viewOf(plan.data(tint)).getUint32(0,true)&0xff000000
          plan.numeric(tint,flags|value)
        }
      }
      plan.support('Mixer slot names and colors')
      after={...after,name:before.name,color:before.color}
      if(same(before,after))return
    }
    const change:SlotChange={commands:new Map(),state:false,balance:before.type==='balance'}
    if(before.enabled!==after.enabled)change.commands.set(0x1f00,Number(after.enabled))
    if(before.mix!==after.mix) {
      if(!(raw.mix>0)||after.mix>raw.mix)plan.block('The native effect blend limits this slot mix.')
      else change.commands.set(0x1f01,Math.round(12800*after.mix/raw.mix))
    }
    if(change.commands.size)plan.support('Effect mix and bypass')
    if(!except(before,after,['mix','enabled'])){
      if(variableEdit(plan,state,name,before,after,change))plan.support(before.type==='visualizer'?'Visualizer layers':'Notebook pages')
      else if(parameterEdit(plan,state,name,this.bpm,before,after,change))plan.support('Effect parameters')
      else plan.block('Effect slots can only update parameters isolated from the original plug-in state.')
    }
    this.slots.set(index,change)
  }
  apply() {
    if(!this.slots.size)return
    const {plan}=this
    for(const id of [225,216]){
      const field=plan.layout.globals.get(id)
      if(!field)continue
      if(field.size%12||plan.layout.duplicateGlobals.has(id)){
        plan.block('Ambiguous mixer controls prevent editing effects.')
        return
      }
      const data=viewOf(plan.data(field)),seen=new Set<number>()
      for(let i=0;i<data.byteLength;i+=12) {
        if(data.getUint32(i,true))continue
        const param=data.getUint16(i+4,true),address=data.getUint16(i+6,true)
        const strip=mixerAddress(address&0xffc0)
        if(strip<0)continue
        const slot=strip*64+(address&63),edit=this.slots.get(slot)
        if(!edit)continue
        const value=edit.commands.get(param)
        if(value===undefined){
          if(edit.state&&param>=0x8000&&!edit.balance)
            plan.block('The original effect has separate song-start parameters that cannot be updated safely.')
          continue
        }
        const key=slot*65536+param
        if(seen.has(key))plan.block('This mixer parameter has duplicate source controls.')
        seen.add(key)
        plan.edit(field).setInt32(i+8,value,true)
      }
      if(id===225)for(const [slot,edit] of this.slots)for(const param of edit.commands.keys())
        if(param<0x8000&&!seen.has(slot*65536+param))plan.block('The source is missing an effect mix or bypass control.')
    }
    if(!plan.layout.globals.has(225)&&[...this.slots.values()].some(s=>s.commands.has(0x1f00)||s.commands.has(0x1f01)))
      plan.block('The source has no original mixer control table.')
  }
}
