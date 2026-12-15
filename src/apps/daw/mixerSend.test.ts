// @vitest-environment node
import { describe,expect,it } from 'vitest'
import { activeTarget, changeMixer, decodeTarget, level, normalized, setController, targets, targetValue, updateTargets } from './automation'
import { isSend, isValidRouting, routingPlan, sendTarget, sidechainSources } from './audioRouting'
import { exportMidi, exportFlEdits, exportFlp, importSequence, inspectFlEdits, openFlSource } from './formats'
import { flEvents } from './formatsFlReader'
import { Reader } from './formatsBinary'
import { FlAutomation } from './formatsFlAutomation'
import { defaultBands } from './insertEq'
import { moveBuses } from './mixerMove'
import { valueScales } from './mixerValues'
import { emptyProject, makeChannel, makeInsert } from './model'
import { mixerTracks } from './stems'
import { parseProject } from './persistence'
import { change, startHistory, travel } from './project'

const t={insert:1,target:sendTarget(2)}
const points=()=>[{step:0,value:.25},{step:8,value:1}]
function example(modern=false){
  const p=emptyProject()
  const c=makeChannel('osc3','Test',1)
  p.channels.push(c)
  const pat=p.patterns[0]!
  pat.notes.push({id:'n',channel:c.id,start:0,length:4,pitch:60,velocity:.8})
  p.clips.push({id:'c',start:0,length:16,track:0,pattern:pat.id})
  p.inserts[1]!.sends=[{insert:2,amount:0}]
  if(modern)while(p.inserts.length<127)p.inserts.push(makeInsert(p.inserts.length))
  return p
}
function link(bytes:Uint8Array) {
  const r=new Reader(bytes)
  r.take(14)
  return [...flEvents(r)].find(e=>e.id===227)!.view
}

describe('Post-fader send controls',()=>{
  it('allows exactly the existing mixer edges including a silent sidechain and the main output',()=>{
    const p=example()
    for(const s of ['send:01','send:1.5','send:501','send:-1','send:2junk','send:0:1']){
      expect(isSend(s)).toBe(false)
      expect(decodeTarget(s as typeof t.target)).toBeUndefined()
    }
    expect(isSend(sendTarget(500))).toBe(true)
    expect(targets(p,1).filter(r=>isSend(r.target)).map(r=>[r.target,r.initial])).toEqual([['send:0',.8],['send:2',0]])
    expect(activeTarget(p,t)).toBe(true)
    expect(activeTarget(p,{...t,insert:0})).toBe(false)
    expect(targetValue(p,t)).toBe(0)
    expect(targetValue(p,t,true)).toBe(1)
    expect(valueScales(t.target)[0]?.name).toBe('dB')
    expect(level(t.target,.8)).toBe(1)
    expect(normalized(t.target,1.25)).toBe(1)
    changeMixer(p,t,.625,8)
    expect(p.automation[0]?.points.at(-1)?.value).toBe(.5)
    changeMixer(p,{insert:1,target:'send:0'},.75)
    expect(p.inserts[1]!.noOutput).toBe(true)
    expect(targetValue(p,{insert:1,target:'send:0'})).toBe(.75)
    expect(isValidRouting(p.inserts)).toBe(true)
    expect(sidechainSources(p.inserts)[2]).toEqual([1])
    const absent={...t,target:sendTarget(4)}
    changeMixer(p,absent,.2)
    expect(activeTarget(p,absent)).toBe(false)
    p.inserts[1]!.sends=[]
    updateTargets(p)
    expect(p.automation).toHaveLength(0)
  })
  it('reserves the detector tap without letting automation open a solo-isolated output',()=>{
    const p=example()
    p.inserts[2]!.solo=true
    const plan=routingPlan(p.inserts,[1,2])
    expect(plan.blocked.has('1>0')).toBe(true)
    expect(plan.blocked.has('1>2')).toBe(false)
    expect(sidechainSources(p.inserts)[2]).toEqual([1])
  })
  it('includes automated returns in stem and MIDI export only when the selection uses them',()=>{
    const p=example(),id=p.patterns[0]!.id
    p.inserts[1]!.noOutput=true
    p.patterns[0]!.notes[0]!.length=16
    p.automation=[{id:'a',...t,points:[{step:0,value:0,shape:'hold'},{step:8,value:1}]}]
    const early={start:0,end:8},full={start:0,end:16}
    expect(mixerTracks(p,'song',id,early)).toEqual([1])
    expect(mixerTracks(p,'song',id,full)).toEqual([0,1,2])
    expect(()=>exportMidi(p,'song',id,early)).toThrow(/unmuted/)
    expect(exportMidi(p,'song',id,full)).toBeInstanceOf(Uint8Array)
    expect(()=>exportMidi(p,'pattern',id)).toThrow(/unmuted/)
    p.automation[0]!.clips=[]
    expect(mixerTracks(p,'song',id,full)).toEqual([1])
  })
  it('follows both ends of a moved cable through patterns, playlists, MIDI bindings and history',()=>{
    const p=example()
    p.automation=[{id:'a',...t,points:points()}]
    p.patterns[0]!.events=[{id:'b',...t,points:points()}]
    p.links=[{...t,channel:2,cc:33}]
    const move=moveBuses(p.inserts,[1],1)
    if(!move||typeof move==='string')throw Error('Move unavailable')
    const h=change(startHistory(p),move.apply)
    const q=parseProject(h.current)
    for(const target of [q.automation[0],q.patterns[0]!.events?.[0],q.links?.[0]])
      expect(target).toMatchObject({insert:2,target:'send:1'})
    expect(travel(h,false).current.automation[0]).toMatchObject(t)
  })
  for(const modern of [false,true]){
    const format=modern?'growable':'traditional'
    it('keeps muted send lanes dormant until the exact '+format+' cable is connected',()=>{
      const p=example(modern)
      delete p.inserts[1]!.sends
      const missing={insert:1,target:'unrouted:2' as const}
      p.automation=[{id:'a',...missing,points:points()}]
      p.patterns[0]!.events=[{id:'b',...missing,points:points()}]
      expect(activeTarget(p,missing)).toBe(true)
      expect(activeTarget(p,{...missing,target:'unrouted:0'})).toBe(false)
      expect(activeTarget(p,{...missing,target:'unrouted:1'})).toBe(false)
      expect(activeTarget(p,{...missing,target:'unrouted:501'})).toBe(false)
      expect(activeTarget(p,{...missing,target:'unrouted:02'})).toBe(false)
      expect(targets(p,1)).toContainEqual(expect.objectContaining({target:missing.target,initial:0}))
      const bytes=exportFlp(p)
      expect(link(bytes).getUint32(8,true)).toBe(modern?0x70402002:0x20401f42)
      const {source,project}=openFlSource(bytes,'dormant.flp')
      expect(exportFlEdits(source,project)).toEqual(bytes)
      const doc=parseProject(project)
      expect(doc.automation[0]).toMatchObject({...missing,points:points()})
      expect(doc.patterns[0]!.events?.[0]).toMatchObject(missing)
      expect(sidechainSources(doc.inserts)[2]).toEqual([])
      changeMixer(doc,missing,1)
      expect(sidechainSources(doc.inserts)[2]).toEqual([])
      const move=moveBuses(doc.inserts,[1],1)
      if(!move||typeof move==='string')throw Error('Move unavailable')
      const h=change(startHistory(doc),move.apply)
      const q=parseProject(h.current)
      const swapped={insert:2,target:'unrouted:1'}
      expect(q.automation[0]).toMatchObject(swapped)
      expect(q.patterns[0]!.events?.[0]).toMatchObject(swapped)
      q.inserts[2]!.sends=[{insert:1,amount:0}]
      updateTargets(q)
      expect(q.automation[0]).toMatchObject({insert:2,target:'send:1',points:points()})
      expect(q.patterns[0]!.events?.[0]).toMatchObject({insert:2,target:'send:1'})
      expect(sidechainSources(q.inserts)[1]).toEqual([2])
    })
    it('reads and writes controller, pattern and Playlist levels on the '+format+' mixer',()=>{
      const p=example(modern)
      p.automation=[{id:'a',...t,points:points()}]
      p.patterns[0]!.events=[{id:'b',insert:1,target:'send:0',points:points()}]
      const bytes=exportFlp(p)
      const lane=link(bytes)
      expect(lane.getUint32(8,true)).toBe(modern?0x70402002:0x20401f42)
      const q=parseProject(importSequence(bytes,'mix.flp').project)
      expect(q.automation[0]).toMatchObject({...t,points:points()})
      expect(q.patterns[0]!.events?.[0]?.target).toBe('send:0')
      expect(q.patterns[0]!.events?.[0]?.points.at(-1)?.value).toBe(1)
      expect(sidechainSources(q.inserts)[2]).toEqual([1])
      p.inserts[3]!.effects[2]={type:'peak',amount:.5,mix:1,enabled:true,params:{peakAmount:-.5,mute:1}}
      expect(setController(p,t,{source:3,slot:2,output:'peak'})).toBe(true)
      expect(importSequence(exportFlp(p),'controller.flp').project.controllers?.[0]).toMatchObject({...t,source:3,slot:2,output:'peak'})
    })
    it('uses the original mixer address for new lanes in '+format+' source files',()=>{
      const bytes=exportFlp(example(modern))
      const {source,project}=openFlSource(bytes,'base.flp')
      expect(exportFlEdits(source,project)).toEqual(bytes)
      project.automation=[{id:'a',...t,points:points()}]
      project.patterns[0]!.events=[{id:'b',insert:1,target:'send:0',points:points()}]
      expect(inspectFlEdits(source,project).blocked).toEqual([])
      const file=exportFlEdits(source,project)
      expect(link(file).getUint32(8,true)).toBe(modern?0x70402002:0x20401f42)
      const q=importSequence(file,'out.flp').project
      expect(q.automation[0]).toMatchObject(t)
      expect(q.patterns[0]!.events?.[0]?.target).toBe('send:0')
    })
  }
  it('accepts slot 9 aliases of track controls and reserves their canonical source addresses',()=>{
    for(const target of ['send:2','eq:0:frequency','volume'] as const) {
      const p=example()
      p.inserts[1]!.eq=defaultBands()
      p.automation=[{id:'a',insert:1,target,points:points()}]
      const bytes=exportFlp(p)
      const lane=link(bytes)
      lane.setUint16(10,0x2049,true)
      const {source,project}=openFlSource(bytes,'alias.flp')
      expect(project.automation[0]).toMatchObject({insert:1,target})
      expect(exportFlEdits(source,project)).toEqual(bytes)
      project.patterns[0]!.events=[{id:'new',insert:1,target,points:points()}]
      expect(inspectFlEdits(source,project).blocked.length).toBeGreaterThan(0)
    }
  })
  it('recovers early zero-based mixer link ports and parameter IDs',()=>{
    const p=example()
    p.inserts[4]!.effects[1]={type:'peak',amount:.5,mix:1,enabled:true}
    p.inserts[4]!.effects[0]={type:'lovephilter',amount:.5,mix:1,enabled:true}
    const a=new FlAutomation(),data=new DataView(new ArrayBuffer(16))
    data.setUint16(0,2,true)
    data.setUint16(2,0x2101,true)
    data.setUint16(8,7,true)
    data.setUint16(10,0x2100,true)
    a.link(data,11_000_003)
    a.connect(p,new Set(),new Map())
    expect(p.controllers?.[0]).toMatchObject({source:4,slot:1,output:'lfo',insert:4,target:'fx:0:lovephilter:localY'})
  })
})
