import { zlibSync } from 'fflate'
import { Reader } from './formatsBinary'
import { flEvents } from './formatsFlReader'
import { inflatePatch } from './formatsInflate'
import { compressedPreset } from './formatsFlPresetCompression'
import { describe, expect, it } from 'vitest'
import { exportFlGeneratorEdit, exportFlPreset, exportFlp, exportFst, importSequence, listFlGenerators,
  openFlGenerator, openFlPresetSource, openFlSource, presetChannelValues, type FlPresetSource } from './formats'
import { emptyProject, makeChannel, type Voice } from './model'
import { exportAutomationPreset, importAutomationPreset } from './formatsAutomationPreset'

const word=(v:number)=>[v&255,(v>>>8)&255,(v>>>16)&255,v>>>24]
const ascii=(s:string)=>Array.from(new TextEncoder().encode(s))
const text=(s:string)=>ascii(s+'\0').flatMap(n=>[n,0])
const chunk=(tag:string,data:number[])=>[...ascii(tag),...word(data.length),...data]
const field=(id:number,data:number[])=>[id,data.length,...data]
const producer=field(199,[...ascii('25.2.1'),0])
const unknown=[...chunk('TEST',[171,3,5,131]),...chunk('FLdt',[172,...word(0xc0000042),5,255,1,1,2,3])]
const payload=[1,2,92,0,70,255,1,88,21,79]
const plugin=(name:string,data:number[])=>[
  ...field(201,text(name)),...field(212,Array<number>(52).fill(0)),...field(203,text('Display')),
  155,42,0,0,0,128,42,43,44,45,41,3,...field(213,data),
]
const file=(mode:number,data:number[])=>Uint8Array.from([
  ...chunk('FLhd',[mode,0,2,0,96,0]),...chunk('FLdt',producer),...unknown,...chunk('FLdt',data),
  ...chunk('TAIL',[1,72,3,226]),
])
const positions=(p:FlPresetSource)=>p.controls.map(c=>c.value)
const changes=(b:Uint8Array,copy:Uint8Array)=>Array.from(b.keys()).filter(i=>b[i]!==copy[i])

describe('Original preset preservation',()=>{
  it('changes only the selected level in a sampler or audio clip and refuses duplicate states',()=>{
    const levels=field(219,[...word(6400),...word(12800),...word(0)])
    for(const type of [0,4]){
      const raw=file(32,[64,3,0,21,type,...field(196,text('folder\\hit.wav')),...levels])
      const source=openFlPresetSource(raw,'level.fst')
      expect(source.plugin).toBe(type?'Audio Clip':'Sampler')
      expect(positions(source)).toEqual([.5,1,.5])
      const edited=exportFlPreset(source,[.5,.5,.5])
      expect(changes(raw,edited)).toHaveLength(1)
      expect(positions(openFlPresetSource(edited,'copy.fst'))).toEqual([.5,.5,.5])
      expect(exportFlPreset(source)).toEqual(raw)
      expect(()=>openFlPresetSource(file(32,[64,3,0,21,type,...levels,...levels]),'bad.fst')).toThrow()
    }
    const legacy=file(32,[64,3,0,21,0,...field(219,[...word(64),...word(128),...word(0)])])
    legacy.set(ascii('4.6.1\0\0'),24)
    expect(positions(openFlPresetSource(legacy,'old.fst'))).toEqual([.5,1,.5])
  })
  it('edits automation bounds while preserving curve data and copies meters without introducing a fake plugin payload',()=>{
    const p=emptyProject()
    const raw=exportAutomationPreset(p,{target:'volume',insert:0},[{step:0,value:0},{step:4,value:1}],'Sweep')
    const preset=openFlPresetSource(raw,'sweep.fst')
    expect(preset.plugin).toBe('Automation Clip')
    const result=exportFlPreset(preset,[.25,.75])
    expect(importAutomationPreset(result,'sweep.fst')!.points.map(x=>x.value)).toEqual([.25,.75])
    expect(exportFlPreset(preset)).toEqual(raw)
    const meter=file(48,[...field(201,text('Fruity dB Meter')),...field(212,Array<number>(52).fill(0))])
    const m=openFlPresetSource(meter,'meter.fst')
    expect(m.controls).toHaveLength(0)
    expect(exportFlPreset(m)).toEqual(meter)
    expect(()=>exportFlPreset(m,[1])).toThrow()
  })
  it('keeps an opaque FST inert and independent of the input, output and handle',()=>{
    const raw=file(48,plugin('Unlisted instrument',payload))
    const saved=raw.slice()
    const p=openFlPresetSource(raw,'source.fst')
    expect(p.controls).toEqual([])
    expect(JSON.stringify(p)).not.toContain(payload.join(','))
    expect(Object.isFrozen(p)).toBe(true)
    raw.fill(0)
    exportFlPreset(p).fill(1)
    expect(exportFlPreset(p,[])).toEqual(saved)
    expect(()=>exportFlPreset({...p})).toThrow()
    expect(()=>exportFlPreset(p,[.5])).toThrow()
    expect(()=>exportFlGeneratorEdit(p,[])).toThrow()
  })
  it('copies only generator records from a muted channel while retaining the exact state',()=>{
    const records=plugin('Inactive generator',payload)
    const {source}=openFlSource(file(0,[64,1,0,21,2,...records,0,0]),'demo.flp')
    const generators=listFlGenerators(source)
    expect(generators).toHaveLength(1)
    expect(generators[0]).toMatchObject({muted:true,plugin:'Inactive generator'})
    const p=openFlGenerator(source,generators[0]!.id)
    const fst=exportFlPreset(p)
    expect(Array.from(fst)).toEqual([...chunk('FLhd',[48,0,1,0,96,0]),...chunk('FLdt',[...producer,...records])])
    expect(openFlPresetSource(fst,'extracted.fst').plugin).toBe('Inactive generator')
  })
  it('writes one mapped control and nothing else to a project copy or a standalone FST',()=>{
    const controls=[...word(1),...word(0),...word(255),...word(100)]
    const block=plugin('BooBass',controls)
    const key=[...block,0,1]
    const raw=file(0,[64,0,0,21,2,...key,64,1,0,21,2,...key])
    const {source,project}=openFlSource(raw,'original.flp')
    const c=project.channels[1]!
    const preset=openFlGenerator(source,c.id)
    c.classic!.values[0]=1
    project.bpm=221
    const values=presetChannelValues(preset,c)!
    expect(values).toEqual([1,255/65535,100/65535])
    const copy=exportFlGeneratorEdit(preset,values)
    const offset=raw.length-12-2-chunk('TAIL',[1,72,3,226]).length
    expect(changes(raw,copy)).toEqual([offset,offset+1])
    const back=openFlSource(copy,'changed.flp')
    expect(back.project.channels[0]?.classic?.values[0]).toBe(0)
    expect(back.project.channels[1]?.classic?.values[0]).toBe(1)
    expect(back.project.bpm).not.toBe(project.bpm)
    const fst=file(48,block)
    const changed=exportFlPreset(openFlPresetSource(fst,'in.fst'),values)
    expect(changes(fst,changed)).toHaveLength(2)
    expect(importSequence(changed,'copy.fst').project.channels[0]?.classic?.values).toEqual(values)
    expect(exportFlGeneratorEdit(preset,positions(preset))).toEqual(raw)
    expect(()=>exportFlGeneratorEdit(preset,[-1,0,0])).toThrow()
    expect(()=>exportFlGeneratorEdit(preset,[0,NaN,1])).toThrow()
  })
  it('edits all available original positions without changing surrounding records or the state size',()=>{
    const voices:Voice[]=['osc3','mini','flex','flkeys','gms','sakura','sawer','toxic','boobass','kepler','keplerexo','simsynth','plucked','beepmap','poizone',
      'drumpad','fruitkick','bassdrum']
    for(const voice of voices) {
      const p=emptyProject(),c=makeChannel(voice,'tone',1)
      p.channels.push(c)
      const raw=exportFst(p,c.id)
      const source=openFlPresetSource(raw,'tone.fst')
      expect(source.controls.length,voice).toBeGreaterThan(0)
      expect(exportFlPreset(source,positions(source))).toEqual(raw)
      const edited=source.controls.map(c=>c.value>.5?0:1)
      const out=exportFlPreset(source,edited)
      expect(out.length).toBe(raw.length)
      expect(positions(openFlPresetSource(out,'edited.fst')),voice).toEqual(edited)
      expect(importSequence(out,'edited.fst').project.channels[0]?.voice).toBe(voice)
    }
  })
  it.each(['fm','ogun'] as const)('checks compressed %s controls, preserving every other decoded byte',voice=>{
    const p=emptyProject(),c=makeChannel(voice,'Tone',1)
    p.channels.push(c)
    const file=exportFlp(p)
    const {source}=openFlSource(file,'test.flp')
    const preset=openFlGenerator(source,listFlGenerators(source)[0]!.id)
    expect(preset.compressed).toBe(true)
    const values=positions(preset)
    expect(exportFlGeneratorEdit(preset,values)).toEqual(file)
    values[1]=.75
    const edited=exportFlGeneratorEdit(preset,values)
    const out=exportFlPreset(preset,values)
    const payload=(bytes:Uint8Array)=>{
      const reader=new Reader(bytes)
      reader.take(14)
      return [...flEvents(reader)].find(e=>e.id===213)!.payload
    }
    expect(payload(edited)).toEqual(payload(out))
    expect(positions(openFlPresetSource(out,'test.fst'))).toEqual(values)
    const back=openFlSource(edited,'result.flp')
    expect(positions(openFlGenerator(back.source,listFlGenerators(back.source)[0]!.id))).toEqual(values)
    const unpack=(b:Uint8Array)=>{
      const view=inflatePatch(payload(b),2*1024*1024,1024)!
      return new Uint8Array(view.buffer,view.byteOffset,view.byteLength)
    }
    expect(changes(unpack(file),unpack(edited))).toEqual([voice==='fm'?8:4])
    const raw=payload(file)
    const extra=new Uint8Array(raw.length+1)
    extra.set(raw)
    extra.set(raw.subarray(-4),extra.length-4)
    expect(compressedPreset(preset.plugin,extra)).toBeUndefined()
    const bad=raw.slice()
    bad[bad.length-1]=bad.at(-1)!^1
    expect(compressedPreset(preset.plugin,bad)).toBeUndefined()
    const zip=zlibSync(new Uint8Array(2*1024*1024+1))
    const tooBig=new Uint8Array(zip.length+4)
    tooBig.set(raw.subarray(0,4))
    tooBig.set(zip,4)
    expect(compressedPreset(preset.plugin,tooBig)).toBeUndefined()
  })
  it('keeps DX10 extension bytes and ignores mismatched revisions and ambiguous sources',()=>{
    const raw=[...word(1),...Array<number>(88).fill(0)]
    expect(openFlPresetSource(file(48,plugin('Fruity DX10',raw)),'DX.fst').controls.length).toBeGreaterThan(0)
    raw[0]=2
    expect(openFlPresetSource(file(48,plugin('Fruity DX10',raw)),'DX.fst').controls).toHaveLength(0)
    const c=plugin('BooBass',payload)
    expect(()=>openFlPresetSource(file(48,[...c,...c]),'bad.fst')).toThrow()
    expect(()=>openFlPresetSource(file(16,c),'score.fst')).toThrow()
    expect(()=>openFlPresetSource(file(48,c).slice(0,-2),'bad.fst')).toThrow()
    const p=emptyProject()
    p.channels.push(makeChannel('boobass','Test',1))
    expect(()=>openFlPresetSource(exportFlp(p),'wrong.fst')).toThrow()
    expect(listFlGenerators(openFlSource(file(0,[64,0,0,21,2,...c,...c]),'x.flp').source)).toEqual([])
  })
})
