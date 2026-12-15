// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'
import { prepareShaping, waitForProcessors } from './fxShaping'
import { cloneEffect, isValidEffect, presets } from './fx'
import { makeEnhancer, makeWaveShaper } from './fxShapeDsp'
import {
  distortionResponse, enhancerProfiles, fastDist, shapeBetween, transferTable, waveAt,
} from './fxShapeMath'
import type { Effect } from './model'

const point=(x:number,y:number,shape=0,tension=0)=>({x,y,tension,shape})
const wave=(params:Record<string,number>={},curve=[point(0,0),point(1,1)]):Effect=>
  ({type:'waveshaper',enabled:true,mix:1,amount:.5,params,curve})
const pair=(n:number)=>[new Float32Array(n),new Float32Array(n)]
const scalar=(v:number)=>Float32Array.of(v)
const unity={pre:scalar(1),blend:scalar(1),post:scalar(1)}
const rate=44100
const sine=(hz:number,level=.75,n=8820)=>Float32Array.from({length:n},(_,i)=>level*Math.sin(2*Math.PI*hz*i/rate))

describe('offline graph startup',()=>{
  it('waits only for prepared contexts, then closes the marker on reply or timeout',async()=>{
    const ctx={audioWorklet:{addModule:async()=>{}}} as unknown as OfflineAudioContext
    const close=vi.fn()
    const port:{onmessage:(()=>void)|null;close:typeof close}={onmessage:null,close}
    vi.useFakeTimers()
    vi.stubGlobal('AudioWorkletNode',class {port=port})
    try {
      await waitForProcessors(ctx)
      expect(close).not.toHaveBeenCalled()
      await prepareShaping(ctx)
      const ready=waitForProcessors(ctx)
      expect(port.onmessage).toBeTypeOf('function')
      port.onmessage?.()
      await ready
      expect(close).toHaveBeenCalledTimes(1)
      const late=waitForProcessors(ctx)
      await vi.advanceTimersByTimeAsync(250)
      await late
      expect(close).toHaveBeenCalledTimes(2)
      expect(port.onmessage).toBeNull()
      expect(vi.getTimerCount()).toBe(0)
    } finally {
      vi.unstubAllGlobals()
      vi.useRealTimers()
    }
  })
})

// Reference points measured from synthetic, fader-corrected 24-bit
// triangle, pulse and sine renders. Tests do not require FL or its assets.
describe('transfer curves and staging',()=>{
  it('matches both distortion laws over soft, medium and maximum drive',()=>{
    for(const [mode,threshold,low,middle,hot] of [
      [0,1,-.09746,.21268,.99997],[0,5,-.16343,.26099,.66067],[0,10,-.31181,.3371,.39352],
      [1,1,-.11166,.23002,.99997],[1,5,-.17841,.30307,.99997],[1,10,-.27915,.39829,.99997],
    ] as const){
      expect(fastDist(-.09748,threshold,mode)).toBeCloseTo(low,3)
      expect(fastDist(.21268,threshold,mode)).toBeCloseTo(middle,3)
      expect(fastDist(1.46792,threshold,mode)).toBeCloseTo(hot,3)
      expect(fastDist(0,threshold,mode)).toBe(0)
    }
    const dist=(params:Record<string,number>)=>distortionResponse({...wave(),type:'fastdist',curve:undefined,
      params:{threshold:10,mode:0,post:128,...params}})(.21268)
    expect(dist({mode:1,blend:64})).toBeCloseTo(.25568,4)
    expect(dist({pre:192})).toBeCloseTo(.38261,4)
    expect(dist({post:64})).toBeCloseTo(.07809,4)
  })
  it('maps the unipolar and bipolar gains and preserves jumps and holds',()=>{
    const response=(params:Record<string,number>,right=point(1,1))=>
      distortionResponse(wave(params,[point(0,0),right]))(.21268)
    expect(response({pre:64})).toBeCloseTo(.07089,4)
    expect(response({pre:192})).toBeCloseTo(.49622,4)
    expect(response({post:96})).toBeCloseTo(.10718,4)
    expect(response({blend:64},point(1,.25))).toBeCloseTo(.13292,4)
    expect(response({bipolar:1},point(1,1,0,.25))).toBeCloseTo(.81091,3)
    expect(response({},point(1,1,0,.5))).toBeCloseTo(.77063,3)
    expect(response({},point(1,1,9,-.5))).toBeCloseTo(.13398,3)
    expect(response({},point(1,1,10,.5))).toBeCloseTo(.16457,3)
    const curve=[point(0,0),point(.5,.7,2),point(.5,.3),point(1,.8)]
    expect(waveAt(curve,.499999)).toBe(0)
    expect(waveAt(curve,.5)).toBe(.3)
    expect(waveAt(curve,.75)).toBeCloseTo(.55,8)
    for(let i=0;i<=12;i++)for(const t of [-1,-.5,0,.75,1]){
      const v=shapeBetween(point(1,1,i,t),.37)
      expect(v).toBeGreaterThanOrEqual(0)
      expect(v).toBeLessThanOrEqual(1)
    }
  })
  it('round-trips presets, isolates history and bounds project data',()=>{
    for(const {params,curve} of presets('waveshaper')){
      const original=wave(params,curve)
      expect(isValidEffect(JSON.parse(JSON.stringify(original)))).toBe(true)
      cloneEffect(original).curve![0]!.y=.75
      expect(original.curve![0]!.y).not.toBe(.75)
    }
    for(const a of [point(-1,0),point(.5,NaN),point(1,0,13),point(1,0,0,-2),point(1,0,1.5)])
      expect(isValidEffect(wave({},[point(0,0),a]))).toBe(false)
    expect(isValidEffect(wave({},[point(1,0),point(.5,0)]))).toBe(false)
    expect(isValidEffect(wave({},Array(2049).fill(point(0,0))))).toBe(false)
    expect(isValidEffect({...wave(),type:'fastdist'})).toBe(false)
  })
})

describe('shaping worklet kernels',()=>{
  it('suppresses aliased high harmonics at all four oversampling rates',()=>{
    const signal=sine(7000)
    const table=transferTable(wave({},[point(0,0),point(1,1,0,.55)]))
    const tone=(x:Float32Array,hz:number)=>{
      let a=0,b=0
      for(let i=4410;i<x.length;i++){
        const w=2*Math.PI*hz*i/rate
        a+=x[i]!*Math.cos(w)
        b+=x[i]!*Math.sin(w)
      }
      return Math.hypot(a,b)/2205
    }
    for(let oversample=0;oversample<=4;oversample++){
      const process=makeWaveShaper(rate,{table,oversample,hq:true,smooth:false,dc:false})
      const out=pair(signal.length),dry=pair(signal.length)
      process([signal,new Float32Array(signal.length)],out,dry,unity)
      const alias=tone(out[0]!,9100)
      if(oversample)expect(alias).toBeLessThan(.001)
      else expect(alias).toBeGreaterThan(.12)
      expect(tone(dry[0]!,7000)).toBeCloseTo(.75,4)
      expect(tone(out[0]!,7000)).toBeGreaterThan(1.2)
      expect(out[1]!.some(Boolean)).toBe(false)
    }
  })
  it('aligns parallel paths across arbitrary block sizes and rejects sustained DC',()=>{
    const signal=new Float32Array(16384).fill(-1)
    const table=transferTable(wave())
    const process=makeWaveShaper(rate,{table,oversample:0,hq:true,smooth:false,dc:true})
    const out=pair(signal.length)
    process([signal],out,pair(signal.length),unity)
    expect(out[0]![0]).toBeCloseTo(-.99995,4)
    expect(Math.abs(out[0]!.at(-1)!)).toBeLessThan(.0001)
    const shape=makeWaveShaper(rate,{table,oversample:3,hq:true,smooth:false,dc:false})
    for(const n of [1,2,17,128,1536]){
      const wet=pair(n),dry=pair(n)
      shape([sine(110,.5,n)],wet,dry,unity)
      expect(wet[0]).toEqual(dry[0])
    }
  })
  it('matches the four profiles’ measured steady gains on a centered source',()=>{
    const levels=[[14.75,5.79,14.37],[4.29,9.1,6.54],[13.12,15.3,15.56],[13.64,13.67,13.67]]
    for(const [mode,profile] of enhancerProfiles.entries()){
      for(const [i,hz] of [80,1000,6000].entries()){
        const signal=sine(hz,.090742)
        const out=pair(signal.length),dry=pair(signal.length)
        makeEnhancer(rate,profile)([signal,signal],out,dry,{amount:scalar(1)})
        const energy=(x:Float32Array)=>x.subarray(4410).reduce((s,v)=>s+v*v,0)
        const gain=10*Math.log10(energy(out[0]!)/energy(signal))
        expect(Math.abs(gain-levels[mode]![i]!)).toBeLessThan(.16)
        expect(out[1]).toEqual(out[0])
        expect(dry[0]!.slice(0,profile.delay).some(Boolean)).toBe(false)
        expect(dry[0]!.slice(profile.delay)).toEqual(signal.slice(0,-profile.delay))
      }
    }
  })
  it('matches the input and output phase and individual stereo widths of the four enhancers',()=>{
    const first=[.48348,.47996,-.70488,.96929]
    const bass=[.013, .585, .406, .975]
    for(const [mode,profile] of enhancerProfiles.entries()){
      const n=16384,x=new Float32Array(n),out=pair(n)
      x[0]=.113
      makeEnhancer(rate,profile)([x,new Float32Array(n)],out,pair(n),{amount:scalar(0)})
      expect(out[0]![profile.delay]!/x[0]!).toBeCloseTo(first[mode]!,3)
      const signal=sine(64,.09,n)
      makeEnhancer(rate,profile)([signal,signal.map(x=>-x)],out,pair(n),{amount:scalar(0)})
      const energy=(x:Float32Array)=>x.subarray(4096).reduce((s,v)=>s+v*v,0)
      expect(Math.sqrt(energy(out[0]!)/energy(signal))).toBeCloseTo(bass[mode]!,1)
    }
  })
  it('limits hot stereo signals and supports sample-accurate amount changes',()=>{
    for(const profile of enhancerProfiles){
      const s=sine(1000,1.724),out=pair(s.length)
      const amount=new Float32Array(s.length).fill(1,1024)
      makeEnhancer(rate,profile)([s],out,pair(s.length),{amount})
      expect(out[0]!.every(v=>Math.abs(v)<=1)).toBe(true)
      expect(out[0]).toEqual(out[1])
      expect(Math.max(...out[0]!)).toBeGreaterThan(.9)
    }
  })
})
