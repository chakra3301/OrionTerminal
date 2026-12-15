import { describe, expect, it } from 'vitest'
import { findReferences, type LibraryEntry } from './library'
import { rememberReference } from './formatsReference'
import { makeChannel } from './model'

const audio=(relative:string):LibraryEntry=>({relative,name:relative.split('/').at(-1)!,
  file:async()=>{throw new Error('Matching must not open files.')}})

describe('Sample reference disambiguation',()=>{
  it('matches only a unique longest folder suffix in the chosen catalog',()=>{
    const c=makeChannel('sample','Drum',1)
    c.source='Snare.wav'
    const catalog=['Packs/Kit/Drums/Snare.wav','Song/Drums/Snare.wav','Loose/snare.WAV'].map(audio)
    expect(findReferences([c],catalog).ambiguous).toBe(1)
    rememberReference(c,'D:\\Studio\\kit\\DRUMS\\snare.wav')
    expect(findReferences([c],catalog).found.get(catalog[0]!)).toEqual([c.id])
    expect(JSON.stringify(c)).not.toContain('Studio')
    expect(findReferences([c],[...catalog,audio('Third/Kit/Drums/Snare.wav')]).ambiguous).toBe(1)
    expect(findReferences([structuredClone(c)],catalog).ambiguous).toBe(1)
    rememberReference(c,'D:\\Studio\\Kit\\..\\Snare.wav')
    expect(findReferences([c],catalog).ambiguous).toBe(1)
    expect(findReferences([c],[]).missing).toBe(1)
  })
})
