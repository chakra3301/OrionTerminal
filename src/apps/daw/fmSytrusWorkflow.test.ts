import { describe, expect, it } from 'vitest'
import { cloneFm, fmCoefficients, fmOperator, fmPatch, isFmSettings } from './fm'
import { emptyPartials, partialCycle } from './fmPartials'
import { fmLfoRate, fmMap, fmRelease, makeLfo, scaledFm } from './fmMotion'
import { fmKey, fmPosition, isFmParameter, setFmPosition } from './fmControl'
import { fmLfoValue } from './fmLfoDsp'
import { FmStrip } from './fmStrip'
import { addRouting } from './fmRouting'
import { exportFlEdits, exportFlp, exportFst, importSequence, inspectFlEdits, openFlSource } from './formats'
import { inflatePatch } from './formatsInflate'
import { readSytrus } from './formatsSytrus'
import { exportSytrus, patchSytrus } from './formatsSytrusEdit'
import { writeSytrus } from './formatsSytrusWriter'
import { flEvents } from './formatsFlReader'
import { Reader } from './formatsBinary'
import { chTarget } from './automation'
import { emptyProject, makeChannel } from './model'
import { parseProject } from './persistence'

const ramp=()=>Array.from({length:65},(_,i)=>i/64)
function synth(){
  const bank=emptyPartials()
  bank.levels[0]=1
  bank.levels[63]=.5
  bank.levels[255]=.25
  bank.phases[63]=.25
  bank.phases[255]=.75
  const op=fmOperator(1,1,{wave:'Draw',partials:bank,shape:128,points:partialCycle(bank,64,128)})
  const s=fmPatch([op],[],{native:true,filter:'lowpass',cutoff:1290,resonance:1,volume:1,unison:3})
  const routing=addRouting(s)
  const map=fmMap(op,1)
  map.lfo=makeLfo()
  map.velocity=ramp()
  map.key=ramp().reverse()
  map.unison=ramp()
  fmMap(op,3).lfo=makeLfo()
  fmMap(op,0).y=ramp()
  fmMap(routing.filters[0]!,2).key=ramp()
  return s
}

function song(){
  const p=emptyProject(),channel=makeChannel('fm','Details',1)
  channel.fm=synth()
  channel.modX=.125
  channel.tune=-7
  p.channels.push(channel)
  return p
}

function raw(bytes:Uint8Array){
  const reader=new Reader(bytes)
  reader.take(14)
  return [...flEvents(reader)].find(e=>e.id===213)!.payload
}

describe('Sytrus operator, articulation and modulation workflows',()=>{
  it('keeps the entire 256-partial bank separate from the small preview through FLP and FST',()=>{
    const p=song(),c=p.channels[0]!
    const {real,imag}=fmCoefficients(c.fm!.operators[0]!,0)
    expect(real[64]).toBeCloseTo(4/Math.PI**2,5)
    expect(real[256]).toBeCloseTo(-2/Math.PI**2,5)
    expect(imag[1]).toBeCloseTo(8/Math.PI**2,5)
    for(const file of [exportFst(p,c.id),exportFlp(p)]){
      const next=parseProject(importSequence(file,'Details').project)
      const after=next.channels[0]!
      expect(after).toMatchObject({tune:-7,modX:.125,voice:'fm'})
      const op=after.fm!.operators[0]!
      expect(op.partials).toEqual(c.fm!.operators[0]!.partials)
      expect(op.shape).toBe(128)
      expect(op.maps![1]).toMatchObject({velocity:ramp(),key:ramp().reverse(),unison:ramp()})
      expect(op.maps![0]!.y).toEqual(ramp())
      expect(after.fm!.routing!.filters[0]!.maps![2]!.key).toEqual(ramp())
      const again=importSequence(exportFlp(next),'copy.flp').project
      expect(again.channels[0]!.tune).toBe(-7)
      expect(raw(exportFlp(next))).toEqual(raw(file))
    }
  })
  it('keeps untouched state exact and patches only the inspected words, including on shared slice views',()=>{
    class Shared extends Uint8Array {
      override slice(start?:number,end?:number){return this.subarray(start,end)}
    }
    const bytes=writeSytrus(synth(),-6)
    const source=new Shared(bytes)
    const state=readSytrus(source,120)!
    const copy=cloneFm(state.fm)
    expect(exportSytrus(copy).bytes).toEqual(bytes)
    copy.operators[0]!.pan=.5
    const patched=patchSytrus(source,120,copy,{strict:true,x:.375})!
    expect(Uint8Array.from(source)).toEqual(bytes)
    expect(readSytrus(patched,120)).toMatchObject({shift:-6,modX:.375})
    const a=inflatePatch(bytes)!,b=inflatePatch(patched)!
    expect(a.byteLength).toBe(b.byteLength)
    const differences=Array.from({length:a.byteLength},(_,i)=>i)
      .filter(i=>a.getUint8(i)!==b.getUint8(i))
    expect(differences.every(i=>i>=36&&i<40||i>=760&&i<764)).toBe(true)
    expect(differences.length).toBeGreaterThan(0)
    copy.operators[0]!.maps![1]!.velocity![20]=.875
    expect(patchSytrus(source,120,copy,{strict:true})).toBeUndefined()
    const exchange=exportSytrus(copy)
    expect(readSytrus(exchange.bytes,120)!.fm.operators[0]!.maps![1]!.velocity![20]).toBe(.875)
    expect(patchSytrus(bytes.subarray(0,-4),120,copy,{})).toBeUndefined()
  })
  it('keeps muted harmonic banks silent and remembers phase before a partial is raised',()=>{
    const op=fmOperator(1,1,{wave:'Draw',partials:emptyPartials()})
    op.partials!.phases[1]=.375
    const s=readSytrus(writeSytrus(fmPatch([op])),120)!.fm
    expect(fmCoefficients(s.operators[0]!,0).energy).toBe(0)
    expect(s.operators[0]!.partials!.phases[1]).toBe(.375)
  })
  it('reconstructs the bipolar LFO including tension, skew and pulse width',()=>{
    expect(fmLfoValue(.2,0,0,0)).toBeCloseTo(.8)
    expect(fmLfoValue(.375,0,.5,0)).toBe(1)
    expect(fmLfoValue(.25,.5,1,0)).toBeCloseTo(.976,2)
    expect(fmLfoValue(.25,-.5,1,0)).toBeCloseTo(.024,2)
    expect(fmLfoValue(.5,0,0,-.5)).toBe(-1)
    expect(fmLfoValue(.5,0,0,.5)).toBe(1)
    for(const skew of [-1,1])for(const pulse of [-1,-.875,0,.875,1]){
      for(let i=0;i<128;i++)expect(Math.abs(fmLfoValue(i/128,.25,skew,pulse))).toBeLessThanOrEqual(1)
    }
  })
  it('rejects damaged motion data and shares no control points between copies',()=>{
    const s=synth(),copy=cloneFm(s)
    const op=copy.operators[0]!,map=op.maps![1]!
    map.lfo!.amount.points[0]!.level=.9
    op.partials!.phases[255]=.125
    expect(s.operators[0]!.maps![1]!.lfo!.amount.points[0]!.level).toBe(.625)
    expect(s.operators[0]!.partials!.phases[255]).toBe(.75)
    expect(isFmSettings(copy)).toBe(true)
    map.unison!.pop()
    expect(isFmSettings(copy)).toBe(false)
    expect(isFmSettings(s)).toBe(true)
    op.partials!.levels[44]=Infinity
    map.unison=ramp()
    expect(isFmSettings(copy)).toBe(false)
  })
  it('uses tempo, global ADSR and local ADSR on source segments without altering the source envelope',()=>{
    const e={bpm:120,hold:2,loop:-1,knobs:[.25,.5,.625,1],
      points:[0,1,.5,0].map((level,time)=>({time,level,shape:0,tension:0}))}
    const s={stages:[1,.75,.375,.25,.5,.5,.5,.5]}
    const scaled=scaledFm(e,s,false,60)
    expect(scaled.points.map(p=>p.time)).toEqual([0,2,5,7])
    expect(scaled.points[2]!.level).toBe(.5)
    const bus=scaledFm(e,s,true,120)
    expect(bus.points.map(p=>p.time)).toEqual([0,.5,1.5,3.5])
    expect(bus.points[2]!.level).toBe(.75)
    expect(e.points[2]).toMatchObject({time:2,level:.5})
    expect(fmRelease(fmPatch([fmOperator(1,1,{volumeEnv:e})],[],s),60)).toBe(2)
    expect(fmLfoRate(45819/65536)).toBeCloseTo(2,3)
    expect(fmLfoRate(50745/65536)).toBeCloseTo(4,3)
  })
  it('schedules next-key changes and maps signed operator levels',()=>{
    const s=synth()
    const strip=new FmStrip({} as BaseAudioContext,s)
    const attack=strip.control('sy3')
    attack(0,1,false)
    attack(1,3,false)
    expect(strip.snapshot(s,0)).toBe(s)
    expect(fmPosition(strip.snapshot(s,1.5),3)).toBe(.25)
    expect(s.stages).toBeUndefined()
    expect(isFmParameter('sy225')).toBe(true)
    expect(isFmParameter('sy0225')).toBe(false)
    setFmPosition(s,225,.25)
    expect(s.operators[4]).toMatchObject({level:.5,inverted:true})
    expect(fmPosition(s,225)).toBe(.25)
    expect(fmPosition(readSytrus(writeSytrus(s),120)!.fm,225)).toBe(.25)
  })
  it('round-trips normalized automation clips and pattern events for operators, LFOs and every filter',()=>{
    const p=song(),c=p.channels[0]!
    const ids=[0,3,21,35,36,37,38,51,225,328,329,402,476]
    const points=[{step:0,value:.25},{step:8,value:.75}]
    p.automation=ids.map(id=>({id:'lane'+id,insert:c.insert,target:chTarget(c.id,fmKey(id)),points}))
    p.patterns[0]!.events=p.automation.map(l=>({...l,id:'events'+l.id}))
    const back=parseProject(importSequence(exportFlp(p),'lanes.flp').project)
    for(const list of [back.automation,back.patterns[0]!.events!]){
      expect(list).toHaveLength(ids.length)
      for(const id of ids){
        const lane=list.find(l=>l.target.endsWith(':'+fmKey(id)))!
        expect(lane.points[0]!.value).toBeCloseTo(.25,2)
        expect(lane.points.at(-1)!.value).toBeCloseTo(.75,2)
      }
    }
  })
  it('writes an edited original FLP atomically, blocking structural replacements',()=>{
    const {project,source}=openFlSource(exportFlp(song()),'source.flp')
    const c=project.channels[0]!
    c.modX=.25
    c.fm!.operators[0]!.pan=-.5
    setFmPosition(c.fm!,35,.5)
    setFmPosition(c.fm!,36,.25)
    setFmPosition(c.fm!,37,1)
    setFmPosition(c.fm!,38,.75)
    setFmPosition(c.fm!,328,.75)
    expect(inspectFlEdits(source,project)).toMatchObject({blocked:[]})
    const after=importSequence(exportFlEdits(source,project),'edited.flp').project.channels[0]!
    expect(after.modX).toBe(.25)
    expect(after.fm!.operators[0]!.pan).toBe(-.5)
    expect(fmPosition(after.fm,35)).toBe(.5)
    expect(after.fm!.operators[0]!.maps![1]!.lfo).toMatchObject({shape:-.5,skew:1,pulse:56/128})
    expect(fmPosition(after.fm,328)).toBeCloseTo(.75)
    c.fm!.operators[0]!.enabled=false
    expect(()=>exportFlEdits(source,project)).toThrow(/original instruments/)
  })
})
