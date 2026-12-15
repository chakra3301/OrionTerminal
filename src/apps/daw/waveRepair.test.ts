// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { type Region, type Wave } from './waveData'
import { noiseProfile, cleanAudio, defaults, patchAudio, bands, type Cleanup } from './waveRepairDsp'
import { runAudioJob } from './wavePitch'

const rate=44100
const fixture=(f:(i:number,t:number)=>number,count=rate):Wave=>{
  const left=Float32Array.from({length:count},(_,i)=>f(i,i/rate))
  return {left,right:left.map(x=>-x),rate}
}
function rms(source:Float32Array,reference:Float32Array) {
  let sum=0
  for(let i=0;i<source.length;i++)sum+=(source[i]!-reference[i]!)**2
  return Math.sqrt(sum/source.length)
}
function process(source:Wave,options:Partial<Cleanup>={},profile=noiseProfile(source,undefined,true)) {
  const job=cleanAudio(source,profile,{...defaults(),...options})
  let result=job.next()
  while(!result.done)result=job.next()
  return result.value
}

describe('Audio cleanup and restoration',()=>{
  it('preserves both channels including the final partial overlap and very short selections',()=>{
    for(const count of [29,512,4733]) {
      const wave=fixture((_,t)=>Math.sin(220*Math.PI*t)*.23,count)
      wave.right=Float32Array.from({length:count},(_,i)=>.11*Math.cos(1000*i/rate))
      const {audio}=process(wave,{threshold:-12,eq:bands.map(()=>-6),suppress:false})
      for(const side of ['left','right'] as const) {
        const ideal=wave[side].map(x=>x*10**(-6/20))
        expect(rms(audio[side],ideal)).toBeLessThan(2e-7)
      }
    }
  })
  it('rejects silent and undersized noise samples',()=>{
    const wave=fixture(()=>0)
    expect(()=>noiseProfile(wave,[100,120])).toThrow(/5 ms/)
    expect(()=>noiseProfile(wave)).toThrow(/silent/)
    expect(process(wave).peak).toBe(0)
  })
  it('removes a captured hum and broadband noise without folding down the stereo pair',()=>{
    let seed=19
    const random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/2**31-1)
    const clean=fixture((_,t)=>t<.25?0:.45*Math.sin(t*2*Math.PI*440))
    const noisy=fixture((i,t)=>clean.left[i]!+random()*.05+.02*Math.sin(t*2*Math.PI*60))
    const source=noisy.left.slice()
    const profile=noiseProfile(noisy,[0,Math.floor(rate*.25)])
    const {audio}=process(noisy,{},profile)
    const noise=process(noisy,{noiseOnly:true},profile).audio
    const residual=rms(audio.left,clean.left)
    expect(residual).toBeLessThan(rms(noisy.left,clean.left)*.42)
    expect(audio.right.every((x,i)=>Math.abs(x+audio.left[i]!)<1e-6)).toBe(true)
    expect(noise.left.every((x,i)=>Math.abs(x+audio.left[i]!-source[i]!)<1e-6)).toBe(true)
    expect(noisy.left.every((x,i)=>x===source[i])).toBe(true)
  })
  it('restores clipped and isolated damaged samples using the surrounding slopes',()=>{
    const clean=fixture((_,t)=>.7*Math.sin(t*2*Math.PI*440))
    const flat=fixture(i=>Math.min(.6,Math.max(-.6,clean.left[i]!)))
    const pop=fixture(i=>i%1741===23?.99:clean.left[i]!)
    const declipped=process(flat,{suppress:false,peaks:true,ceiling:-6})
    const declicked=process(pop,{suppress:false,clicks:true})
    expect(declipped.clips).toBeGreaterThan(1500)
    expect(declicked.clicks).toBe(52)
    expect(rms(declipped.audio.left,clean.left)).toBeLessThan(rms(flat.left,clean.left)*.06)
    expect(rms(declicked.audio.left,clean.left)).toBeLessThan(rms(pop.left,clean.left)*.01)
    expect(process(clean,{suppress:false,peaks:true,clicks:true,ceiling:-6})).toMatchObject({clicks:0})
  })
  it('avoids introducing extra clipping from EQ boost, including in the difference signal',()=>{
    const wave=fixture((_,t)=>.9*Math.sin(t*2*Math.PI*1000))
    const boosted=process(wave,{suppress:false,eq:bands.map(()=>12)})
    expect(boosted.scale).toBeLessThan(.3)
    expect(boosted.peak).toBeCloseTo(.995)
  })
  it('replaces only the selection, blends both boundaries and retains slice markers',()=>{
    const region:Region={wave:fixture(()=>.5,1200),selection:[200,800],cuts:[10,931]}
    const next=patchAudio(region,fixture(()=>0,600))
    expect(next.cuts).toEqual(region.cuts)
    expect(next.selection).toEqual(region.selection)
    expect(next.wave.left[199]).toBe(.5)
    expect(next.wave.left[200]).toBe(.5)
    expect(next.wave.left[247]).toBeGreaterThan(0)
    expect(next.wave.left[440]).toBe(0)
    expect(next.wave.left[799]).toBe(.5)
    expect(next.wave.left[800]).toBe(.5)
    expect(region.wave.left[440]).toBe(.5)
    expect(()=>patchAudio(region,fixture(()=>0,100))).toThrow(/length/)
  })
  it('cancels without mutating the source or applying partial results',async()=>{
    const wave=fixture(()=>.1)
    const controller=new AbortController()
    const job=cleanAudio(wave,noiseProfile(wave),defaults())
    job.next()
    controller.abort()
    await expect(runAudioJob(job,controller.signal,()=>{})).rejects.toThrow(/Cancelled/)
    expect(wave.left.every(x=>x===Math.fround(.1))).toBe(true)
  })
})
