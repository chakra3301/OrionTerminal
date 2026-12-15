import { describe, expect, it } from 'vitest'
import {
  cloneFm, defaultFm, fmCoefficients, fmFrequency, fmGraph, fmLevel, fmMatrix, fmOperator,
  fmPatch, fmWaveform, fmWaves, isFmSettings,
} from './fm'
import { algorithms, fmPresets, userPresets } from './fmPresets'

describe('FM Operator',()=>{
  it('keeps every preset valid and clones drawings and routing across history entries',()=>{
    for(const patch of Object.values(fmPresets)){
      expect(isFmSettings(patch)).toBe(true)
      const copy=cloneFm(patch)
      expect(copy).toEqual(patch)
      expect(copy.operators[0]).not.toBe(patch.operators[0])
      expect(copy.matrix[0]).not.toBe(patch.matrix[0])
      expect(fmGraph(patch).active.size).toBeGreaterThan(0)
    }
    const patch=fmPresets['Lead · Folded glass']!
    const copy=cloneFm(patch)
    copy.operators[0]!.points![0]=.5
    expect(patch.operators[0]!.points![0]).toBe(0)
  })

  it('rejects unbounded or malformed matrices, tuning, oscillators and custom waves',()=>{
    for(const m of [null,{}, {matrix:[]},{matrix:new Array(6)},{operators:[]},{unison:2.5},
      {unison:4},{phaseRandom:-1},{filter:'allpass'},{cutoff:22000},{resonance:NaN},{sweep:-7}]){
      expect(isFmSettings(!m||Object.keys(m).length===0?m:{...defaultFm,...m})).toBe(false)
    }
    for(const fields of [{wave:'bogus'},{fine:101},{ratio:0},{fixed:1},{frequency:16001},{level:Infinity},
      {attack:-1},{decay:0},{points:[1]},{points:Array(64).fill(-1.2)}]){
      const patch=cloneFm(defaultFm)
      Object.assign(patch.operators[0]!,fields)
      expect(isFmSettings(patch)).toBe(false)
    }
    const patch=cloneFm(defaultFm)
    patch.matrix[3]![5]=1.1
    expect(isFmSettings(patch)).toBe(false)
    patch.matrix[3]!.pop()
    expect(isFmSettings(patch)).toBe(false)
  })

  it('follows modulation back from carriers and removes unused branches when muted',()=>{
    const patch=fmPatch([fmOperator(1,1)],[[2,1,.5],[3,2,-.35],[4,5,.8],[6,6,.6]])
    expect([...fmGraph(patch).active]).toEqual([0,1,2])
    patch.operators[1]!.enabled=false
    expect([...fmGraph(patch).active]).toEqual([0])
    patch.operators[1]!.enabled=true
    patch.depth=0
    expect([...fmGraph(patch).active]).toEqual([0])
  })

  it('retains all six operators with the factory algorithms and isolates cycles',()=>{
    for(const {out,routes} of Object.values(algorithms)){
      const graph=fmGraph(fmPatch(out.map(n=>fmOperator(1,n)),routes))
      expect(graph.active.size).toBe(6)
      expect(graph.feedback.size).toBe(0)
    }
    const patch=fmPatch([fmOperator(1,1)],[[1,1,.1],[2,1,.2],[1,2,.3],[4,4,.5]])
    expect([...fmGraph(patch).feedback]).toEqual([0,1])
    patch.matrix=fmMatrix(Array.from({length:36},(_,i)=>[Math.floor(i/6)+1,i%6+1,.5]))
    expect(fmGraph(patch).feedback.size).toBe(21)
  })

  it('computes bounded band-limited waveforms with harmonic phase rotation and DC removal',()=>{
    for(const wave of fmWaves){
      const o=fmOperator(1,1,{wave})
      expect(fmWaveform(wave).every(x=>Math.abs(x)<=1)).toBe(true)
      const {imag,real,energy}=fmCoefficients(o,.5)
      expect(energy).toBeGreaterThan(.01)
      expect(imag[0]).toBe(0)
      expect(real[0]).toBe(0)
      expect(imag.length).toBe(32)
    }
    const o=fmOperator(1,1,{wave:'Draw',points:fmWaveform('Sine')})
    expect(fmCoefficients(o,0).imag[1]).toBeCloseTo(1)
    expect(fmCoefficients(o,.25).real[1]).toBeCloseTo(1)
    expect(fmCoefficients(o,.5).imag[1]).toBeCloseTo(-1)
    expect(fmCoefficients({...o,points:Array(64).fill(.6)},0).energy).toBeLessThan(1e-12)
  })

  it('combines ratio or fixed frequency, detune and cents, and chases the attack and decay',()=>{
    const o=fmOperator(.5,1,{fine:15,attack:.2,decay:.5,sustain:.35})
    expect(fmFrequency(o,440,-15)).toBe(220)
    expect(fmFrequency({...o,fixed:true,frequency:331},880,5)).toBeCloseTo(331*2**(20/1200))
    expect(fmLevel(o,.1)).toBeCloseTo(.5)
    expect(fmLevel(o,.2)).toBeCloseTo(1)
    expect(fmLevel(o,.7)).toBeCloseTo(.35+.65*Math.exp(-5))
    expect(fmLevel({...o,attack:0},0)).toBe(1)
  })

  it('validates and bounds the local preset library',()=>{
    const p={name:'My sound',patch:defaultFm}
    expect(userPresets(JSON.stringify([null,{name:'invalid',patch:{}},p]))).toEqual([p])
    expect(userPresets(JSON.stringify(Array(100).fill(p)))).toHaveLength(96)
    expect(userPresets('{invalid')).toEqual([])
    expect(userPresets(' '.repeat(1_250_001))).toEqual([])
  })
})
