import { describe, expect, it } from 'vitest'
import {
  buildTable, cloneOsc3, defaultOsc3, initialPoints, isOsc3Settings,
  osc3Presets, oscillatorSide, waveNames,
} from './synth'

describe('Three Oscillator', () => {
  it('validates every preset and keeps custom drawings independent across history entries', () => {
    for (const preset of Object.values(osc3Presets)) {
      const copy=cloneOsc3(preset)
      expect(isOsc3Settings(copy)).toBe(true)
      expect(copy).toEqual(preset)
      expect(copy.oscillators[0]).not.toBe(preset.oscillators[0])
    }
    const preset=osc3Presets['Folded wire']!
    const copy=cloneOsc3(preset)
    copy.oscillators[0]!.points![0]=.9
    expect(preset.oscillators[0]!.points![0]).toBe(0)
  })

  it('rejects unknown waveforms, missing rows, invalid tuning and malformed drawings', () => {
    expect(isOsc3Settings(null)).toBe(false)
    expect(isOsc3Settings({...defaultOsc3,oscillators:[]})).toBe(false)
    expect(isOsc3Settings({...defaultOsc3,phaseRandom:-1})).toBe(false)
    for(const patch of [{wave:'unknown'},{coarse:1.5},{pan:2},{fine:NaN},{detune:101},
      {phase:181},{invert:1},{level:Infinity},{points:[0]},{points:Array(64).fill(1.1)}]) {
      const settings=cloneOsc3(defaultOsc3)
      Object.assign(settings.oscillators[0]!,patch)
      expect(isOsc3Settings(settings)).toBe(false)
    }
  })

  it('replays every waveform with bounded, non-silent samples and no DC on periodic waves', () => {
    for(const wave of waveNames) {
      const osc={...defaultOsc3.oscillators[0]!,wave}
      const signal=buildTable(osc,32)
      const second=buildTable(osc,32)
      expect(signal.every((v,i)=>v===second[i] && Math.abs(v)<=1)).toBe(true)
      expect(signal.some(v=>v>.5)).toBe(true)
      if(wave!=='Noise')expect(signal.reduce((sum,v)=>sum+v,0)/signal.length).toBeCloseTo(0,6)
    }
  })

  it('suppresses harmonics above the requested band and preserves the fundamental', () => {
    const square={...defaultOsc3.oscillators[0]!,wave:'Square' as const}
    const highest=buildTable(square,1)
    const rich=buildTable(square,16)
    const sine=buildTable({...square,wave:'Sine'},1)
    expect(highest.every((v,i)=>Math.abs(sine[i]!-v)<1e-6)).toBe(true)
    expect(rich.some((v,i)=>Math.abs(sine[i]!-v)>.2)).toBe(true)
  })

  it('reconstructs a hand-drawn sine and removes the constant component of a flat drawing', () => {
    const drawn={...defaultOsc3.oscillators[0]!,wave:'Draw' as const,points:initialPoints}
    const sine=buildTable(defaultOsc3.oscillators[0]!,1)
    expect(buildTable(drawn,31).every((v,i)=>Math.abs(v-sine[i]!)<1e-6)).toBe(true)
    expect(buildTable({...drawn,points:Array(64).fill(.7)},31).every(v=>v===0)).toBe(true)
  })

  it('uses semitones and cents, preserves phase separation when randomized and supports hard pan', () => {
    const s=cloneOsc3(defaultOsc3)
    s.phaseRandom=.5
    Object.assign(s.oscillators[0]!,{phase:180, coarse:12, fine:50, detune:100, pan:-1, invert:true})
    const left=oscillatorSide(s,0,false,440,'a')
    const right=oscillatorSide(s,0,true,440,'a')
    expect(left).toEqual(oscillatorSide(s,0,false,440,'a'))
    expect(left.frequency).toBeCloseTo(1760*2**(.5/12))
    expect(right.frequency).toBeCloseTo(1760*2**(1.5/12))
    expect(right.phase-left.phase).toBeCloseTo(.5)
    expect(right.amount).toBe(0)
    expect(left.polarity).toBe(-1)
    expect(left.phase).not.toBe(oscillatorSide(s,0,false,440,'b').phase)
  })
})
