// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { emptyProject, type Project } from './model'
import { addChannel, change, startHistory, travel } from './project'
import { parseProject } from './persistence'
import { addSidechain } from './audioRouting'
import { initialSlots, pendingSlots, visibleSlots } from './mixerSlotCount'
import { usedTargets } from './editorsEvents'
import { effectInstance } from './wrapperInstance'
import { enableNativeFx, nativeFxEnabled } from './unitNative'
import { deleteSlot, firstGap, insertSlot, orderEffect, transferEffect } from './mixerSlots'
import { exportMixerTrack, importMixerTrack } from './formatsMixerTrack'

const a={insert:1,slot:0}
function project(){
  const p=emptyProject()
  addChannel(p,'kick','Kick')
  const fx=p.inserts[1]!.effects
  fx[0]={type:'balance',name:'音幅',color:'#a2ed83',enabled:true,amount:.5,mix:.4,params:{volume:.75,pan:-.25}}
  fx[1]={type:'reverb',enabled:true,mix:.7,amount:.25}
  fx[3]={type:'chorus',enabled:true,mix:.35,amount:.7}
  p.automation=[{id:'a',insert:1,target:'fx:0:balance:mix',points:[{step:0,value:.5}]},
    {id:'b',insert:1,target:'fx:1:reverb:mix',points:[{step:0,value:.5}]}]
  p.patterns[0]!.events=[{id:'c',insert:1,target:'fx:3:chorus:mix',points:[{step:0,value:.5}]}]
  return p
}
function move(p:Project,to:{insert:number;slot:number},copy=false){
  const plan=transferEffect(p,{...a,effect:p.inserts[1]!.effects[0]!},to,copy)
  if(typeof plan==='string')throw new Error(plan)
  return change(startHistory(p),plan)
}
describe('Mixer slot editing',()=>{
  it('inserts and deletes slots without moving the effects past the first gap during insertion',()=>{
    const p=project(),h=change(startHistory(p),d=>insertSlot(d,a))
    expect(h.current.automation.map(t=>t.target)).toEqual(['fx:1:balance:mix','fx:2:reverb:mix'])
    expect(h.current.patterns[0]!.events![0]!.target).toBe('fx:3:chorus:mix')
    expect(h.current.inserts[1]!.effects[0]).toBeNull()
    const deleted=change(h,d=>deleteSlot(d,a)).current
    expect(deleted.automation).toEqual(p.automation)
    expect(deleted.inserts[1]!.effects[2]?.type).toBe('chorus')
    expect(deleted.patterns[0]!.events![0]!.target).toBe('fx:2:chorus:mix')
    const after=change(h,d=>deleteSlot(d,{...a,slot:1}))
    expect(after.current.automation.map(t=>t.target)).toEqual(['fx:1:reverb:mix'])
    expect(after.current.patterns[0]!.events![0]!.target).toBe('fx:2:chorus:mix')
    expect(travel(after,false).current).toEqual(h.current)
    parseProject(after.current)
  })
  it('moves through holes and preserves live identity and linked parameter targets',()=>{
    const p=project()
    const before=effectInstance(p.inserts[1]!.effects[0]!)
    const h=move(p,{insert:1,slot:4})
    expect(h.current.automation.map(t=>t.target)).toEqual(['fx:4:balance:mix','fx:0:reverb:mix'])
    expect(h.current.patterns[0]!.events![0]!.target).toBe('fx:2:chorus:mix')
    expect(effectInstance(h.current.inserts[1]!.effects[4]!)).toBe(before)
    const after=change(h,d=>orderEffect(d,{insert:1,slot:4},0))
    expect(after.current).toEqual(p)
    expect(travel(h,false).current).toEqual(p)
  })
  it('inserts before an occupied slot across tracks, moves associated automation and leaves the old track intact on undo',()=>{
    const p=project()
    p.inserts[2]!.effects[0]={type:'drive',enabled:true,mix:.9,amount:.4}
    p.automation.push({id:'d',insert:2,target:'fx:0:drive:mix',points:[{step:0,value:.3}]})
    const h=move(p,{insert:2,slot:0})
    expect(h.current.inserts[1]!.effects[0]).toBeNull()
    expect(h.current.inserts[2]!.effects[1]?.type).toBe('drive')
    expect(h.current.automation.map(t=>[t.insert,t.target])).toEqual([[2,'fx:0:balance:mix'],[1,'fx:1:reverb:mix'],[2,'fx:1:drive:mix']])
    expect(travel(h,false).current).toEqual(p)
    parseProject(h.current)
  })
  it('copies settings, color and name to an independent effect with no shared identity or parameters',()=>{
    const p=project(),h=move(p,{insert:1,slot:1},true)
    const [fx,copy]=h.current.inserts[1]!.effects
    expect(copy).toEqual(fx)
    expect(effectInstance(copy!)).not.toBe(effectInstance(fx!))
    expect(copy!.params).not.toBe(fx!.params)
    expect(h.current.automation.map(t=>t.target)).toEqual(['fx:0:balance:mix','fx:2:reverb:mix'])
    parseProject(h.current)
  })
  it('does not activate copied native instances',()=>{
    const p=project()
    const native={id:'v3:'+'ab'.repeat(32),name:'Space',params:[],instance:'mixer-copy'}
    p.inserts[1]!.effects[0]={type:'native',enabled:true,amount:.2,mix:1,native}
    enableNativeFx(native)
    const h=move(p,{insert:1,slot:4},true)
    expect(nativeFxEnabled(h.current.inserts[1]!.effects[0]!.native!)).toBe(true)
    expect(nativeFxEnabled(h.current.inserts[1]!.effects[4]!.native!)).toBe(false)
    parseProject(h.current)
  })
  it('keeps the same detector signal when sidechain order is different and rejects missing inputs',()=>{
    const p=project()
    p.inserts[1]!.effects[0]=null
    addSidechain(p.inserts,6,1,0)
    addSidechain(p.inserts,4,2)
    expect(()=>move(p,{insert:2,slot:3})).toThrow(/sidechain/)
    addSidechain(p.inserts,6,2)
    const h=move(p,{insert:2,slot:3})
    expect(h.current.inserts[2]!.effects[3]!.params!.sidechain).toBe(2)
    parseProject(h.current)
  })
  it('expands a legacy track up to slot 25 on demand, including automation and undo',()=>{
    const p=project()
    p.inserts[1]!.effects.length=10
    const h=move(p,{insert:1,slot:24})
    const row=h.current.inserts[1]!.effects
    expect(row).toHaveLength(25)
    expect(row[24]?.type).toBe('balance')
    expect(row.slice(10,24)).toEqual(Array(14).fill(null))
    expect(h.current.automation[0]?.target).toBe('fx:24:balance:mix')
    expect(visibleSlots(row,1)).toBe(25)
    expect(visibleSlots(travel(h,false).current.inserts[1]!.effects,1)).toBe(4)
    expect(initialSlots('6')).toBe(6)
    for(const v of [null,NaN,-1,0,25.1,26,{},'none'])expect(initialSlots(v)).toBe(10)
    parseProject(h.current)
  })
  it('keeps dormant mix and enable lanes visible without allocating an empty insert slot',()=>{
    const p=project(),pattern=p.patterns[0]!
    p.inserts[1]!.effects.length=10
    p.automation.push({id:'mix',insert:1,target:'slot:24:mix',points:[{step:0,value:.6}]})
    pattern.events!.push({id:'on',insert:1,target:'slot:23:enabled',points:[{step:0,value:0}]})
    expect([...pendingSlots(p,undefined,1)]).toEqual([[24,'mix']])
    expect([...pendingSlots(p,pattern.id,1)]).toEqual([[24,'mix'],[23,'enabled']])
    expect([...pendingSlots(p,pattern.id,2)]).toEqual([])
    expect(usedTargets(p,pattern).map(row=>row.target)).toContain('slot:23:enabled')
    expect(p.inserts[1]!.effects).toHaveLength(10)
    const h=move(p,{insert:1,slot:24})
    expect([...pendingSlots(h.current,pattern.id,1)]).toEqual([[23,'enabled']])
    const winner=h.current.automation.filter(row=>row.target==='fx:24:balance:mix')
    expect(winner.map(row=>row.id)).toEqual(['a'])
    expect(travel(h,false).current.automation).toEqual(p.automation)
    parseProject(h.current)
  })
  it('refuses to overwrite the last slot or accept non-integer indices',()=>{
    const p=project(),row=p.inserts[1]!.effects
    row[24]=row[0]!
    expect(firstGap(row,24)).toBe(-1)
    expect(()=>move(p,{insert:1,slot:24},true)).toThrow(/free slot/)
    expect(()=>move(p,{insert:1,slot:1.25})).toThrow(/available/)
    expect(change(startHistory(p),d=>orderEffect(d,a,.5)).current).toEqual(p)
  })
  it('preserves per-effect style in FL mixer presets and excludes default labels',()=>{
    const row=project().inserts[1]!
    row.effects[1]=null
    row.effects[3]={type:'eq',enabled:true,mix:1,amount:.5}
    const imported=importMixerTrack(exportMixerTrack(row))!.state.effects
    expect(imported[0]).toMatchObject({name:'音幅',color:'#a2ed83'})
    expect(imported[3]?.name).toBeUndefined()
    expect(imported[3]?.color).toBeUndefined()
  })
})
