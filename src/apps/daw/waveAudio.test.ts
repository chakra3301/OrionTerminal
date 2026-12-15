// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { createDrumKit, drumLayer, drumVoices } from './drumKit'
import { makeChannel } from './model'
import { drumHits, loadWave } from './waveAudio'

function kit() {
  return {...makeChannel('sample','Drums',1),drum:createDrumKit()}
}

describe('Drum hits in the waveform editor',()=>{
  it('starts with the active bank and skips silent and unresolved pads',async()=>{
    const ch=kit()
    ch.drum.bank=1
    const pad=ch.drum.pads[16]!
    pad.layers.push(drumLayer('sample'))
    expect(drumHits(ch)[0]!.index).toBe(0)
    pad.layers.push(drumLayer('clap'))
    expect(drumHits(ch)[0]!.index).toBe(16)
    pad.solo=true
    expect(drumHits(ch)).toHaveLength(1)
    pad.muted=true
    await expect(loadWave(ch)).rejects.toThrow(/No playable drum pads/)
  })
  it('offers a render for each velocity combination with length adjusted for pitch and trim',()=>{
    const ch=kit()
    const pad=ch.drum.pads[0]!
    pad.solo=true
    pad.layers.push({...drumLayer('sample'),sample:'data:audio/wav;base64,AAA=',min:48,duration:3,start:.25,end:.75,tune:-12})
    pad.layers.push({...drumLayer('hat'),min:80,max:95})
    const hits=drumHits(ch)
    expect(hits.map(h=>[h.steps,Math.round(h.velocity*127),drumVoices(ch,pad.pitch,h.velocity).length]))
      .toEqual([[8,47,1],[24,95,3],[24,127,2]])
  })
})
