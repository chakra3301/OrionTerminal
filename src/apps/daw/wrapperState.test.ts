import { describe, expect, it } from 'vitest'
import { generatorId, SpareStates, wrapperParameters } from './wrapperState'
import { effectChoices } from './wrapperTools'
import { activeTarget, level, normalized } from './automation'
import { plugins } from './catalog'
import { change, cloneProject, startHistory, addChannel, effects, travel, synths, kits } from './project'
import { emptyProject, makeChannel, type EffectType, type Project } from './model'
import { exportFst, exportMixerPreset } from './formats'
import { preparePresets } from './presets'
import { defaultMini } from './mini'
import { moveSlot } from './routingGraph'
import { makeMixerPreset, planMixerLoad } from './mixerState'
import { moveBuses } from './mixerMove'

describe('Per-instance plugin state',()=>{
  it('retains channel identity, routing and active mix while alternating two sounds',()=>{
    const p=emptyProject(),spare=new SpareStates()
    const c=addChannel(p,'mini','Solo lead')
    c.mini=defaultMini.slice()
    c.mini[0]=.2
    const target={channel:c.id}
    spare.store(p,target)
    const changed=change(startHistory(p),d=>{
      const row=d.channels[0]!
      Object.assign(row,{name:'Keep',insert:6,rackGroup:'Leads',muted:true,volume:.12,pan:-.5,midiThrough:true})
      row.mini![0]=.91
    })
    const swap=spare.flip(changed.current,target)
    if(typeof swap!=='function')throw Error('missing spare')
    const first=change(changed,swap)
    expect(first.current.channels[0]).toMatchObject({name:'Keep',insert:6,rackGroup:'Leads',muted:true,volume:.12,pan:-.5,midiThrough:true})
    expect(first.current.channels[0]!.mini![0]).toBe(.2)
    expect(travel(first,false).current.channels[0]!.mini![0]).toBe(.91)
    const back=spare.flip(first.current,target)
    if(typeof back!=='function')throw Error('missing swap')
    const second=change(first,back)
    expect(second.current.channels[0]!.mini![0]).toBe(.91)
    expect(c.mini[0]).toBe(.2)
    expect(spare.available(p,{channel:'other'})).toBeUndefined()
    expect(spare.available(change(first,d=>{d.channels[0]!.voice='osc3'}).current,target)?.ready).toBe(false)
  })
  it('excludes external devices, protects slot wet and bypass, and requires a matching plugin',()=>{
    const p=emptyProject(),spare=new SpareStates(),loc={insert:3,slot:2}
    const bus=p.inserts[3]!
    bus.effects[2]={type:'eq',mix:.8,enabled:true,amount:.45,params:{trim:2}}
    spare.store(p,loc)
    const before=change(startHistory(p),d=>{
      const fx=d.inserts[3]!.effects[2]!
      fx.params!.trim=4;fx.enabled=false;fx.mix=.1
    })
    const swap=spare.flip(before.current,loc)
    if(typeof swap!=='function')throw Error('missing spare')
    expect(change(before,swap).current.inserts[3]!.effects[2]).toMatchObject({mix:.1,enabled:false,params:{trim:2}})
    const other=change(before,d=>{d.inserts[3]!.effects[2]!.type='drive'})
    expect(spare.flip(other.current,loc)).toBeUndefined()
    bus.effects[2]={type:'native',mix:1,enabled:false,amount:.5}
    expect(spare.available(p,loc)).toBeUndefined()
    for(const kind of ['native','midiout'] as const){
      const c=addChannel(p,kind,kind)
      expect(spare.available(p,{channel:c.id})).toBeUndefined()
    }
  })
  it('keeps different A/B spares attached to duplicate effects across slot and insert moves, undo and redo',()=>{
    const p=emptyProject(),spare=new SpareStates()
    const initial={insert:1,slot:0},copy={insert:2,slot:0},moved={insert:2,slot:1}
    p.inserts[1]!.effects[0]={type:'eq',amount:.25,mix:1,enabled:true}
    spare.store(p,initial)
    const h=change(startHistory(p),planMixerLoad(p,[2],makeMixerPreset('Lead',p.inserts[1]!),{strip:true,appearance:false}))
    expect(spare.available(h.current,copy)?.ready).toBe(false)
    const distinct=change(h,d=>{d.inserts[2]!.effects[0]!.amount=.8})
    spare.store(distinct.current,copy)
    const before=change(distinct,d=>{
      d.inserts[1]!.effects[0]!.amount=.4
      d.inserts[2]!.effects[0]!.amount=.6
    })
    const routed=change(before,d=>{
      expect(moveSlot(d,1,0,2,1)).toBe(true)
      expect(moveSlot(d,2,1,2,0)).toBe(true)
    })
    const action=spare.flip(routed.current,copy)
    if(typeof action!=='function')throw Error('missing original')
    const a=change(routed,action)
    expect(a.current.inserts[2]!.effects[0]?.amount).toBe(.25)
    const b=spare.flip(a.current,moved)
    if(typeof b!=='function')throw Error('missing duplicate')
    const both=change(a,b)
    expect(both.current.inserts[2]!.effects[1]?.amount).toBe(.8)
    const undo=travel(travel(travel(both,false),false),false)
    expect(undo.current).toBe(before.current)
    expect(spare.available(undo.current,initial)?.ready).toBe(true)
    const redo=travel(travel(travel(undo,true),true),true)
    const restored=spare.flip(redo.current,moved)
    if(typeof restored!=='function')throw Error('missing comparison')
    const back=change(redo,restored)
    expect(back.current.inserts[2]!.effects[1]?.amount).toBe(.6)
    const fresh=change(back,d=>{d.inserts[2]!.effects[1]={...d.inserts[2]!.effects[1]!}})
    expect(spare.available(fresh.current,moved)?.ready).toBe(false)
    expect(spare.available(travel(fresh,false).current,moved)?.ready).toBe(true)
    expect(spare.available(cloneProject(back.current),moved)?.ready).toBe(false)
    expect(spare.available(structuredClone(back.current),moved)?.ready).toBe(false)
    expect(Object.getOwnPropertySymbols(back.current.inserts[2]!.effects[1]!)).toEqual([])
  })
  it('retains the current routing indices when a spare moves with a complete mixer track',()=>{
    const p=emptyProject(),spare=new SpareStates(),row=p.inserts[5]!
    row.sends=[{insert:1,amount:0},{insert:2,amount:0}]
    row.effects[0]={type:'splitter',amount:.22,mix:1,enabled:true,params:{lowOut:1,midOut:2,highOut:0}}
    const before=change(startHistory(p),d=>{d.inserts[5]!.effects[0]!.amount=.3})
    spare.store(before.current,{insert:5,slot:0})
    expect(spare.available(travel(before,false).current,{insert:5,slot:0})?.ready).toBe(true)
    const moved=moveBuses(before.current.inserts,[1,5],1)
    if(!moved||typeof moved==='string')throw Error('missing move')
    const edited=change(before,d=>{
      moved.apply(d)
      d.inserts[6]!.effects[0]!.amount=.6
      d.inserts[6]!.effects[0]!.enabled=false
    })
    const action=spare.flip(edited.current,{insert:6,slot:0})
    if(typeof action!=='function')throw Error('missing comparison')
    expect(change(edited,action).current.inserts[6]!.effects[0]).toMatchObject({
      amount:.3,enabled:false,params:{lowOut:2,midOut:1,highOut:0}
    })
  })
  it('keeps the previous state for comparison when loading an effect preset into the same plugin',async()=>{
    const p=emptyProject(),spare=new SpareStates(),loc={insert:1,slot:0}
    p.inserts[1]!.effects[0]={type:'fastdist',amount:.45,mix:1,enabled:true,params:{pre:111}}
    spare.store(p,loc)
    const bytes=exportMixerPreset({type:'fastdist',amount:.25,mix:1,enabled:true,params:{pre:160,threshold:7,mode:1,blend:71,post:110}})
    const input={name:'Distortion.fst',size:bytes.length,arrayBuffer:async()=>Uint8Array.from(bytes).buffer} as File
    const {apply}=await preparePresets([input],p,1,new AbortController().signal,undefined,0)
    const loaded=change(startHistory(p),apply)
    expect(loaded.current.inserts[1]!.effects[0]?.params?.pre).toBe(160)
    const action=spare.flip(loaded.current,loc)
    if(typeof action!=='function')throw Error('missing spare')
    expect(change(loaded,action).current.inserts[1]!.effects[0]?.params?.pre).toBe(111)
  })
  it('drops oldest states first',()=>{
    const p=emptyProject(),spare=new SpareStates()
    for(let i=0;i<33;i++)spare.store(p,{channel:addChannel(p,'keys','Keys').id})
    expect(spare.available(p,{channel:p.channels[0]!.id})?.ready).toBe(false)
    expect(spare.available(p,{channel:p.channels[1]!.id})?.ready).toBe(true)
    expect(spare.available(p,{channel:p.channels[32]!.id})?.ready).toBe(true)
  })
  it('applies a generator file to this channel without changing fader, mixer or rack group',async()=>{
    const orig=emptyProject(),source=addChannel(orig,'mini','Mini')
    source.mini=defaultMini.slice()
    const bytes=exportFst(orig,source.id)
    const p=emptyProject(),c=addChannel(p,'keys','Solo')
    c.rackGroup='Leads'; c.muted=true;c.volume=.12;c.midiThrough=true
    const input={name:'Tone.fst',size:bytes.length,arrayBuffer:async()=>Uint8Array.from(bytes).buffer} as File
    const {apply}=await preparePresets([input],p,0,new AbortController().signal,c.id,undefined,true)
    const d=change(startHistory(p),apply).current
    expect(d.channels[0]).toMatchObject({id:c.id,name:'Solo',rackGroup:'Leads',muted:true,volume:.12,voice:'mini',midiThrough:true,insert:c.insert})
    expect(p.channels[0]!.voice).toBe('keys')
  })
})
describe('Plugin wrapper commands',()=>{
  it('keeps all registered effects visible with an optional native entry and direct favorites',()=>{
    const all=plugins(true).filter(e=>e.group==='Effects')
    expect(all.map(i=>i.fx).sort()).toEqual(Object.keys(effects).sort())
    expect(all.filter(i=>i.category==='Other')).toEqual([])
    const selected:EffectType[]=[]
    const menu=effectChoices(false,['eq'],'eq',fx=>selected.push(fx))
    expect(menu[0]).toMatchObject({text:'Parametric EQ',checked:true})
    menu[0]?.run?.()
    expect(selected).toEqual(['eq'])
    expect(menu.flatMap(row=>row?.children??[])).toHaveLength(all.length-1)
  })
  it('lists only published destinations, including all current voice and effect families',()=>{
    const p:Project=emptyProject()
    p.channels.push(makeChannel('keys','Test · Shared',0))
    for(const [voice,name] of [...synths,...kits]){
      const c=makeChannel(voice,name,0)
      expect(generatorId(c)).toBe(voice)
      p.channels[1]=c
      const rows=wrapperParameters(p,{channel:c.id})
      expect(rows.length,voice).toBeGreaterThan(4)
      expect(rows.every(r=>r.target.startsWith('ch:'+c.id+':')&&activeTarget(p,r)&&r.name&&Number.isFinite(r.initial)),voice).toBe(true)
    }
    for(const type of Object.keys(effects) as EffectType[]){
      p.inserts[0]!.effects[4]={type,mix:.8,enabled:true,amount:.45}
      const rows=wrapperParameters(p,{insert:0,slot:4})
      expect(rows.length,type).toBeGreaterThanOrEqual(2)
      expect(rows.every(r=>r.target.startsWith('fx:4:'+type+':')&&activeTarget(p,r)&&r.name&&Number.isFinite(r.initial)&&Number.isFinite(normalized(r.target,level(r.target,.5)))),type).toBe(true)
    }
  })
})
