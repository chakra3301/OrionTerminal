// @vitest-environment node
import { describe,expect,it } from 'vitest'
import { chTarget, fxTarget } from './automation'
import { bandTarget } from './insertEq'
import { faderGain } from './levels'
import { numericText, readTypedValue, valueScales } from './mixerValues'

describe('Mixer typed input',()=>{
  it('converts dB through the same fader taper, including digital silence',()=>{
    const [db,percent,norm]=valueScales('volume')
    expect(readTypedValue(db!,'0 dB')).toBeCloseTo(1,10)
    expect(faderGain(readTypedValue(db!,'-6,02')!)).toBeCloseTo(.5,4)
    expect(readTypedValue(db!,numericText(db!.read(0)))).toBe(0)
    expect(readTypedValue(percent!,'80%')).toBe(1)
    expect(readTypedValue(norm!,'.8')).toBe(1)
  })
  it('shares normalized positions across parameters and rejects bad or out of range input',()=>{
    const pan=valueScales('pan'),hz=valueScales(chTarget('a','cutoff')),band=valueScales(bandTarget(0,'frequency'))
    expect(readTypedValue(pan[0]!,'−42%')).toBe(-.42)
    expect(readTypedValue(hz[0]!,'2.5 kHz')).toBe(2500)
    expect(readTypedValue(band[0]!,'500 Hz')).toBe(500)
    expect(hz.at(-1)!.write(pan.at(-1)!.read(0))).toBeCloseTo(Math.sqrt(400000))
    for(const raw of ['','0xff','Infinity','-∞','1+3','1e3000','101','50.3.3'])expect(readTypedValue(pan[0]!,raw)).toBeUndefined()
    expect(readTypedValue(valueScales(fxTarget(0,'reverb','mix'))[0]!,'42%')).toBe(.42)
  })
})
