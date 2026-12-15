// @vitest-environment node
import { expect, it, vi } from 'vitest'
import { drumVoices, validateDrumKit } from './drumKit'
import { sliceAudio, sliceKits } from './waveKit'
import { equalCuts } from './waveSlices'

vi.mock('./persistence',()=>({
  dataUrl:async(blob:Blob)=>'data:audio/wav;base64,'+btoa(String.fromCharCode(...new Uint8Array(await blob.arrayBuffer()))),
}))

it('maps up to 64 stereo slices to valid chromatic kits with one independent WAV per pad',async()=>{
  const wave={rate:44100,left:new Float32Array(640),right:new Float32Array(640).fill(.5)}
  const kits=await sliceKits(wave,equalCuts(wave,64),'Phrase',3,false)
  expect(kits).toHaveLength(2)
  for(const channel of kits) {
    expect(channel.insert).toBe(3)
    expect(validateDrumKit(channel.drum)).toBeGreaterThan(0)
    const hit=drumVoices(channel,60,1)
    expect(hit).toHaveLength(1)
    expect(hit[0]!.channel.sample).toMatch(/^data:audio\/wav;base64,UklG/)
    expect(channel.drum!.pads[0]!.layers[0]!.peaks?.[0]).toBe(.5)
    expect(channel.drum!.pads.at(-1)!.pitch).toBe(91)
  }
  expect(kits[1]!.drum!.pads[0]!.name).toBe('Slice 33')
  const small=(await sliceKits(wave,[320],'Phrase',3,true))[0]!
  expect(drumVoices(small,62,1)).toHaveLength(0)
  expect(sliceAudio(wave,[0,320],true).right[0]).toBe(0)
  expect(wave.right[0]).toBe(.5)
})
