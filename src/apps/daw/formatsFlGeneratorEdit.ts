import { except, same, type FlChanges } from './formatsFlLayout'
import { editNativeHarmonic } from './formatsHarmonicEdit'
import { maxHarmonicState } from './harmonicParams'
import { patchSytrus } from './formatsSytrusEdit'
import { presetBindings } from './formatsFlPresetControls'
import { readOsc3, writeOsc3 } from './formatsOsc3'
import type { Channel, Osc3Settings } from './model'

const view=(b:Uint8Array)=>new DataView(b.buffer,b.byteOffset,b.length)

// A modern 3x Osc can carry sampler state after the flags. Never serialize
// the whole instrument or infer a missing field from a more recent version.
function oscillators(bytes:Uint8Array,a:Osc3Settings,b:Osc3Settings) {
  const data=view(bytes)
  if(!same(a,readOsc3(data,0)))return
  const rev=data.getUint32(0,true)
  const prior=view(writeOsc3(a)),next=view(writeOsc3(b))
  const out=bytes.slice(),edited=view(out)
  for(let i=0;i<21;i++){
    const at=4+i*4
    const value=next.getInt32(at,true)
    if(value===prior.getInt32(at,true))continue
    if(i===20&&rev<12||data.getInt32(at,true)!==prior.getInt32(at,true))return
    edited.setInt32(at,value,true)
  }
  for(let i=0;i<4;i++) {
    const at=(rev>=12?88:84)+i
    if(prior.getUint8(88+i)===next.getUint8(88+i))continue
    if(rev<11||bytes[at]!==prior.getUint8(88+i))return
    out[at]=next.getUint8(88+i)
  }
  if(a.highQuality!==b.highQuality){
    if(rev<13||b.highQuality===undefined||bytes[92]!==Number(a.highQuality))return
    out[92]=Number(b.highQuality)
  }
  const decoded=readOsc3(edited,0)
  if(!decoded||b.am!==decoded.am||Math.abs(b.phaseRandom-decoded.phaseRandom)>1/128)return
  for(const [i,osc] of b.oscillators.entries()){
    const n=decoded.oscillators[i]!
    if(!same(osc.points,a.oscillators[i]?.points)||n.wave!==osc.wave||n.invert!==osc.invert||Math.abs(n.level-osc.level)>1/128||
      Math.abs(n.pan-osc.pan)>1/128||Math.abs(n.phase-osc.phase)>180/128||Math.abs(n.detune-osc.detune)>.5||
      Math.abs(n.coarse-osc.coarse)>.5||Math.abs(n.fine-osc.fine)>.5)return
  }
  return out
}

const numeric=['flex','mini','piano','gms','classic','percussion','ogun'] as const
type Patch=typeof numeric[number]
type ArrayPatch={values:number[]}
function values(a:Channel,b:Channel,key:Patch) {
  const before=a[key],after=b[key]
  if(!before||!after)return
  if(Array.isArray(before)||Array.isArray(after)){
    if(Array.isArray(before)&&Array.isArray(after))return [before,after] as const
    return
  }
  if(except<ArrayPatch>(before,after,['values']))return [before.values,after.values] as const
}

// Refuse a project-wide edit if an unsupported knob changed alongside a
// supported one. Preset extraction is more permissive because its user
// explicitly selects the subset of controls to transfer.
export function editGenerator(plan:FlChanges,before:Channel,after:Channel,editable:(keyof Channel)[]) {
  const layout=plan.layout,fields=layout.generators.get(before.id)
  const number=layout.numbers.get(before.id)
  const label=fields?.get(201),state=fields?.get(213),wrapper=fields?.get(212)
  if(number===undefined||layout.duplicateChannels.has(number)||layout.ambiguous.has(before.id)||
    !label||!state||!wrapper||label.size>256||label.start>=wrapper.start||wrapper.start>=state.start||
    state.size>(before.additive?.origin?maxHarmonicState:1024*1024)||layout.version<10_000_000)return false
  const name=new TextDecoder(layout.version<11_005_005?'windows-1252':'utf-16le')
    .decode(plan.data(label)).replace(/\0+$/,'')
  const bytes=plan.data(state)
  let out:Uint8Array|undefined,compressed=false
  if(before.osc3&&after.osc3&&/^3x Osc$/i.test(name)&&except(before,after,[...editable,'osc3'])){
    out=oscillators(bytes,before.osc3,after.osc3)
  } else if(before.additive?.origin&&after.additive&&except(before,after,[...editable,'additive'])){
    out=editNativeHarmonic(bytes,before.additive,after.additive,name)
  } else if(/^Sytrus$/i.test(name)&&before.fm?.origin&&after.fm&&
    same(before.fm.origin,after.fm.origin)&&except(before,after,[...editable,'fm','modX','modY'])){
    out=patchSytrus(bytes,before.fm.origin.bpm,after.fm,{strict:true,x:after.modX,y:after.modY})
    compressed=true
  } else {
    const key=numeric.find(k=>before[k]&&after[k]&&!same(before[k],after[k]))
    if(!key||!except(before,after,[...editable,key]))return false
    const pair=values(before,after,key)
    if(!pair||pair[0].length!==pair[1].length)return false
    const binding=presetBindings(name,bytes)
    const a=binding.channel?.(before),b=binding.channel?.(after)
    if(!a||!b||!a.length)return false
    const indices=new Set(binding.indices)
    if(pair[0].some((v,i)=>v!==pair[1][i]&&!indices.has(i)))return false
    const positions=binding.controls.map((control,i)=>{
      if(a[i]===b[i])return control.value
      if(a[i]===undefined||Math.abs(a[i]!-control.value)>1e-5)return NaN
      return b[i]!
    })
    if(!positions.every(v=>v>=0&&v<=1))return false
    out=binding.patch(positions)
    compressed=binding.compressed
  }
  if(!out||out.length===bytes.length&&out.every((v,i)=>v===bytes[i]))return false
  plan.replace(state,out)
  plan.generatorEdits.add(number)
  plan.support(compressed?'Generator controls (recompressed)':'Generator controls')
  return true
}
