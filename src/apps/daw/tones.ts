import { envelopeMaps, envelopePreset, keyMaps, keyboardPreset } from './noteControlPresets'
import { grainPresets, grainPreset } from './granular'
import { defaultTraveller, scratchPreset, scratchPresets } from './traveller'
import { bassPreset, bassPresets, defaultTransistor } from './transistor'
import { gmsPreset, gmsPresets } from './gmsPresets'
import { cloneFm } from './fm'
import { fmPresets, presetKey, userPresets } from './fmPresets'
import { cloneOsc3, osc3Presets } from './synth'
import { cloneAdditive } from './additive'
import { customHarmonics, harmonicKey, harmonicPresets } from './additivePresets'
import { miniFactory, miniPresetKey, miniPresets } from './miniPresets'
import { cloneEffect, presets } from './fx'
import { effects } from './effectNames'
import { makeChannel, type Channel, type Effect, type EffectType, type Voice } from './model'

export type Tone={
  kind:'tone'; id:string; name:string; instrument:string; user:boolean; voice:Voice
  patch:()=>Partial<Channel>
}
export type Setting={
  kind:'setting'; id:string; name:string; instrument:string; type:EffectType
  patch:()=>Effect
}
export type Sound=Tone|Setting
export const soundTransfer='application/x-orion-sound'

function tone(voice:Voice,instrument:string,name:string,patch:Tone['patch'],user=false):Tone {
  return {kind:'tone',id:[user?'user':'tone',instrument==='Granulizer'?'granular':voice,name].join('.'),voice,instrument,name,user,patch}
}

export const factoryTones:Tone[]=[
  ...keyMaps.map((name,index)=>tone('keyctrl','Keyboard Controller',name,()=>({controller:keyboardPreset(index)}))),
  ...envelopeMaps.map((name,index)=>tone('envctrl','Envelope Controller',name,()=>({controller:envelopePreset(index)}))),
  ...grainPresets.map((name,index)=>tone('sample','Granulizer',name,()=>({granular:grainPreset(index),attack:0,release:.01}))),
  ...scratchPresets.map((name,index)=>tone('sample','Wave Traveller',name,()=>{
    const traveller=defaultTraveller()
    traveller.keys[60]=scratchPreset(index)
    return {traveller,attack:0,release:.001}
  })),
  ...bassPresets.map((name,index)=>tone('transistor','Transistor Bass',name,()=>{
    const transistor=defaultTransistor()
    transistor.tones[transistor.selected]=bassPreset(index)
    return {transistor}
  })),
  ...gmsPresets.map((name,index)=>tone('gms','GMS',name,()=>({gms:gmsPreset(index)}))),
  ...Object.entries(osc3Presets).map(([name,s])=>tone('osc3','Three Oscillator',name,()=>({osc3:cloneOsc3(s)}))),
  ...Object.entries(fmPresets).map(([name,s])=>tone('fm','FM Operator',name,()=>({fm:cloneFm(s)}))),
  ...miniFactory.map(({name,values})=>tone('mini','MiniSynth',name,()=>({mini:values.slice()}))),
  ...harmonicPresets.map(({name,settings})=>tone('additive','Harmonic',name,()=>({additive:cloneAdditive(settings)}))),
]
export const mixerPresets:Setting[]=(Object.keys(effects) as EffectType[]).flatMap(type=>
  presets(type).map(({name,...settings}):Setting=>({
    kind:'setting',id:'setting.'+type+'.'+name,name,type,instrument:effects[type],
    patch:()=>cloneEffect({...settings,type,enabled:true,amount:type==='eq'?.5:.45}),
  })))
export const userPresetEvent='orion:daw-presets'

export function userTones(read=(key:string)=>localStorage.getItem(key)):Tone[] {
  try {
    return [
      ...userPresets(read(presetKey)).map(({name,patch})=>tone('fm','FM Operator',name,()=>({fm:cloneFm(patch)}),true)),
      ...miniPresets(read(miniPresetKey)).map(({name,values})=>tone('mini','MiniSynth',name,()=>({mini:values.slice()}),true)),
      ...customHarmonics(read(harmonicKey)).map(({name,settings})=>tone('additive','Harmonic',name,()=>({additive:cloneAdditive(settings)}),true)),
    ]
  } catch {return []}
}

export function auditionTone(item:Tone) {
  return Object.assign(makeChannel(item.voice,item.name,0),item.patch())
}

export function soundById(id:string) {
  return (id.startsWith('user.')?userTones():id.startsWith('setting.')?mixerPresets:factoryTones).find(item=>item.id===id)
}
