// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { compileScore, visitWindow } from './audioPlan'
import { arpChords, arpRate } from './channelArp'
import { channelTime, cutSelf, fnValue, isChannelFunctions, sampleKey, timeKnob, type ChannelFunctions } from './channelFunctions'
import { channelSequence, hitInfo } from './channelSequence'
import { flPpq } from './flTiming'
import { exportFlp, importSequence } from './formats'
import { emptyProject, makeChannel, type Note } from './model'
import { parseProject } from './persistence'
import { cloneProject, stepNote } from './project'

function phrase(misc:ChannelFunctions,notes:number[][]=[[0,60,8]]){
  const c=makeChannel('osc3','Lead',1)
  c.misc=misc
  const keys=notes.map(([at,pitch,len])=>stepNote(c.id,at!,pitch!,len!))
  return {c,keys,play:(limit=16)=>channelSequence(c,keys,4,960,limit)}
}
const pitches=(notes:Note[])=>notes.map(n=>n.pitch)
describe('Channel settings',()=>{
  it('respects the FL timebases and re-quantizes note positions when writing',()=>{
    expect([24,36,72,84,288,480,576,864,2400].map(flPpq)).toEqual([24,48,72,96,384,384,768,960,960])
    const p=emptyProject(),{c,keys}=phrase({},[[1,60,3]])
    p.channels=[c];p.patterns[0]!.notes=keys;p.ppq=480
    const bytes=exportFlp(p)
    const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength)
    expect(view.getUint16(12,true)).toEqual(384)
    view.setUint16(12,480,true)
    const r=importSequence(bytes,'T.flp')
    expect(r.project.ppq).toBe(384)
    expect(r.project.patterns[0]!.notes[0]).toMatchObject({start:1,length:3})
    expect(JSON.stringify(r.warnings)).toContain('384 PPQ')
  })
  it('keeps shift, gate and arp intervals in discrete ticks across meters',()=>{
    expect([0,820,1024].map(v=>channelTime(v,4))).toEqual([0,.5,1])
    for(const n of [.25,.5,1,2,3,4])expect(channelTime(timeKnob(n),4)).toBe(n)
    expect(channelTime(1024,2,96)).toBe(.5)
    expect(arpRate({time:0,arpGate:0},4,24)).toEqual({interval:1/6,gate:1/6})
    const {play}=phrase({shift:820,gate:1024})
    expect(play()[0]).toMatchObject({start:.5,length:1})
    expect(hitInfo(play()[0]!)?.gated).toBe(true)
  })
  it('expands all native chord IDs and changes direction at the endpoints',()=>{
    expect(arpChords).toHaveLength(91)
    for(const {id} of arpChords)expect(phrase({direction:1,chord:id}).play().length).toBe(id===-1?1:8)
    const run=(direction:number)=>pitches(phrase({direction,chord:1}).play())
    expect(run(1)).toEqual([60,64,67,60,64,67,60,64])
    expect(run(2)).toEqual([67,64,60,67,64,60,67,64])
    expect(run(3)).toEqual([60,64,67,64,60,64,67,64])
    expect(run(4)).toEqual([60,64,67,67,64,60,60,64])
    expect(run(5)).toEqual(run(5))
    expect(pitches(phrase({direction:1,chord:5,range:2,repeat:2}).play())).toEqual([60,63,67,60,63,67,72,75])
  })
  it('follows the last held pitch across staggered chords and rests',()=>{
    const notes=[[0,60,8],[1.5,64,8],[6.5,67,6]]
    const auto=(chord:number)=>phrase({direction:1,chord,arpGate:24},notes).play()
    expect(pitches(auto(-2))).toEqual([60,60,64,60,64,60,64,67,64,67,67,67,67])
    expect(auto(-1).map(n=>[n.start,n.length,n.pitch])).toEqual([
      [0,1.5,60],[2,.5,64],[3,.5,60],[4,.5,64],[5,.5,60],[6,.5,64],[7,.5,67],[8,.5,64],[9,3.5,67],
    ])
    expect(pitches(phrase({direction:1,chord:-2},[[0,60,1.4],[2.3,72,1]]).play())).toEqual([60,60,72])
  })
  it('resumes a monophonic voice and glides across legato but not a rest',()=>{
    const {play}=phrase({mono:true,slide:820},[[0,60,5],[1,67,2],[8,63,1]])
    const rows=play()
    expect(rows.map(n=>[n.start,n.length,n.pitch,!!n.portamento])).toEqual([
      [0,1,60,false],[1,2,67,true],[3,2,60,true],[8,1,63,false],
    ])
    expect(hitInfo(rows[2]!)?.glide).toBe(.5)
  })
  it('applies delay feedback, pan, key tracking and pitch without modifying the source',()=>{
    const {keys,play}=phrase({levelPan:1600,keyPan:64,delay:48,feedback:6400,pitch:375,pan:3200,echoes:3},[[0,72,1]])
    const before=JSON.stringify(keys),hits=play()
    expect(hits.map(n=>n.start)).toEqual([0,1,2,3])
    expect(hits.map(n=>n.pan)).toEqual([.5,1,1,1])
    expect(hits.map(n=>hitInfo(n)?.gain??1)).toEqual([1,.5,.25,.125])
    expect(hits.map(n=>n.pitch+(n.fine??0)/100)).toEqual([72,75.75,79.5,83.25])
    expect(JSON.stringify(keys)).toBe(before)
  })
  it('matches a zone before or after root and master transposition',()=>{
    const {c,play}=phrase({low:60,high:72},[[0,59,1],[1,60,1],[2,72,1],[3,73,1]])
    c.sampler={root:64,fine:-20}
    expect(pitches(play())).toEqual([60,72])
    expect(sampleKey(c,60,2)).toEqual({key:60,tune:-4.2})
    c.misc!.addRoot=true
    expect(sampleKey(c,60,2)).toEqual({key:58,tune:-2.2})
    c.ignoreMasterPitch=true
    expect(sampleKey(c,60,2)).toEqual({key:56,tune:-.2})
  })
  it('links cut groups without setting a polyphony limit',()=>{
    const {c}=phrase({}),other=makeChannel('hat','Hat',1)
    c.sampler={polyphony:8};other.sampler={cut:1,cutBy:2}
    expect(cutSelf([c,other],c.id)).toBeTruthy()
    expect(c.sampler).toEqual({cut:3,cutBy:3,polyphony:8})
    cutSelf([c,other],c.id)
    expect(c.sampler).toEqual({cut:0,cutBy:0,polyphony:8})
  })
  it('preserves numeric controls through FLP and Orion files and limits generated events',()=>{
    const p=emptyProject()
    const settings:ChannelFunctions={
      mono:true,porta:true,fullPorta:false,arpSlide:true,fat:true,pingPong:true,addRoot:true,
      low:25,high:80,keyMid:44,keyX:65,keyPan:86,keyY:-32,velocityMid:45,velocityPan:-113,velocityX:11,velocityY:122,
      levelPan:50,levelX:-220,levelY:56,gate:401,shift:911,swing:72,slide:625,direction:1,time:710,repeat:4,range:3,
      arpGate:37,chord:71,feedback:10424,pitch:-780,modX:75,modY:-45,delay:96,echoes:2,pan:-6253,
    }
    const {c,keys}=phrase(settings)
    p.channels=[c];p.patterns[0]!.notes=keys
    c.sampler={polyphony:12,cut:5,cutBy:5,root:48}
    const copy=cloneProject(p)
    copy.channels[0]!.misc!.shift=16
    expect(c.misc!.shift).toEqual(911)
    const r=importSequence(exportFlp(p),'Function.flp').project
    parseProject(r)
    expect(r.channels[0]!.misc).toEqual(settings)
    expect(r.channels[0]!.sampler).toMatchObject(c.sampler)
    expect(()=>channelSequence(c,keys,4,960,16,{remaining:4})).toThrow(/Too many/)
    expect(fnValue(undefined,'gate')).toBe(1447)
    for(const bad of [{other:1},{shift:1025},{direction:6},{low:50,high:3},{mono:1},{time:3.1},null,[]])
      expect(isChannelFunctions(bad)).toBe(false)
  })
  it('applies channel controls to score visits and preserves the source chord on FLP export',()=>{
    const p=emptyProject(),{c,keys}=phrase({direction:1,chord:1,arpGate:24,shift:820})
    p.channels=[c]
    const a=p.patterns[0]!
    a.notes=keys
    const hits:number[]=[]
    visitWindow(compileScore(p,'pattern',a.id),0,8,false,(_,n,at)=>hits.push(at*100+n.pitch))
    expect(hits).toEqual([110,214,317,410,514,617,710,814])
    expect(importSequence(exportFlp(p),'Arp.flp').project.patterns[0]!.notes).toHaveLength(1)
  })
})
