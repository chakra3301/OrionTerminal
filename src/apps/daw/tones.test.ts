import { describe, expect, it } from 'vitest'
import { isValidEffect } from './fx'
import { emptyProject } from './model'
import { parseProject } from './persistence'
import { auditionTone, factoryTones, mixerPresets, soundById, userTones } from './tones'
import { miniFactory, miniPresetKey } from './miniPresets'

describe('Browser presets',()=>{
  it('addresses every tone and effect and round trips channel settings',()=>{
    const p=emptyProject()
    expect(factoryTones.length).toBeGreaterThan(45)
    expect(mixerPresets.length).toBeGreaterThan(90)
    for(const patch of factoryTones){
      const ch=auditionTone(patch)
      expect(soundById(patch.id),patch.name).toBe(patch)
      p.channels.push(ch)
    }
    expect(parseProject(JSON.parse(JSON.stringify(p))).channels).toEqual(p.channels)
    for(const patch of mixerPresets){
      expect(soundById(patch.id),patch.name).toBe(patch)
      const fx=patch.patch()
      expect(isValidEffect(fx),patch.id).toBe(true)
      expect(patch.patch().params).not.toBe(fx.params)
    }
  })
  it('creates independent presets, including custom banks and invalid storage',()=>{
    const tones=userTones(key=>key===miniPresetKey?JSON.stringify(miniFactory.slice(0,2)):'')
    expect(tones).toHaveLength(2)
    const first=tones[0]!
    expect(first.user).toBe(true)
    expect(auditionTone(first).mini).not.toBe(auditionTone(first).mini)
    expect(userTones(()=>{throw new Error('disabled')})).toEqual([])
    expect(soundById('setting.unknown')).toBeUndefined()
  })
})
