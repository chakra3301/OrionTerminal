// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { FLWriter, writeSlot } from './formatsFlWriter'
import { writeEffect } from './formatsFlEffects'
import { exportMixerTrack, importMixerTrack } from './formatsMixerTrack'
import { defaultBands } from './insertEq'
import { emptyProject, makeInsert } from './model'
import { makeMixerPreset, parseMixerPreset, planMixerLoad, readMixerPreset } from './mixerState'
import { addChannel, change, startHistory, travel } from './project'
import { parseProject } from './persistence'
import { enableNativeFx, nativeFxEnabled } from './unitNative'

function fixture(){
  const t=makeInsert(1)
  Object.assign(t,{name:'Sub bass',color:'#d3799f',icon:14,eq:defaultBands(),invert:true,swap:true,
    bypass:true,muted:true,volume:.75,pan:-.5,separation:.25,latency:11.25,route:6,group:'Bass'})
  t.effects[0]={type:'balance',enabled:true,mix:.4,amount:.5,params:{volume:.75,pan:-.25}}
  t.effects[8]={type:'eq',enabled:false,mix:.375,amount:.5}
  t.eq![0]!.gain=1.25
  return t
}
describe('Mixer track state',()=>{
  it('retains all slots, fader, appearance and EQ, while removing source routing and mute status',()=>{
    const t=fixture(),initial=structuredClone(t)
    const data=makeMixerPreset('Bass chain',t)
    const {state}=parseMixerPreset(JSON.stringify(data))
    expect(state).toEqual({...initial,muted:false,route:undefined,group:undefined})
    state.effects[0]!.params!.volume=.1
    state.eq![0]!.gain=-6
    expect(t).toEqual(initial)
    expect(data.state.eq![0]!.gain).toBe(1.25)
  })
  it('applies independently to multiple tracks as a single undoable edit, clearing incompatible automation',()=>{
    const p=emptyProject()
    addChannel(p,'kick','Kick')
    p.inserts[1]!.effects[0]={type:'reverb',enabled:true,amount:.5,mix:1}
    p.inserts[1]!.sends=[{insert:5,amount:.5}]
    p.inserts[1]!.dock='left'
    p.inserts[1]!.muted=true
    p.automation=[{id:'x',insert:1,target:'fx:0:reverb:mix',points:[{step:0,value:.4}]},
      {id:'y',insert:1,target:'volume',points:[{step:0,value:.3}]}]
    const original=structuredClone(parseProject(p))
    const preset=makeMixerPreset('Bass',fixture())
    const h=change(startHistory(p),planMixerLoad(p,[1,2],preset,{strip:false,appearance:false}))
    const result=parseProject(h.current)
    expect(result.automation.map(a=>a.id)).toEqual(['y'])
    expect(result.inserts[1]).toEqual({...original.inserts[1],effects:preset.state.effects})
    expect(result.inserts[1]!.effects[0]).not.toBe(result.inserts[2]!.effects[0])
    expect(result.inserts[1]!.effects[0]).not.toBe(preset.state.effects[0])
    expect(travel(h,false).current).toEqual(original)
    const full=change(h,planMixerLoad(result,[1],preset,{strip:true,appearance:true}))
    expect(full.current.inserts[1]).toMatchObject({name:'Sub bass',pan:-.5,muted:true,dock:'left',bypass:true})
    expect(()=>planMixerLoad(p,[1000],preset,{strip:true,appearance:true})).toThrow()
  })
  it('never inherits approvals or native buses from files, including repeated imports',()=>{
    const p=emptyProject(),t=fixture()
    addChannel(p,'kick','Kick')
    const native={id:'v3:'+'ab'.repeat(32),name:'Space',params:[],instance:'test-instance',
      sidechain:{bus:1,insert:1},outputs:[{bus:1,insert:6}]}
    enableNativeFx(native)
    t.effects[3]={type:'native',enabled:true,amount:.2,mix:1,native}
    const preset=makeMixerPreset('Native',t)
    expect(preset.state.effects[3]!.native!.sidechain).toBeUndefined()
    expect(preset.state.effects[3]!.native!.outputs).toBeUndefined()
    preset.state.effects[3]!.native!.instance='test-instance'
    const data=readMixerPreset(new TextEncoder().encode(JSON.stringify(preset)),'Mix.orionmix',120)!
    const h=change(startHistory(p),planMixerLoad(p,[1,3],data,{strip:false,appearance:false}))
    const a=parseProject(h.current).inserts[1]!.effects[3]!.native!
    const b=h.current.inserts[3]!.effects[3]!.native!
    expect(a.instance).not.toEqual(b.instance)
    expect(nativeFxEnabled(a)).toBe(false)
    expect(nativeFxEnabled(b)).toBe(false)
    expect(()=>exportMixerTrack(t)).toThrow(/Slot 4/)
  })
  it('keeps a sparse slot 25 and can still open a ten-slot mix preset',()=>{
    const t=fixture()
    t.effects[24]={...t.effects[0]!,name:'End',mix:.125}
    const data=makeMixerPreset('Bass',t)
    const next=parseMixerPreset(JSON.stringify(data))
    expect(next.state.effects[24]).toMatchObject({name:'End',mix:.125})
    data.state.effects.length=10
    expect(parseMixerPreset(JSON.stringify(data)).state.effects[8]?.type).toBe('eq')
  })
  it('rejects malformed, unknown or out-of-bounds controls before applying anything',()=>{
    const data=makeMixerPreset('Bass',fixture())
    const read=(v:unknown)=>parseMixerPreset(JSON.stringify(v))
    expect(()=>read(null)).toThrow()
    expect(()=>read({...data,version:5})).toThrow()
    expect(()=>read({...data,state:{...data.state,volume:4}})).toThrow()
    expect(()=>read({...data,state:{...data.state,effects:[{...data.state.effects[0],type:'__proto__'}]}})).toThrow()
    expect(()=>read({...data,state:{...data.state,effects:Array(26).fill(null)}})).toThrow()
    expect(()=>read({...data,state:{...data.state,effects:[{...data.state.effects[0],type:'native'}]}})).toThrow()
  })
})
describe('FST mixer tracks',()=>{
  it('round-trips packed controls including disabled slot, EQ and blend positions',()=>{
    const t=fixture()
    const bytes=exportMixerTrack(t)
    expect(bytes[8]).toBe(64)
    expect(bytes[12]).toBe(96)
    const row=readMixerPreset(bytes,'Example.fst',135)!.state
    expect(row).toMatchObject({name:t.name,color:t.color,icon:14,volume:.75,pan:-.5,separation:.25,latency:11.25,invert:true,swap:true,bypass:true})
    expect(row.effects[0]).toMatchObject({type:'balance',mix:.4,enabled:true})
    expect(row.effects[8]).toMatchObject({type:'eq',mix:.375,enabled:false})
    expect(row.eq![0]!.gain).toBe(1.25)
    expect(row.eq![0]!.frequency).toBeCloseTo(90,1)
    expect(row.eq![0]!.width).toBeCloseTo(t.eq![0]!.width)
    expect(row.effects.filter(Boolean)).toHaveLength(2)
    expect(importMixerTrack(new FLWriter().finish(48,1))).toBeUndefined()
    expect(()=>importMixerTrack(bytes.slice(0,-6))).toThrow()
  })
  it('remaps pre-6 slot wrappers and 128-based mixer controls independent of source bus',()=>{
    const out=new FLWriter()
    writeSlot(out,writeEffect(fixture().effects[0]!)!,65,2)
    writeSlot(out,{name:'Missing FX',state:new Uint8Array(1)},65,5)
    out.blob(225,new Uint8Array(Int32Array.from([0,0x30421f01,64,0,0x30401f60,96,0,0x30401f61,-32,0,0x30401f70,120]).buffer))
    const {state,warnings}=importMixerTrack(out.finish(64,4))!
    expect(state.effects[2]).toMatchObject({mix:.5,type:'balance'})
    expect(state.volume).toBe(.75)
    expect(state.pan).toBe(-.5)
    expect(state.eq![0]!.gain).toBe(1.2)
    expect(warnings.join(' ')).toContain('Skipped slots 6.')
  })
  it('does not silently replace a chain with an unsupported generator or routing preset',()=>{
    const out=new FLWriter()
    writeSlot(out,{name:'Unavailable',state:new Uint8Array(4)},1,0)
    expect(()=>importMixerTrack(out.finish(64,1))).toThrow(/no supported effects/)
    expect(()=>importMixerTrack(new FLWriter().finish(64,1))).toThrow(/Empty/)
  })
})
