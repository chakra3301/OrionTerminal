// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { chTarget,decodeTarget,fxTarget,setController } from './automation'
import { needsMemory } from './controllerBus'
import { makeChannel,type Effect } from './model'
import { parseProject } from './persistence'
import { newProject } from './project'
import { controllerTap, strikePlan } from './strikeController'
import { MAX_EFFECT_SLOTS,isEffectSlot } from './slotCount'

const panel:Effect={type:'formula',enabled:true,amount:.5,mix:1,formula:'a',params:{a:.25}}
describe('Expanded mixer rack',()=>{
  it('keeps indexes through slot 25, including after a project reload',()=>{
    const p=newProject()
    const insert=p.inserts[1]!
    insert.effects[24]=panel
    expect(MAX_EFFECT_SLOTS).toBe(25)
    expect(setController(p,{insert:2,target:'volume'},{source:1,slot:24,output:'formula'})).toBe(true)
    expect(decodeTarget(fxTarget(24,'formula','a'))).toMatchObject({slot:24})
    expect(parseProject(JSON.parse(JSON.stringify(p))).controllers?.[0]?.slot).toBe(24)
    for(const slot of [25,99,.5,-1]){
      expect(isEffectSlot(slot)).toBe(false)
      expect(decodeTarget(fxTarget(slot,'formula','a'))).toBeUndefined()
    }
    insert.effects[25]=panel
    expect(()=>parseProject(p)).toThrow(/mixer/)
  })
  it('distinguishes an old ten-slot rack, a newer controller and its post-effects send',()=>{
    const p=newProject()
    p.inserts[0]!.effects.length=10
    p.inserts[1]!.effects[10]=panel
    p.inserts[2]!.effects[0]={...panel}
    expect(setController(p,{insert:2,target:'volume'},{source:1,slot:10,output:'formula'})).toBe(true)
    expect(needsMemory(parseProject(p),p.controllers![0]!)).toBe(false)
    const ids=new Set<number>()
    for(let i=0;i<=500;i++)for(let k=0;k<25;k++)ids.add(controllerTap(i,k))
    expect(ids.size).toBe(501*25)
  })
  it('removes the per-hit source while retaining the continuously modulating neighbor',()=>{
    const p=newProject()
    const kit=makeChannel('drumsynth','Kit',1)
    p.channels=[kit]
    p.inserts[1]!.effects[24]=panel
    p.inserts[2]!.effects[14]={...panel}
    expect(setController(p,{insert:1,target:chTarget(kit.id,'perc4609')},{source:1,slot:24,output:'formula'})).toBe(true)
    expect(setController(p,{insert:3,target:'pan'},{source:2,slot:14,output:'formula'})).toBe(true)
    const {project,skipped}=strikePlan(parseProject(p))
    expect(skipped).toEqual(new Set([controllerTap(1,24)]))
    expect(project.inserts[1]!.effects[24]).toBeNull()
    expect(project.inserts[2]!.effects[14]).toEqual(panel)
    expect(p.inserts[1]!.effects[24]).toEqual(panel)
  })
})
