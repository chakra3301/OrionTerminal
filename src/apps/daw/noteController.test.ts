// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { setController, updateTargets } from './automation'
import { exportFlp, importSequence } from './formats'
import { readNoteController, writeNoteController } from './formatsNoteController'
import { noteProcessor, strikeRandom, type ControlStrike } from './noteControlDsp'
import { envelopeMaps, envelopePreset, insertNode, keyboardPreset, keyMaps, removeNode } from './noteControlPresets'
import { autoMap, controllerNames, defaultEnvelope, defaultKeyboard, dot, validNoteController, type NoteController } from './noteController'
import { parseProject } from './persistence'
import { addChannel, cloneProject, newProject, removeChannel, stepNote } from './project'

const strike=(pitch=60,frame=0,end=20,id=1):ControlStrike=>({id,pitch,frame,end,velocity:.75,elapsed:0,bpm:120,random:.125})
const read=(kind:NoteController['kind'],data:Uint8Array)=>readNoteController(controllerNames[kind],new DataView(data.buffer,data.byteOffset,data.length))
const reopen=(p:NoteController)=>read(p.kind,writeNoteController(p))!

describe('Keyboard Controller',()=>{
  it('uses the requested keys as anchors for mapping and holds the most recent key',()=>{
    const p=defaultKeyboard()
    expect(p.values[48]).toBe(0)
    expect(p.values[49]).toBe(0)
    expect(p.values[50]).toBeCloseTo(1/13)
    expect(p.values[71]).toBe(1)
    autoMap(p,'all')
    p.off=true
    p.offValue=.25
    const dsp=noteProcessor(p,44100)
    dsp.push(strike(71,12,20,2))
    dsp.push(strike(48,4,27))
    dsp.push(strike(77,5,32,3))
    expect(dsp.frame(0)[1]).toBe(-1)
    expect(dsp.frame(4)[0]).toBe(0)
    expect(dsp.frame(5)[0]).toBe(0)
    expect(dsp.frame(12)[0]).toBe(1)
    expect(dsp.frame(12)[1]).toBe(.75)
    dsp.up(2,16)
    expect(dsp.frame(16)[0]).toBe(0)
    expect(dsp.frame(28)[0]).toBe(.25)
  })
  it('smooths each transition, retains values on release and cancels future attacks',()=>{
    const p=defaultKeyboard()
    p.attack=128
    const dsp=noteProcessor(p,44100)
    dsp.push(strike(48,5,8))
    dsp.push(strike(71,9,12,2))
    dsp.push(strike(48,13,50,3))
    dsp.up(3,12)
    expect(dsp.frame(0)[0]).toBe(-1)
    expect(dsp.frame(5)[0]).toBe(0)
    const first=dsp.frame(9)[0]!
    expect(first).toBeGreaterThan(0)
    expect(first).toBeLessThan(.01)
    expect(dsp.frame(15)[0]!).toBeGreaterThan(first)
  })
})
describe('Envelope Controller',()=>{
  it('provides repeatable random modulation without clustering repeated notes',()=>{
    const series=()=>Array.from({length:4096},(_,i)=>strikeRandom(i+1,60))
    const a=series()
    expect(a).toEqual(series())
    const bins=new Array<number>(16).fill(0)
    for(const x of a)bins[Math.floor(16*x)]!++
    expect(bins.every(n=>n>180&&n<330)).toBe(true)
    const variation=a.slice(1).reduce((v,x,i)=>v+Math.abs(x-a[i]!),0)/(a.length-1)
    expect(variation).toBeCloseTo(1/3,1)
  })
  it('combines per-note axes with the global pad before a mapping and clips the result',()=>{
    const p=envelopePreset(2)
    const x=p.parts[0]!.curves[4]!
    x.points=[dot(0,.2),dot(1,.8)]
    p.x=.75
    const dsp=noteProcessor(p,44100)
    dsp.push({...strike(55,0,400),modX:.25})
    dsp.push({...strike(66,100,300,2),modX:1})
    expect(dsp.frame(0)[0]).toBeCloseTo(.5)
    expect(dsp.frame(128)[0]).toBeCloseTo(.8)
    expect(dsp.frame(301)[0]).toBe(0)
    x.points=[dot(0,.75),dot(1,.75)]
    const flat=noteProcessor(p,44100)
    flat.push(strike())
    expect(flat.frame(0)[0]).toBe(.5625)
  })
  it('routes key switches independently and evaluates XY crossfades without a note',()=>{
    const dsp=noteProcessor(envelopePreset(5),48000)
    dsp.push(strike(27,11,50))
    dsp.push(strike(31,48,150,2))
    expect(dsp.frame(12)[3]).toBe(1)
    expect(dsp.frame(49)[7]).toBe(1)
    expect(dsp.frame(51)[3]).toBe(0)
    const p=envelopePreset(6)
    p.x=1;p.y=0
    expect([...noteProcessor(p,48000).frame(0)].slice(0,4)).toEqual([0,1,0,0])
  })
  it('preserves sustain and decay indexes around point insertions and deletions',()=>{
    const p=defaultEnvelope(),curve=p.parts[0]!.curves[0]!
    insertNode(curve,.25,.73)
    expect(curve.options.slice(2)).toEqual([2,-1,3])
    removeNode(curve,1)
    expect(curve.options.slice(2)).toEqual([1,-1,2])
    removeNode(curve,2)
    expect(curve.options[4]).toBe(-1)
  })
})
describe('note controller formats and links',()=>{
  it('round trips every preset and rejects truncated or oversized declarations',()=>{
    const all=[...keyMaps.map((_,i)=>keyboardPreset(i)),...envelopeMaps.map((_,i)=>envelopePreset(i))]
    for(const p of all){
      const bytes=writeNoteController(p)
      expect(writeNoteController(reopen(p))).toEqual(bytes)
      expect(read(p.kind,bytes.subarray(0,-1))).toBeUndefined()
    }
    const bytes=writeNoteController(defaultEnvelope())
    new DataView(bytes.buffer).setInt32(408,0x7fffffff,true)
    expect(read('envctrl',bytes)).toBeUndefined()
    const bad=defaultEnvelope()
    bad.parts[0]!.curves[1]!.points[0]!.x=NaN
    expect(validNoteController(bad)).toBe(false)
    expect(()=>writeNoteController(bad)).toThrow()
  })
  it('retains historical versions unless a new field is used',()=>{
    const k=defaultKeyboard()
    k.version=0
    expect(writeNoteController(k)).toHaveLength(501)
    expect(reopen(k).version).toBe(0)
    k.values[126]=.75
    expect(reopen(k).version).toBe(2)
    k.version=1
    expect(writeNoteController(k)).toHaveLength(549)
    k.offValue=.25
    expect(writeNoteController(k)).toHaveLength(553)
    const e=defaultEnvelope()
    e.version=5
    expect(reopen(e).version).toBe(5)
    e.parts[7]!.high=99
    expect(reopen(e).version).toBe(6)
  })
  it('retains links across FLP, drops deleted sources and isolates changes from undo history',()=>{
    const p=newProject()
    const c=addChannel(p,'envctrl','Modulation')
    const k=addChannel(p,'keyctrl','Keys')
    p.patterns[0]!.notes.push({...stepNote(c.id,2),modX:.25,modY:.75},stepNote(k.id,4))
    const src={source:0,slot:0,channel:c.id,output:'art8'} as const
    const t={insert:1,target:'volume'} as const
    expect(setController(p,t,src)).toBe(true)
    expect(setController(p,t,{...src,channel:k.id})).toBe(false)
    expect(setController(p,{insert:2,target:'pan'},{...src,channel:k.id,output:'velocity'})).toBe(true)
    const q=importSequence(exportFlp(parseProject(p)),'Envelope.flp').project
    expect(parseProject(q).controllers?.map(v=>v.output).sort()).toEqual(['art8','velocity'])
    expect(q.patterns[0]!.notes[0]!.modX).toBe(.25)
    const draft=cloneProject(p)
    const copy=draft.channels.find(x=>x.id===c.id)!.controller!
    if(copy.kind!=='envctrl')throw new Error('Missing envelope')
    copy.parts[0]!.curves[0]!.points[1]!.y=.25
    expect(copy).not.toEqual(c.controller)
    removeChannel(draft,c.id)
    updateTargets(draft)
    expect(draft.controllers?.map(x=>x.output)).toEqual(['velocity'])
    expect(p.controllers).toHaveLength(2)
  })
})
