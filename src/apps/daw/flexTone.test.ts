import { describe,expect,it } from 'vitest'
import { defaultFlex, flexMacros, flexMode, flexTone } from './flex'
import { flexLayerGain, flexNote, flexProfile, gmBands, gmRegisters } from './flexProfile'
import { flexChannel } from './flexTone'
import { makeChannel } from './model'

describe('Independent FLEX sound families',()=>{
  it('assigns calibrated bass registers and transient families',()=>{
    expect(flexProfile(defaultFlex('Mobile Tuned 808 Bass','808 Clean'))).toMatchObject({
      tone:'Bass',family:'trap',register:.25,spread:0,
    })
    expect(flexProfile(defaultFlex('Melodic Techno','BAS Lottunma'))).toMatchObject({
      tone:'Bass',family:'techno',register:.25,spread:0,
    })
    expect(flexProfile(defaultFlex('Olbaid Compendium','Crushspeak Now'))).toMatchObject({
      tone:'Bass',shape:'vowel',register:1,
    })
    const blip=flexProfile(defaultFlex('Mobile Synth Pluck','Synpluck Blip'))
    const square=flexProfile(defaultFlex('Mobile Synth Pluck','Synpluck Square'))
    expect(blip.fall).toBeGreaterThan(0)
    expect(blip.fall).toBeLessThan(square.fall)
    expect(blip.sustain).toBe(0)
    expect(flexTone(defaultFlex('General Midi Library','Pizzicato Strings'))).toBe('Pluck')
  })
  it('separates the three GM spectral levels, retaining the measured fader taper',()=>{
    const gm=defaultFlex('General Midi Library','Tinke Bell')
    expect(flexMode(gm)).toBe('midi')
    expect(flexMacros(gm).slice(0,3)).toEqual(['Low','Mid','High'])
    expect(gmBands('Bell').every(x=>x>0)).toBe(true)
    expect(flexLayerGain(0)).toBe(0)
    expect(flexLayerGain(1)).toBe(1)
    expect(flexLayerGain(.72)/flexLayerGain(.92)).toBeCloseTo(.44,1)
    expect(flexLayerGain(.5)).toBeCloseTo(.128,2)
  })
  it('keeps pitch references intact and distinguishes techno punch from generic release',()=>{
    const c=makeChannel('flex','Test',1)
    for(const [pack,preset] of [['Melodic Techno','PLK Shirin'],['Test','Demo Keys']] as const) {
      c.flex=defaultFlex(pack,preset)
      const before=flexChannel(c,0)
      c.flex.values[14]=1
      const after=flexChannel(c,0)
      expect(before.tune).toBe(after.tune)
      expect(c.sampler).toBeUndefined()
      if(pack==='Melodic Techno')expect(after.release).toBe(before.release)
      else expect(after.release).toBeGreaterThan(before.release)
    }
  })
  it('scales each register separately without changing key or persisted macro settings',()=>{
    const lo=gmRegisters('Bell',110),hi=gmRegisters('Bell',440)
    expect(20*Math.log10(hi[0]/lo[0])).toBeCloseTo(-16,1)
    expect(hi[1]).toBeGreaterThan(lo[1])
    expect(hi[2]).toBeGreaterThan(lo[2])
    for(const tone of ['Bell','Brass','Reed','Pluck','Keys'] as const) {
      expect(gmRegisters(tone,0)).toEqual(gmRegisters(tone,110))
      expect(gmRegisters(tone,20000)).toEqual(gmRegisters(tone,30000))
    }
    const patch=defaultFlex('Melodic Techno','BAS Lottunma')
    const high=flexNote(patch,1200),low=flexNote(patch,110)
    expect(high.fall).toBeLessThan(low.fall)
    expect(high.register).toBe(low.register)
    expect(patch).toEqual(defaultFlex('Melodic Techno','BAS Lottunma'))
    patch.values[18]=1
    expect(flexNote(patch,1200).fall).toBeGreaterThan(high.fall)
  })
  it('reduces the sensitivity of the vocal bass to soft strikes only',()=>{
    const patch=defaultFlex('Olbaid Compendium','Crushspeak Now')
    const reference=flexNote(patch,41,100/128).body
    expect(flexNote(patch,41).body).toBe(reference)
    expect(flexNote(patch,41,55/128).body/reference).toBeCloseTo(2.54,1)
    const gm=defaultFlex('General Midi Library','Flute')
    expect(flexNote(gm,440,1)).toEqual(flexNote(gm,440,.3))
  })
})
