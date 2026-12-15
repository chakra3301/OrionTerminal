// @vitest-environment node
import { expect, it } from 'vitest'
import { cutList, equalCuts, moveCuts, onsetCuts, sliceAt, slices } from './waveSlices'
import { modify, type Region } from './waveData'

const sample=(length:number)=>({rate:44100,left:new Float32Array(length),right:new Float32Array(length)})

it('divides an odd-length sample without losing frames or inserting silence',()=>{
  const wave=sample(11)
  const cuts=equalCuts(wave,4)
  expect(cuts).toEqual([3,6,8])
  expect(cutList([11,0,5,4,5,-1],11)).toEqual([4,5])
  expect(slices(wave,cuts)).toEqual([[0,3],[3,6],[6,8],[8,11]])
  expect(sliceAt(wave,cuts,6)).toEqual([6,8])
})

it('finds separated stereo attacks and ignores quiet noise and nearby echoes',()=>{
  const wave=sample(44100)
  wave.left.fill(.0001)
  for (const start of [0,11025,22050,33075]) {
    wave.right.fill(.8,start,start+670)
    wave.left.fill(.2,start+880,start+1760)
  }
  const cuts=onsetCuts(wave,.6)
  expect(cuts).toHaveLength(3)
  cuts.forEach((cut,i)=>expect(Math.abs(cut-(i+1)*11025)).toBeLessThan(177))
  expect(onsetCuts(sample(1000),.6)).toEqual([])
})

it('keeps markers attached to PCM boundaries during editing',()=>{
  const region:Region={wave:sample(40),selection:[10,30],cuts:[5,12,25,37]}
  const edited=(op:'crop'|'reverse'|'cut'|'speed')=>moveCuts(region,modify(region,op,-12),op).cuts
  expect(edited('crop')).toEqual([2,15])
  expect(edited('cut')).toEqual([5,17])
  expect(edited('reverse')).toEqual([5,15,28,37])
  expect(edited('speed')).toEqual([5,14,40,57])
})
