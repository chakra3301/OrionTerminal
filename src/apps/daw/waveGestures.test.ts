// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { pasteAudio, revealFrame, scrubGrain, stepSelection } from './waveGestures'
import type { Region } from './waveData'

const src:Region={wave:{left:Float32Array.of(1,2,3,4,5,6),right:Float32Array.of(-1,-2,-3,-4,-5,-6),rate:48000},selection:[1,4],cuts:[1,2,3,4]}
const audio={left:Float32Array.of(8,9),right:Float32Array.of(0,7),rate:48000}
describe('Edison precise edits',()=>{
  it('inserts, overwrites, mixes or splices while retaining marker alignment',()=>{
    const inserted=pasteAudio(src,audio,'insert')
    expect([...inserted.wave.left]).toEqual([1,8,9,2,3,4,5,6])
    expect(inserted.cuts).toEqual([3,4,5,6])
    const replace=pasteAudio(src,audio,'replace')
    expect([...replace.wave.left]).toEqual([1,8,9,4,5,6])
    expect(replace.cuts).toEqual([1,3,4])
    const mixed=pasteAudio(src,audio,'mix')
    expect([...mixed.wave.right]).toEqual([-1,-2,4,-4,-5,-6])
    expect(mixed.cuts).toEqual(src.cuts)
    expect([...pasteAudio(src,audio,'splice').wave.left]).toEqual([1,8,9,5,6])
    expect([...src.wave.left]).toEqual([1,2,3,4,5,6])
    expect(()=>pasteAudio(src,{...audio,rate:22050},'mix')).toThrow(/rate/)
  })
  it('extends mixed and replaced audio beyond the existing sample',()=>{
    const end:Region={...src,selection:[5,5]}
    expect([...pasteAudio(end,audio,'mix').wave.left]).toEqual([1,2,3,4,5,14,9])
    expect(pasteAudio(end,audio,'replace').selection).toEqual([5,7])
  })
  it('retains the same keyboard anchor across a direction change',()=>{
    expect(stepSelection([10,15],10,-9,40)).toEqual({selection:[6,10],pos:6})
    expect(stepSelection([6,10],10,3,40)).toEqual({selection:[9,10],pos:9})
    expect(stepSelection([6,10],undefined,50,40)).toEqual({selection:[40,40],pos:40})
    expect(revealFrame([50,75],1,100)).toEqual([0,25])
    expect(revealFrame([50,75],98,100)).toEqual([75,100])
  })
  it('keeps grain overlaps at unity gain in either direction and pads boundaries',()=>{
    const l=new Float32Array(4),r=l.slice()
    scrubGrain(src.wave,1,false,l,r)
    expect([...l]).toEqual([0,.5,2,1.5])
    expect([...r]).toEqual([0,-.5,-2,-1.5])
    const n=l.slice()
    scrubGrain(src.wave,3,false,n,r)
    expect(l[3]!+n[1]!).toBe(3)
    scrubGrain(src.wave,5,true,l,r)
    expect([...l]).toEqual([0,0,6,2.5])
  })
})
