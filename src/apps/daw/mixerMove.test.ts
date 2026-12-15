// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { addSidechain, isValidRouting } from './audioRouting'
import { emptyProject, makeInsert, type Project } from './model'
import { parseProject } from './persistence'
import { addChannel, change, createArrangement, startHistory, travel } from './project'
import { moveBuses } from './mixerMove'

function move(p:Project,ids:number[],direction:-1|1){
  const result=moveBuses(p.inserts,ids,direction)
  if(!result||typeof result==='string')throw new Error(result??'Missing move')
  return result
}

describe('Mixer track moves',()=>{
  it('moves adjacent and disjoint selections as blocks, respecting docks and Master',()=>{
    const p=emptyProject(),rows=p.inserts
    rows[2]!.dock=rows[7]!.dock='left'
    rows[4]!.dock='right'
    const first=move(p,[0,1,2,3,4,6],1)
    expect([0,1,2,3,4,5,6,7,8].map(first.index)).toEqual([0,3,7,5,4,1,8,2,6])
    expect(moveBuses(rows,[0,1,2,4],-1)).toBeUndefined()
    expect(moveBuses(rows,[0,4,7,16],1)).toBeUndefined()
  })
  it('keeps sidechain and auxiliary send ordinals attached to the same signals',()=>{
    const p=emptyProject(),t=p.inserts
    addChannel(p,'kick','Kick')
    t[2]!.sends=[{insert:5,amount:0}]
    expect(addSidechain(t,1,5,0)).toBe(1)
    t[5]!.effects[1]={type:'vocodex',amount:.5,mix:1,enabled:true,params:{modBus:2,carrierBus:1}}
    t[6]!.sends=[{insert:1,amount:0},{insert:2,amount:0}]
    t[6]!.effects[0]={type:'flsend',enabled:true,mix:1,amount:.5,params:{sendBus:0}}
    t[6]!.effects[1]={type:'splitter',enabled:true,mix:1,amount:.5,params:{lowOut:1,midOut:2,highOut:0}}
    t[6]!.effects[2]={type:'transporter',enabled:true,mix:1,amount:.5,params:{sendOut:2}}
    t[6]!.effects[3]={type:'stereoshaper',enabled:true,mix:1,amount:.5,params:{diff:4}}
    const original=structuredClone(p)
    const h=change(startHistory(p),move(p,[1],1).apply)
    expect(p).toEqual(original)
    const next=parseProject(h.current).inserts
    expect(isValidRouting(next)).toBe(true)
    expect(next[5]!.effects[0]?.params?.sidechain).toBe(2)
    expect(next[5]!.effects[1]?.params).toEqual({modBus:1,carrierBus:2})
    expect(next[6]!.sends).toEqual([{insert:2,amount:0},{insert:1,amount:0}])
    expect(next[6]!.effects.map(s=>s?.params).slice(0,3)).toEqual([{sendBus:1},{lowOut:2,midOut:1,highOut:0},{sendOut:1}])
    expect(next[6]!.effects[3]?.params?.diff).toBe(2)
    expect(travel(h,false).current).toEqual(original)
  })
  it('remaps controller source and target, MIDI, native returns, automation, events and all linked Playlist tracks',()=>{
    const p=emptyProject(),t=p.inserts
    const c=addChannel(p,'native','Synth')
    const id='v3:'+'ab'.repeat(32)
    c.native={id,name:'Synth',params:[],outputs:[{bus:1,insert:2}]}
    t[1]!.effects[1]={type:'peak',amount:.5,mix:1,enabled:true}
    t[1]!.sends=[{insert:5,amount:0}]
    t[5]!.sends=[{insert:2,amount:0}]
    t[5]!.effects[0]={type:'native',amount:.5,mix:1,enabled:true,native:{
      id,name:'Aux',params:[],instance:'fixture-1',sidechain:{bus:1,insert:1},outputs:[{bus:1,insert:2}]}}
    t[7]!.route=2
    p.links=[{insert:1,target:'volume',channel:0,cc:7}]
    p.controllers=[{insert:2,target:'pan',source:1,slot:1,output:'peak'}]
    p.patterns[0]!.events=[{id:'event',insert:2,target:'volume',points:[{step:0,value:.7}]}]
    p.automation=[{id:'auto',insert:1,target:'pan',points:[{step:0,value:.3}]}]
    p.tracks={0:{name:'Audio',color:'#aa8855',insert:2,mode:'audio'}}
    createArrangement(p,'Second',true)
    const before=structuredClone(parseProject(p))
    const h=change(startHistory(p),move(p,[2],-1).apply)
    const next=parseProject(h.current)
    expect(next.controllers).toEqual([{insert:1,target:'pan',source:2,slot:1,output:'peak'}])
    expect(next.links![0]!.insert).toBe(2)
    expect(next.channels[0]).toMatchObject({insert:2,native:{outputs:[{bus:1,insert:1}]}})
    expect(next.inserts[5]!.effects[0]?.native).toMatchObject({sidechain:{bus:1,insert:2},outputs:[{bus:1,insert:1}]})
    expect(next.inserts[7]!.route).toBe(1)
    for(const row of [next,...next.alternates!]){
      expect(row.tracks![0]!.insert).toBe(1)
      expect(row.automation[0]!.insert).toBe(2)
    }
    expect(next.patterns[0]!.events![0]!.insert).toBe(1)
    expect(next.automation[0]!.points).toBe(p.automation[0]!.points)
    expect(travel(h,false).current).toEqual(before)
  })
  it('refuses a swap which would address a bus past a detector’s limit',()=>{
    const p=emptyProject()
    while(p.inserts.length<129)p.inserts.push(makeInsert(p.inserts.length))
    for(let i=1;i<=126;i++)p.inserts[i]!.route=128
    p.inserts[128]!.effects[0]={type:'limiter',enabled:true,mix:1,amount:.5,params:{sidechain:125}}
    expect(moveBuses(p.inserts,[125],1)).toMatch(/outside/)
  })
})
