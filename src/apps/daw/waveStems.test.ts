// @vitest-environment node
import { describe, expect, it } from 'vitest'
import type { Channel } from './model'
import type { Wave } from './waveData'
import type { AudioJob } from './wavePitch'
import { blendStems, splitStems, stemDefaults, stemFiles, stemNormalization } from './waveStemsDsp'

function finish<T>(job:AudioJob<T>) {
  for(;;){
    const step=job.next()
    if(step.done)return step.value
  }
}
const sides=['left','right'] as const
function scene(rate=44100,length=rate){
  const empty=()=>({left:new Float32Array(length),right:new Float32Array(length),rate})
  const targets=Array.from({length:4},empty)
  const source=empty()
  let seed=1234
  for(let i=0;i<length;i++){
    const x=2*Math.PI*i/rate
    const random=((seed=(1664525*seed+1013904223)>>>0)/4294967296)-.5
    const v=[random*.7*Math.exp(-(i%(rate/4))/520),.18*Math.sin(84*x),.21*Math.cos(520*x),.12*Math.sin(343*x)+.17*Math.sin(710*x)]
    for(let k=0;k<4;k++){
      targets[k]!.left[i]=v[k]!
      targets[k]!.right[i]=v[k]!*(k===3?-.8:1)
      for(const side of sides)source[side][i]=source[side][i]!+targets[k]![side][i]!
    }
  }
  return {source,targets}
}
function snr(reference:Wave,actual:Wave) {
  let residual=0,signal=0
  for(const side of sides)for(let i=0;i<actual.left.length;i++){
    signal+=reference[side][i]!**2
    residual+=(actual[side][i]!-reference[side][i]!)**2
  }
  return 10*Math.log10(signal/residual)
}
describe('spectral stem separation',()=>{
  it('separates transient noise, bass, centered tones and a wide pair while preserving a dry null',()=>{
    const {source,targets}=scene()
    const render=finish(splitStems(source,stemDefaults))
    for(const [i,ref] of targets.entries())expect(snr(ref,render[i]!)).toBeGreaterThan([9,19,19,18][i]!)
    const sum=blendStems(render,[true,true,true,true],[0,0,0,0])
    expect(snr(source,sum)).toBeGreaterThan(120)
  })
  it('maintains phase and analysis context across unaligned render chunks',()=>{
    const {source}=scene()
    const render=finish(splitStems(source,stemDefaults))
    for(const [start,end] of [[0,111],[251,10211],[11020,39277],[41234,44100]] as const){
      const part=finish(splitStems(source,stemDefaults,1,[start,end]))
      for(let k=0;k<4;k++)for(const side of sides)
        expect(part[k]![side].every((v,i)=>v===render[k]![side][start+i])).toBe(true)
    }
  })
  it('normalizes a trimmed placement once, before writing any stems',()=>{
    const source={left:Float32Array.of(.8,.2,.1,1),right:Float32Array.of(-1,-.25,0,0),rate:44100}
    const normalize=stemNormalization(source,{normalize:true,sampleStart:.25,sampleEnd:.75} as Channel)
    expect(normalize).toBe(4)
    const render=finish(splitStems(source,stemDefaults,normalize))
    const sum=blendStems(render,[true,true,true,true],[0,0,0,0])
    expect(sum.left[1]).toBeCloseTo(.8)
    expect(sum.right[1]).toBeCloseTo(-1)
    expect(stemNormalization(source)).toBe(1)
  })
  it('writes selected WAVs with exact durations and correctly sized headers over an eight-second boundary',async()=>{
    const {source}=scene(8000,65001)
    const files=finish(stemFiles(source,'Source',stemDefaults,1,[false,true,false,true],[0,-3,0,0]))
    expect(files.map(f=>f.name)).toEqual(['Source - Bass.wav','Source - Instruments.wav'])
    for(const file of files){
      const view=new DataView(await file.arrayBuffer())
      expect(file.size).toBe(44+4*source.left.length)
      expect(view.getUint32(4,true)).toBe(file.size-8)
      expect(view.getUint32(24,true)).toBe(8000)
      expect(view.getUint32(40,true)).toBe(file.size-44)
    }
  })
  it('returns silence for silence and rejects empty selections before starting export',()=>{
    const wave={left:new Float32Array(1),right:new Float32Array(1),rate:48000}
    for(const output of finish(splitStems(wave,stemDefaults)))expect(output.left[0]).toBe(0)
    expect(()=>finish(stemFiles(wave,'Silent',stemDefaults,1,[],[]))).toThrow(/Choose at least/)
  })
})
