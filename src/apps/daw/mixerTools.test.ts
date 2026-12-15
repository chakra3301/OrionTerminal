// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { isValidRouting } from './audioRouting'
import { changeMixer, level } from './automation'
import { emptyProject } from './model'
import { faderGain } from './levels'
import { parseProject } from './persistence'
import { addChannel, change, startHistory, travel } from './project'
import { addSubmix, assignChannels, busLinks, faderPosition, groupBuses, mixerDefaults, mixerGesture, mixerOrder, mixerRange, readMixerView, trackGroup } from './mixerTools'

function fixture(){
  const p=emptyProject()
  addChannel(p,'kick','Kick')
  return p
}

describe('Mixer multiselect and group routing',()=>{
  it('uses displayed order for range gestures, respecting pinned tracks',()=>{
    const rows=fixture().inserts
    rows[6]!.dock='left'
    rows[2]!.dock='right'
    const {order}=mixerOrder(rows)
    expect(mixerRange(order,6,4)).toEqual([6,1,3,4])
    expect(mixerRange(order,4,6)).toEqual([6,1,3,4])
    expect(mixerRange(order,16,2)).toEqual([16,2])
  })
  it('persists Orion labels, keeps separator-only group selection and leaves track numbers unchanged',()=>{
    const p=fixture(),rows=p.inserts
    groupBuses(rows,[2,3,4,7],'Drums','#ffaa77')
    const next=parseProject(JSON.parse(JSON.stringify(p)))
    expect(trackGroup(next.inserts,4)).toEqual([2,3,4,7])
    expect(next.inserts[4]).toMatchObject({group:'Drums',name:'Insert 4',color:'#ffaa77'})
    expect(rows.flatMap((t,i)=>t.separator?[i]:[])).toEqual([2,5,7,8])
    for(const t of rows)delete t.group
    expect(trackGroup(rows,4)).toEqual([2,3,4])
    groupBuses(rows,[2,3,4])
    expect(rows.flatMap((t,i)=>t.separator?[i]:[])).toEqual([7,8])
    rows[1]!.group='x'.repeat(161)
    expect(()=>parseProject(p)).toThrow()
  })
  it('sends a selection to a new submix while retaining side sends, common output and undo',()=>{
    const p=fixture()
    p.inserts[1]!.route=p.inserts[2]!.route=8
    p.inserts[1]!.sends=[{insert:3,amount:.34},{insert:5,amount:0}]
    const h=change(startHistory(p),d=>{expect(addSubmix(d.inserts,[1,2],'Bus','#656565')).toBe(17)})
    const rows=parseProject(h.current).inserts
    expect(rows[17]).toMatchObject({route:8,name:'Bus'})
    expect(rows[1]).toMatchObject({route:17,sends:p.inserts[1]!.sends})
    expect(rows[2]!.route).toBe(17)
    expect(isValidRouting(rows)).toBe(true)
    expect(travel(h,false).current).toEqual(p)
  })
  it('preflights the entire selection against feedback and duplicate main sends',()=>{
    const rows=fixture().inserts
    rows[3]!.sends=[{insert:4,amount:0}]
    const original=structuredClone(rows)
    expect(busLinks(rows,[1,4],[3],'main')).toBeUndefined()
    expect(busLinks(rows,[1,2],[2,1],'sidechain')).toBeUndefined()
    expect(rows).toEqual(original)
    busLinks(rows,[1,2],[3],'send')!(rows)
    expect(rows[1]!.sends).toEqual([{insert:3,amount:1}])
    busLinks(rows,[1],[3],'sidechain')!(rows)
    expect(rows[1]!.sends).toEqual([{insert:3,amount:0}])
    busLinks(rows,[1],[3],'main')!(rows)
    expect(rows[1]!.sends).toEqual([])
    expect(rows[1]!.route).toBe(3)
    expect(busLinks(rows,[1],[3],'sidechain')).toBeUndefined()
    busLinks(rows,[2],[3],'disconnect')!(rows)
    expect(rows[2]!.sends).toEqual([])
    expect(isValidRouting(rows)).toBe(true)
  })
  it('maintains dB balance, clamping at endpoints and aligning armed automation samples to a common tick',()=>{
    const p=fixture(),ids=[1,2,3]
    p.inserts[2]!.volume=.58
    p.inserts[3]!.volume=0
    const updates=mixerGesture(p.inserts,ids,1,'volume',faderPosition(-6))
    const h=change(startHistory(p),d=>{
      for(const {target,value} of updates)changeMixer(d,target,value,4.005)
    })
    expect(h.error).toBeUndefined()
    const next=parseProject(h.current)
    for(const i of [1,2]){
      const gain=faderGain(next.inserts[i]!.volume)/faderGain(p.inserts[i]!.volume)
      expect(20*Math.log10(gain)).toBeCloseTo(-6)
    }
    expect(next.inserts[3]!.volume).toBe(0)
    expect(next.automation).toHaveLength(3)
    for(const lane of next.automation){
      const point=lane.points.find(t=>t.step===4)
      expect(level(lane.target,point!.value)).toBeCloseTo(next.inserts[lane.insert]!.volume)
    }
    expect(mixerGesture(p.inserts,ids,3,'volume',1).map(c=>c.value)).toEqual([1.25,1.25,1])
    p.inserts[2]!.pan=.75
    expect(mixerGesture(p.inserts,ids,1,'pan',.75).map(c=>c.value)).toEqual([.75,1,.75])
    expect(mixerGesture(p.inserts,ids,4,'pan',-.3)).toHaveLength(1)
    expect(faderPosition(0)).toBe(1)
  })
  it('routes a rack selection in channel order, expands sequential inserts and refuses a partial transfer',()=>{
    const p=fixture()
    addChannel(p,'hat','Hat')
    addChannel(p,'snare','Snare')
    const ids=p.channels.map(c=>c.id).reverse()
    expect(assignChannels(p,ids,500,true)).toBe(false)
    expect(p.inserts).toHaveLength(17)
    expect(assignChannels(p,ids,15)).toBe(true)
    expect(p.channels.map(c=>c.insert)).toEqual([15,15,15])
    expect(assignChannels(p,ids,16,true)).toBe(true)
    const validated=parseProject(p)
    expect(validated.channels.map(c=>c.insert)).toEqual([16,17,18])
    expect(validated.inserts.slice(-3).map(t=>t.name)).toEqual(['Kick','Hat','Snare'])
  })
  it('limits cached views to known layout names, color styles and switches',()=>{
    expect(readMixerView({width:'__proto__',panel:42,meter:null,tint:'bad'})).toEqual(mixerDefaults)
    expect(readMixerView({width:'Extra large',leftPanel:true,tint:'High'})).toMatchObject({width:'Extra large',leftPanel:true,tint:'High'})
  })
})
