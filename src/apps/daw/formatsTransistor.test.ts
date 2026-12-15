import { describe, expect, it } from 'vitest'
import { chTarget, changeMixer } from './automation'
import { exportFlp, exportFst, exportFlPreset, importSequence, openFlPresetSource, presetChannelValues } from './formats'
import { readTransistor, writeTransistor } from './formatsTransistor'
import { emptyProject, makeChannel } from './model'
import { parseProject } from './persistence'
import { bassPreset, bassPresets, cloneTransistor, defaultTransistor, isTransistorPatch, transistorNames, transistorValues } from './transistor'
import { bassPitch, phraseEvents } from './transistorAudio'
import { transistorPattern } from './transistorSequence'

describe('Transistor Bass',()=>{
  it('keeps separate edit and saved buffers, shared assignments and sequence timing',()=>{
    const patch=defaultTransistor()
    for(const i of bassPresets.keys())patch.tones[i]=bassPreset(i)
    patch.selected=44
    patch.programs[44]={tone:4,phrase:60,transpose:12}
    patch.phrases[60]!.swing=.37
    patch.phrases[60]!.gate=.875
    patch.phrases[60]!.length=12
    patch.phrases[60]!.name='Two · ✧'
    transistorValues(patch)[2]=.625
    const bytes=writeTransistor(patch),out=readTransistor(bytes)!
    expect(isTransistorPatch(out)).toBe(true)
    expect(out.programs[44]).toEqual(patch.programs[44])
    expect(out.phrases[60]).toEqual(patch.phrases[60])
    expect(out.tones[4]!.values[2]).toBe(.625)
    expect(out.tones[4]!.saved![2]).toBeCloseTo(bassPreset(4).values[2]!)
    expect(Buffer.from(writeTransistor(out)).equals(Buffer.from(bytes))).toBe(true)
    const clone=cloneTransistor(out)
    clone.phrases[60]!.steps[0]!.pitch=99
    transistorValues(clone)[2]=.125
    expect(out.phrases[60]!.steps[0]!.pitch).toBe(48)
    expect(out.tones[4]!.values[2]).toBe(.625)
  })
  it('round-trips every automation address, pattern events and original preset edits',()=>{
    const project=emptyProject(),c=makeChannel('transistor','Resonant',1)
    project.channels.push(c)
    const lane=(i:number)=>({id:String(i),target:chTarget(c.id,`acid${i}`),insert:1,
      points:[{step:0,value:.125},{step:14,value:.875}]})
    project.automation=transistorNames.map((_,i)=>lane(i))
    project.patterns[0]!.events=[lane(0),lane(8)]
    const loaded=parseProject(importSequence(exportFlp(project),'bank.flp').project)
    expect(loaded.automation.map(a=>a.target.split(':').at(-1)).sort()).toEqual(transistorNames.map((_,i)=>'acid'+i).sort())
    expect(loaded.patterns[0]!.events?.map(e=>e.points[0]?.value)).toEqual([.125,.125])
    expect(loaded.channels[0]?.voice).toBe('transistor')
    const raw=exportFst(project,c.id)
    const source=openFlPresetSource(raw,'tone.fst')
    changeMixer(project,lane(2),.25)
    const values=presetChannelValues(source,c)!
    const fst=exportFlPreset(source,values)
    expect(values[2]).toBe(.25)
    expect(fst.length).toBe(raw.length)
    expect(importSequence(fst,'edited.fst').project.channels[0]?.transistor?.tones[60]?.values[2]).toBe(.25)
  })
  it('uses gate boundaries for seek, slides, swing and sending a trigger or flattened notes',()=>{
    const p=defaultTransistor(),s=p.phrases[60]!
    s.length=5;s.swing=.5;s.gate=.5
    const a=phraseEvents(s,120,0,.625)
    expect(a).toHaveLength(4)
    expect(a[1]!.start).toBe(1.25/8)
    expect(a[3]!.from).toBe(a[2]!.pitch)
    expect(a[2]!.end).toBe(a[3]!.start)
    expect(phraseEvents(s,120,.091,.01)).toHaveLength(0)
    expect(phraseEvents(s,120,.281,.02)).toMatchObject([{pitch:a[2]!.pitch}])
    expect(bassPitch(0)).toBe(-12)
    expect(bassPitch(1)).toBe(12)
    const notes=transistorPattern(p,'bass',1)
    expect(notes.notes).toHaveLength(4)
    expect(notes.notes[3]!.portamento).toBe(true)
    p.sequencer=true
    expect(transistorPattern(p,'bass',1).notes).toMatchObject([{length:5,pitch:60}])
  })
  it('rejects corrupted, truncated and unbounded banks',()=>{
    const p=defaultTransistor(),bytes=writeTransistor(p)
    expect(readTransistor(bytes.subarray(0,98000))).toBeUndefined()
    const v=new DataView(bytes.buffer)
    v.setUint32(2491,0x7fffffff,true)
    expect(readTransistor(bytes)).toBeUndefined()
    p.phrases[60]!.steps[0]!.pitch=128
    expect(()=>writeTransistor(p)).toThrow()
    expect(isTransistorPatch({...defaultTransistor(),tones:{128:bassPreset(0)}})).toBe(false)
  })
})
