import { describe, expect, it } from 'vitest'
import { bakeEnvelopes, drawSamples, pencilSample, preset, presets, straight, units, type Envelopes, type Lane } from './waveEnvelopeDsp'
import { peakOf, type Wave } from './waveData'
import type { AudioJob } from './wavePitch'

function finish<T>(job:AudioJob<T>) {
  for(;;){
    const next=job.next()
    if(next.done)return next.value
  }
}
function sample(length:number):Wave {
  const left=Float32Array.from({length},(_,i)=>Math.cos(i*.005)*.6),right=left.map(v=>v*.5)
  return {left,right,rate:48000}
}

describe('waveform envelopes',()=>{
  it('keeps the original stereo image through straight controls',()=>{
    const source=sample(9601)
    const settings:Envelopes={level:straight('level'),pan:straight('pan'),width:straight('width'),scratch:straight('scratch')}
    const render=finish(bakeEnvelopes(source,settings))
    expect(render.left.every((v,i)=>Math.abs(v-source.left[i]!)<1e-6)).toBe(true)
    expect(render.right.every((v,i)=>Math.abs(v-source.right[i]!)<1e-6)).toBe(true)
    expect(render.left).not.toBe(source.left)
  })
  it('maps native unity to center, top to +6 dB or left or mono and bottom to silence or right',()=>{
    const source=sample(3)
    const ramp=[{step:0,value:1},{step:units,value:0}]
    const level=finish(bakeEnvelopes(source,{level:ramp}))
    expect([...level.left]).toEqual([2*source.left[0]!,source.left[1],0])
    const pan=finish(bakeEnvelopes(source,{pan:ramp}))
    expect([...pan.left]).toEqual([source.left[0],source.left[1],0])
    expect([...pan.right]).toEqual([0,source.right[1],source.right[2]])
    const mono=finish(bakeEnvelopes(source,{width:preset('Mono')}))
    expect(mono.left).toEqual(mono.right)
    expect(mono.left[0]).toBeCloseTo(.45)
  })
  it('interpolates the same source position for both stereo channels, with reversed playback and A/B blend',()=>{
    const source=sample(5)
    const reverse=finish(bakeEnvelopes(source,{scratch:preset('Reverse')}))
    expect(reverse.left).toEqual(source.left.slice().reverse())
    expect(reverse.right).toEqual(source.right.slice().reverse())
    const blend=finish(bakeEnvelopes(source,{mix:preset('Crossfade')},reverse))
    expect(blend.left[0]).toBe(source.left[0])
    expect(blend.right[4]).toBe(reverse.right[4])
    expect(()=>finish(bakeEnvelopes(source,{mix:preset('Blend')},sample(4)))).toThrow(/cover/)
  })
  it('returns sample-accurate excerpts of the same full render with held or curved segments',()=>{
    const source=sample(18931)
    const layers:Envelopes={level:preset('Gate'),pan:preset('Auto-pan'),scratch:preset('Stop'),width:preset('Open up')}
    const full=finish(bakeEnvelopes(source,layers))
    const piece=finish(bakeEnvelopes(source,layers,undefined,[8301,16830]))
    expect(piece.left.every((x,i)=>x===full.left[i+8301])).toBe(true)
    expect(piece.right.every((x,i)=>x===full.right[i+8301])).toBe(true)
    for(const k of Object.keys(presets) as Lane[])for(const name of presets[k]){
      expect(preset(name).length).toBeGreaterThan(1)
      expect(Number.isFinite(peakOf(finish(bakeEnvelopes(sample(1),{[k]:preset(name)},sample(1)))))).toBe(true)
    }
  })
  it('allows cancelling long renders between chunks',()=>{
    const job=bakeEnvelopes(sample(26000),{pan:preset('Left to right')})
    expect(job.next().done).toBe(false)
    expect(job.next().done).toBe(false)
  })
})
describe('sample redraw',()=>{
  it('targets half-open PCM frames and keeps channel drag coordinates isolated',()=>{
    expect(pencilSample([11,20],90,100,'left',20,25)).toEqual({i:13,y:0})
    expect(pencilSample([11,20],90,100,'right',90,0)).toEqual({i:19,y:1})
    expect(pencilSample([11,20],90,100,'right',-20,100)).toEqual({i:11,y:-1})
  })
  it('does not skip samples on fast reverse drags and allows single frame corrections',()=>{
    const data=new Float32Array(7)
    drawSamples(data,{i:5,y:-1},{i:1,y:1})
    drawSamples(data,{i:3,y:0},{i:3,y:.25})
    expect([...data]).toEqual([0,1,.5,.25,-.5,-1,0])
  })
})
