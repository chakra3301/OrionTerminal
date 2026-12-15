// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { isValidEffect, settings } from './fx'
import { irEqLevel, irWet, irWidth } from './fxConvolver'
import { bakeResponse, irHz, prepareResponse } from './fxImpulseDsp'
import { processorFrames } from './fxLatency'
import { impulseData, storeImpulse, validImpulsePath } from './fxImpulse'
import { relinkImpulses } from './fxRelink'
import { readEffect, writeEffect } from './formatsFlStudioFx'
import type { Library } from './library'
import type { Effect } from './model'

const impulse=storeImpulse('pulse.wav',Float32Array.of(.25,0,-.1),Float32Array.of(0,.5,.01))
const make=(path?:string):Effect=>({type:'convolver',enabled:true,amount:.5,mix:1,
  params:{irNorm:1,irPeak:.5,irWet:.64,irSelf:.1,irDuration:1.25},
  maps:{irLevel:[{x:0,y:1,shape:0,tension:0},{x:1,y:0,shape:0,tension:.4}]},
  ...(path?{impulsePath:path}:{impulse})})
const encode=(fx:Effect)=>writeEffect(fx,120,true)!.state
const decode=(state:Uint8Array)=>readEffect('Fruity Convolver',new DataView(state.buffer,state.byteOffset,state.length),120)
const pair=(length:number)=>[new Float32Array(length),new Float32Array(length)] as const
function pulse(at=4096){
  const source=pair(8192)
  source[0][at]=.5
  source[1][at]=.125
  const fx=make()
  fx.impulse=storeImpulse('test.wav',...source)
  fx.params={irPeak:.5,irNorm:1}
  delete fx.maps
  return fx
}
function process(fx:Effect){
  const channels=pair(Math.round(fx.impulse!.frames*settings(fx)('time')))
  prepareResponse(fx,settings(fx),...channels,44100)
  return channels
}
const curve=(...ys:number[])=>ys.map((y,i)=>({x:i/(ys.length-1),y,shape:0,tension:0}))

describe('Convolver responses',()=>{
  it('embeds stereo floats at their original scale, preserving control and envelope values',()=>{
    const state=encode(make()),restored=decode(state)!
    expect(isValidEffect(restored)).toBe(true)
    expect(state[20]).toBe(0)
    expect(restored.impulse!.frames).toBe(3)
    const read=settings(restored)
    expect(read('irPeak')).toBeCloseTo(.5,4)
    expect(read('irWet')).toBe(.64)
    expect(read('irSelf')).toBe(.1)
    expect(restored.maps!.irLevel![1]!.tension).toBeCloseTo(.4,5)
    const [l,r]=impulseData(restored.impulse!)
    expect(l[0]! * read('irPeak')).toBeCloseTo(.25,4)
    expect(r[1]! * read('irPeak')).toBeCloseTo(.5,4)
    expect(l[2]! * read('irPeak')).toBeCloseTo(-.1,4)
    const truncated=state.subarray(0,state.length-1)
    expect(decode(truncated)).toBeUndefined()
    new DataView(state.buffer).setUint32(22+state[21]!,0xffffffff,true)
    expect(decode(state)).toBeUndefined()
  })
  it('interpolates a shortened impulse envelope and rejects invalid endpoints',()=>{
    const source=make('Impulses/Spaces/Hall.wv')
    source.maps!.irLevel![1]!.tension=0
    const state=encode(source),v=new DataView(state.buffer)
    const start=22+state[21]!
    v.setFloat64(start+24,.625,true)
    const restored=decode(state)!
    expect(isValidEffect(restored)).toBe(true)
    expect(restored.maps!.irLevel!.at(-1)).toMatchObject({x:1,y:.5})
    expect(decode(encode(restored))!.maps).toEqual(restored.maps)
    v.setFloat64(start+36+12+24,Infinity,true)
    expect(decode(state)).toBeUndefined()
  })
  it('preserves only safe factory references on exchange and retains the time scale',()=>{
    const path='Impulses/Spaces/Hall.wv'
    const state=encode(make(path))
    expect(state[20]).toBe(1)
    const restored=decode(state)!
    expect(restored.impulsePath).toBe(path)
    expect(settings(restored)('irDuration')).toBe(1.25)
    expect(isValidEffect(restored)).toBe(true)
    expect(encode(restored)).toEqual(state)
    for(const path of ['Impulses/../test.wav','Impulses/./test.wav','Impulses/%temp%/test.wav',
      'Impulses/\\bad.wav','file:///test.wav','Impulses/A:sample.wav','Impulses/test.exe']){
      expect(validImpulsePath(path)).toBe(false)
      expect(isValidEffect(make(path))).toBe(false)
      expect(()=>encode(make(path))).toThrow()
    }
    expect(()=>encode(make('Private/response.wav'))).toThrow()
  })
  it('loads matching approved files once and rejects ambiguous and unknown references',async()=>{
    const state=encode(make()),at=26+state[21]!
    const bytes=state.slice(at,at+44+8*impulse.frames).buffer
    const opens:string[]=[]
    const entries=['Impulses/Room/pulse.wav','Other/pulse.wav'].map(relative=>({
      relative,name:'pulse.wav',file:async()=>{
        opens.push(relative)
        return {name:'pulse.wav',size:bytes.byteLength,arrayBuffer:async()=>bytes}
      },
    }))
    const effects=[make('Impulses/Room/pulse.wav'),make('impulses/room/PULSE.wav'),make('pulse.wav'),make('missing.wav')]
    expect(await relinkImpulses(effects,{entries} as unknown as Library)).toEqual({loaded:2,missing:['pulse.wav','missing.wav']})
    expect(opens).toEqual(['Impulses/Room/pulse.wav'])
    expect(effects[0]!.impulsePath).toBeUndefined()
    expect(effects[0]!.impulse?.frames).toBe(3)
    expect(effects.every(isValidEffect)).toBe(true)
  })
  it('uses measured wet, separation and spectral level laws',()=>{
    expect(irWet(.5)).toBeCloseTo(.0306386)
    expect(irWidth(0)).toBe(0)
    expect(irWidth(.5)).toBeCloseTo(.309017)
    expect(irWidth(-1)).toBe(-1)
    expect(irWidth(-.5)).toBe(-.5)
    expect([0,.5,1].map(irEqLevel)).toEqual([0,1,4])
    expect(irHz(.5)).toBeCloseTo(1198, -1)
    expect(irHz(0)).toBe(0)
  })
  it('applies original stereo energy before volume and one-sided pan folding',()=>{
    const fx=pulse()
    fx.params!.irNorm=2
    const [l,r]=process(fx)
    expect(l[4096]).toBeCloseTo(7.89043,3)
    expect(r[4096]).toBeCloseTo(1.97267,3)
    fx.maps={irLevel:curve(.25,.25),irPan:curve(.25,.25)}
    const [a,b]=process(fx)
    expect(a[4096]).toBeCloseTo(8.53563*.5,3)
    expect(b[4096]).toBeCloseTo(1.0676*.5,3)
  })
  it('convolves stereo independently, cropping the feedback to the original IR',()=>{
    const fx=pulse(26)
    fx.params!.irSelf=1
    const [l,r]=process(fx)
    expect(l[26]).toBeCloseTo(.25,4)
    expect(l[52]).toBeCloseTo(.25,4)
    expect(r[26]).toBeCloseTo(.0625,4)
    expect(r[52]).toBeCloseTo(.015625,4)
    const late=pulse()
    late.params!.irSelf=1
    const [a]=process(late)
    expect(a[0]).toBeCloseTo(0,6)
    expect(a[4096]).toBeCloseTo(.25,4)
  })
  it('uses a symmetric filter around the impulse and interpolates EQ strength',()=>{
    const fx=pulse()
    fx.maps={irEqualizer:curve(.5,.5,0,.5,.5)}
    const [full]=process(fx)
    expect(full[4096]).toBeCloseTo(.44322,3)
    for(const x of [1,3,4,18,77,188])expect(full[4096-x]).toBeCloseTo(full[4096+x]!,6)
    fx.params!.irEq=.5
    expect(process(fx)[0][4096]).toBeCloseTo(.4716,3)
  })
  it('extends the endpoint during resampling, preserving the leading transient',()=>{
    const fx=pulse(0)
    fx.params!.time=.5
    const [down]=process(fx)
    expect(down[0]).toBeCloseTo(.375,3)
    fx.params!.time=2
    const [up]=process(fx)
    expect(up[0]).toBeCloseTo(.5,3)
    expect(up[1]).toBeCloseTo(.25,3)
    expect(up[2]).toBeCloseTo(0,4)
  })
  it('preserves explicit linear-phase alignment across sample rates and relinks',()=>{
    const fx=pulse()
    fx.params!.irPdc=4096
    const bytes=encode(fx)
    expect(new DataView(bytes.buffer).getUint32(0,true)).toBe(0xf0003)
    const restored=decode(bytes)!
    expect(isValidEffect(restored)).toBe(true)
    expect(processorFrames(restored,44100)).toBe(4096)
    expect(processorFrames(restored,48000)).toBe(4458)
    const ref=make('Impulses/Room/unit.wav')
    ref.params!.irPdc=8192
    expect(processorFrames(decode(encode(ref))!,44100)).toBe(0)
    new DataView(bytes.buffer).setUint32(bytes.length-24,0xffffffff,true)
    expect(decode(bytes)).toBeUndefined()
  })
  it('commits edited impulses for external exchange while leaving the source intact',()=>{
    const fx=pulse(1740)
    fx.maps={irEqualizer:curve(.9,.5,.25,.5,.75)}
    Object.assign(fx.params!,{time:2,irSelf:.5,irWet:.3,irPdc:3480})
    const reference=process(fx)
    const edited={...fx,...bakeResponse(fx,settings(fx))}
    expect(edited.maps).toBeUndefined()
    expect(edited.params).toMatchObject({irWet:.3,irSelf:0,time:1,irPdc:3480})
    const saved=decode(encode(edited))!
    expect(isValidEffect(saved)).toBe(true)
    const restored=process(saved)
    expect(fx.impulse!.frames).toBe(8192)
    for(const c of [0,1] as const){
      expect(restored[c].length).toBe(16384)
      expect(restored[c].every((n,i)=>Math.abs(n-reference[c][i]!)<.00005)).toBe(true)
    }
  })
})
