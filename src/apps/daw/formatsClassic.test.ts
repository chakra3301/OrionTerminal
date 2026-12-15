import {describe,expect,it} from 'vitest'
import { chTarget, changeMixer, targetValue } from './automation'
import { analogFrequency, analogTune, keplerAttack, keplerRelease } from './classicOscillators'
import { classicVolume } from './classicAudio'
import { poiDepth, poiFeedback, poiHighpass, poiLowpass, poiMaxDelay, poiSteps, poiTime, poiWet } from './classicDelay'
import { legacyPatch } from './classicLegacy'
import { exoOctave, exoPitch, legacyVolume, pluckPeriod, simPitch } from './classicLegacyAudio'
import { classicControls, classicNames, cloneClassic, defaultClassic, isClassicPatch, type ClassicVoice } from './classicSynth'
import { toxicCoarse, toxicOffset, toxicTune } from './classicVoices'
import { exportFlp, exportFst, importSequence } from './formats'
import { readClassic, writeClassic } from './formatsClassic'
import { emptyProject, makeChannel } from './model'
import { parseProject } from './persistence'

describe('Classic instruments',()=>{
  it('validates SimSynth doubles, switch banks and the two Kepler Exo revisions',()=>{
    const exo=writeClassic(legacyPatch('keplerexo'))
    const v=new DataView(exo.buffer)
    expect(exo.length).toBe(793)
    v.setUint32(41,1,true)
    v.setInt32(661,23,true)
    v.setInt32(665,257,true)
    exo[745]=222
    const p=readClassic('Kepler Exo',exo)!
    expect(p.values.slice(151,153)).toEqual([1,1])
    const back=writeClassic(p)
    expect(back[745]).toBe(0)
    expect(back[41]).toBe(2)
    v.setInt32(665,258,true)
    expect(readClassic('Kepler Exo',exo)).toBeUndefined()
    const b=writeClassic(legacyPatch('simsynth'))
    const sim=new DataView(b.buffer)
    expect(b.length).toBe(564)
    sim.setFloat64(17*8,2.45,true)
    const s=readClassic('SimSynth',b)!
    expect(s.values[17]).toBeCloseTo(2.45/3,6)
    expect(writeClassic(s)).toEqual(b)
    sim.setFloat64(17*8,NaN,true)
    expect(readClassic('SimSynth',b)).toBeUndefined()
    const string=writeClassic(legacyPatch('plucked'))
    string[4]=129
    expect(readClassic('Plucked!',string)).toBeUndefined()
  })
  it('tracks independently measured oscillator, string and volume positions',()=>{
    expect([.25,.5,.75].map(exoOctave)).toEqual([-12,0,12])
    expect([0,.25,.5,.75,1].map(exoPitch)).toEqual([-48,-24,0,24,48])
    expect([0,.25,.5,.75,1].map(simPitch)).toEqual([-12,-6,0,6,12])
    expect(legacyVolume('keplerexo',1)).toBeCloseTo(.1551/.0293,1)
    expect([0,.25,.5,.75].map(x=>legacyVolume('keplerexo',x))).toEqual([0,.331,1,2.488])
    expect(44100/(pluckPeriod(880)+.5)).toBeCloseTo(873,0)
    expect(44100/(pluckPeriod(440)+.5)).toBeCloseTo(439,0)
  })
  it('preserves normalized parameters in FST and FLP projects',()=>{
    for(const kind of Object.keys(classicNames) as ClassicVoice[]){
      const p=emptyProject(),c=makeChannel(kind,'Tone',1)
      p.channels.push(c)
      const index=Number(Object.keys(classicControls[kind])[0])
      const dest={insert:1,target:chTarget(c.id,`classic${index}`)}
      changeMixer(p,dest,.64)
      expect(targetValue(p,dest)).toBe(.64)
      const wire=writeClassic(c.classic!)
      expect(readClassic(classicNames[kind],wire.slice(0,-2))).toBeUndefined()
      for(const [b,name] of [[exportFlp(p),'tone.flp'],[exportFst(p,c.id),'tone.fst']] as const) {
        const {project,warnings}=importSequence(b,name)
        const next=parseProject(project).channels[0]!
        expect(next.voice).toBe(kind)
        expect(warnings.join(' ')).toContain('Orion synthesis')
        expect(writeClassic(next.classic!)).toEqual(wire)
      }
    }
  })
  it('preserves an unassigned PoiZone matrix selector without treating it as an invalid synth',()=>{
    const patch=defaultClassic('poizone')
    const bytes=writeClassic(patch),v=new DataView(bytes.buffer)
    v.setFloat32(316,-1,true)
    const loaded=readClassic('PoiZone',bytes)!
    expect(loaded.unassigned).toBe(true)
    expect(loaded.values[76]).toBe(0)
    expect(writeClassic(loaded)).toEqual(bytes)
    v.setFloat32(316,-2,true)
    expect(readClassic('PoiZone',bytes)).toBeUndefined()
  })
  it('decodes old and new numeric banks and rejects invalid wavetable or modulation data',()=>{
    const p=defaultClassic('toxic')
    p.spectra=Array.from({length:8},()=>new Array<number>(256).fill(0))
    p.spectra[5]![255]=.75
    p.matrix=Array.from({length:8},()=>[2,103,.25])
    p.name='Carrier β'
    const b=writeClassic(p,false)
    const loaded=importSequence(b,'carrier.tbio').project.channels[0]!
    expect(loaded.classic?.name).toBe(p.name)
    expect(loaded.classic?.spectra).toEqual(p.spectra)
    expect(loaded.classic?.matrix).toEqual(p.matrix)
    const copy=cloneClassic(loaded.classic!)
    copy.spectra![5]![255]=0
    expect(loaded.classic!.spectra![5]![255]).toBe(.75)
    copy.values[3]=1.1
    expect(isClassicPatch(copy)).toBe(false)
    expect(()=>writeClassic(copy)).toThrow()
    const old=b.slice(0,9914)
    old[0]=111
    expect(readClassic('Toxic Biohazard',old)?.matrix).toEqual(p.matrix)
    new DataView(old.buffer).setFloat32(68,Infinity,true)
    expect(()=>importSequence(old,'bad.tbio')).toThrow()
    new DataView(b.buffer).setInt16(20,294,true)
    expect(readClassic('Toxic Biohazard',b)).toBeUndefined()
    expect(()=>writeClassic(defaultClassic('sakura'),false)).toThrow()
  })
  it('matches measured PoiZone delay divisions, bounded stereo feedback and frequency tapers',()=>{
    expect([0,.14,.15,.28,.29,.42,.43,.57,.58,.71,.72,.85,.86,.99,1].map(poiSteps))
      .toEqual([1,1,2,2,3,3,4,4,5,5,6,6,7,7,8])
    expect(poiTime(.42,120)).toBe(.375)
    expect(poiTime(.59,120)).toBe(.625)
    expect(poiTime(.42,90)).toBe(.5)
    expect(poiTime(.42,160)).toBe(.28125)
    expect(poiTime(1,10)).toBe(poiMaxDelay)
    expect(poiDepth(1)*2).toBe(.005)
    expect(poiFeedback(.5)).toBeCloseTo(.485,3)
    expect(poiFeedback(1)).toBeLessThan(1)
    expect(poiWet(.5)).toBeCloseTo(.289,3)
    expect(poiWet(.75)).toBeCloseTo(.65,3)
    expect(poiHighpass(.5)).toBe(316)
    expect(poiLowpass(.5)).toBe(1964)
  })
  it('preserves PoiZone control state and both Playlist and pattern automation',()=>{
    const p=emptyProject(),c=makeChannel('poizone','Synth',1)
    p.channels.push(c)
    const controls=[18,19,31,32,33,34,35,36,37,38]
    const lane=(i:number)=>({insert:1,id:'lane'+i,target:chTarget(c.id,`classic${i}`),
      points:[{step:0,value:i===31?0:.25},{step:8,value:1}]})
    p.automation=controls.map(lane)
    p.patterns[0]!.events=controls.map(i=>({...lane(i),id:'event'+i}))
    const project=parseProject(importSequence(exportFlp(p),'echo.flp').project)
    const copy=project.channels[0]!
    for(const i of controls){
      const target=chTarget(copy.id,`classic${i}`)
      expect(classicControls.poizone[i]).toBeTruthy()
      expect(copy.classic!.values[i]).toBeCloseTo(c.classic!.values[i]!,5)
      for(const rows of [project.automation,project.patterns[0]!.events!]){
        const lane=rows.find(a=>a.target===target)
        expect(lane?.points[0]?.value).toBe(i===31?0:.25)
        expect(lane?.points.at(-1)?.value).toBe(1)
      }
    }
  })
  it('round-trips bass EQ automation points and parameter numbers',()=>{
    const p=emptyProject(),c=makeChannel('boobass','Bass',1)
    p.channels.push(c)
    p.automation=[0,1,2].map(i=>({insert:1,target:chTarget(c.id,`classic${i}`),id:'band'+i,
      points:[{step:0,value:i*.25},{step:8,value:1-i*.25}]}))
    const back=parseProject(importSequence(exportFlp(p),'eq.flp').project)
    expect(back.automation).toHaveLength(3)
    expect(back.automation.map(a=>a.target)).toEqual([0,1,2].map(i=>chTarget(back.channels[0]!.id,`classic${i}`)))
    expect(back.automation[1]?.points.map(pt=>pt.value)).toEqual([.25,.75])
  })
  it('retains the stereo controls on both Kepler revisions and skips legacy Sawer sentinels',()=>{
    const preset=defaultClassic('kepler')
    preset.values.splice(34,5,0,0,1,.25,.75)
    const b=writeClassic(preset)
    expect(b.length).toBe(181)
    const old=b.slice(0,-3)
    old[4]=old.length-12
    old[25]=2
    expect(readClassic('Kepler',old)?.values.slice(34)).toEqual([0,0,1,.25,.75])
    preset.values[35]=.75
    const long=writeClassic(preset)
    expect(long.length).toBe(189)
    expect(readClassic('Kepler',long)?.values.slice(34)).toEqual([0,.75,1,.25,.75])
    new DataView(old.buffer).setFloat32(33,-.5,true)
    expect(readClassic('Kepler',old)).toBeUndefined()
    const sawer=writeClassic(defaultClassic('sawer')).fill(255,384,396)
    expect(readClassic('Sawer',sawer)?.values.slice(-3)).toEqual([0,0,0])
    sawer[384]=0
    expect(readClassic('Sawer',sawer)).toBeUndefined()
    expect([0,.5,1].map(n=>analogTune('kepler',n))).toEqual([-12,0,12])
    expect(analogTune('poizone',.25)).toBe(-12)
    expect(analogFrequency(1)).toBe(18600)
    expect(keplerAttack(.5)).toBeCloseTo(.2345)
    expect(keplerRelease(.5)).toBeCloseTo(.15925)
  })
  it('matches measured Toxic coarse, fine offset and output ratios',()=>{
    const values=[.25,.375,.4375,.47,.5,.52,.54,.56,.578,.625,.66,.75,.875]
    expect(values.map(toxicCoarse)).toEqual([-49,-24,-12,-5,0,3,7,11,15,24,31,49,74])
    expect(toxicTune(.75)).toBe(12)
    expect(toxicOffset(.75)).toBe(125)
    expect(toxicOffset(.25)).toBe(-125)
    expect(toxicOffset(.93)+261.6256).toBeCloseTo(2143,0)
    expect(classicVolume(.75,'toxic')/classicVolume(.45,'toxic')).toBeCloseTo(.02701/.00340,1)
  })
})
