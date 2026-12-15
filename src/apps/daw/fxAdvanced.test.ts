// @vitest-environment node
import { describe, expect, it } from 'vitest'
import type { Effect } from './model'
import { automatable, cloneEffect, isValidEffect, settings, stepPattern } from './fx'
import { dynamicsDb, gatePattern } from './fxAdvanced'
import { channelDb, channelLimit, channelTransfer, panLevels } from './fxChannel'
import { limiterAmount, limiterMs, limiterRatio, limiterTime, panRate, panSpeed } from './fxDynamics'
import { impulseData, readImpulse, resizeImpulse, storeImpulse } from './fxImpulse'
import { dbGain, shapeFunction, stereoCoefficients } from './fxMath'
import { readEffect, writeEffect } from './formatsDynamics'

const effect=(type:Effect['type'],params:Record<string,number>={}):Effect=>({type,params,amount:.5,mix:1,enabled:true})

describe('routed and tempo-synchronised effects',()=>{
  it('compresses, bypasses and expands with a finite floor',()=>{
    expect(dynamicsDb(-6,-18,4,0,0)).toBe(-15)
    expect(dynamicsDb(-6,-18,4,0,2)).toBe(-6)
    expect(dynamicsDb(-22,-18,4,0,1)).toBe(-34)
    expect(dynamicsDb(-90,-18,20,12,1)).toBe(-150)
    expect(dynamicsDb(-18,-18,2,4,1)).toBe(-18.5)
  })

  it('wraps at both ends, delays offbeats and follows tempo',()=>{
    const fx=effect('gate',{...stepPattern([1,0]),swing:.4,width:1,release:5})
    const cycle=gatePattern(fx,120)
    expect(cycle.period).toBe(2)
    expect(gatePattern(fx,60).period).toBe(4)
    expect(cycle.sample(1.3/16)).toBe(1)
    expect(cycle.sample(1.7/16)).toBe(0)
    expect(cycle.sample(1)).toBe(cycle.sample(0))
    expect(cycle.sample(-.045)).toBeCloseTo(cycle.sample(.955))
  })

  it('exposes only schedulable parameters for the selected processor',()=>{
    const legacy=effect('limiter'),modern=effect('limiter',{native:1})
    expect(automatable('limiter','mix',legacy)).toBe(true)
    expect(automatable('limiter','attack',legacy)).toBe(true)
    expect(automatable('limiter','attack',modern)).toBe(false)
    expect(automatable('limiter','compAttack',legacy)).toBe(false)
    expect(automatable('limiter','compAttack',modern)).toBe(true)
    expect(automatable('panomatic','rate')).toBe(true)
    expect(automatable('panomatic','shape')).toBe(false)
    expect(automatable('multiband','lowThreshold')).toBe(true)
    expect(automatable('convolver','reverse')).toBe(false)
  })

  it('uses the exponential knee and direct/cross stereo coefficients',()=>{
    const fn=shapeFunction(effect('clipper',{native:1,threshold:20*Math.log10(.5)}))
    expect(fn(.45)).toBeCloseTo(.45)
    expect(fn(-1)).toBeCloseTo(-1+.5/Math.E)
    expect(stereoCoefficients(.5,true,false)).toEqual([.75,.375])
    expect(stereoCoefficients(1.5,true,true)).toEqual([-.625,1.25])
  })
})

describe('portable impulse responses',()=>{
  function impulse(wav:boolean) {
    const data=new Uint8Array(wav?48:58),v=new DataView(data.buffer)
    const tag=(at:number,s:string)=>data.set(new TextEncoder().encode(s),at)
    tag(0,wav?'RIFF':'FORM')
    v.setUint32(4,data.length-8,wav)
    tag(8,wav?'WAVEfmt ':'AIFFCOMM')
    v.setUint32(16,wav?16:18,wav)
    v.setUint16(20,1,wav)
    if(wav){
      v.setUint16(22,1,true);v.setUint32(24,44100,true);v.setUint16(34,16,true)
      tag(36,'data');v.setUint32(40,4,true)
    }else{
      v.setUint32(22,2);v.setUint16(26,16);v.setUint16(28,16398);v.setUint32(30,0xac440000)
      tag(38,'SSND');v.setUint32(42,12)
    }
    v.setInt16(data.length-4,-16384,wav);v.setInt16(data.length-2,8192,wav)
    return data.buffer
  }
  it('decodes big-endian AIFF and little-endian RIFF identically',()=>{
    const wav=readImpulse(impulse(true))
    expect(wav).toEqual(readImpulse(impulse(false)))
    expect(wav.frequency).toBe(44100)
    expect([...wav.right]).toEqual([-.5,.25])
    expect(()=>readImpulse(impulse(true).slice(0,47))).toThrow()
  })
  it('checks PCM length, preserves stereo levels and includes narrow reflections',()=>{
    const ir=storeImpulse('Room',Float32Array.of(0,1),Float32Array.of(.5,-.25))
    const fx={...effect('convolver'),impulse:ir}
    expect(isValidEffect(fx)).toBe(true)
    expect(cloneEffect(fx).impulse).not.toBe(ir)
    expect(isValidEffect({...fx,impulse:{...ir,pcm:'#'+ir.pcm.slice(1)}})).toBe(false)
    expect(isValidEffect({...fx,impulse:{...ir,frames:4}})).toBe(false)
    expect(impulseData(ir)[1][1]).toBeCloseTo(-.25)
    const short=new Float32Array(2)
    expect(resizeImpulse(Float32Array.of(0,1,0,0),short,true)).toBe(.25)
    expect([...short]).toEqual([0,.5])
  })
})

describe('native channel dynamics and pan modulation',()=>{
  it('matches measured gain, time, ratio and LFO knots',()=>{
    expect(limiterMs(1115)*44.1).toBeCloseTo(88,0)
    expect(limiterMs(5000)*44.1).toBeCloseTo(1886,0)
    expect(limiterRatio(.5)).toBeCloseTo(3.334,3)
    expect(limiterRatio(-.5)).toBeCloseTo(.731,3)
    expect(panRate(50000)).toBeCloseTo(5.0936)
    for(let n=0;n<=1000;n++){
      expect(limiterAmount(limiterRatio(n/500-1))).toBeCloseTo(n/500-1,9)
      expect(limiterTime(limiterMs(10*n))).toBeCloseTo(10*n,7)
      expect(panSpeed(panRate(n*55))).toBeCloseTo(n*55,7)
    }
  })

  it('calculates pan offsets and centered tremolo independently',()=>{
    const pan=(params:Record<string,number>)=>settings(effect('panomatic',params))
    expect(panLevels(pan({target:0,pan:.5}),0)).toEqual([.5,1])
    expect(panLevels(pan({target:1,depth:1}),.75)).toEqual([1,0])
    expect(panLevels(pan({target:2,depth:1}),.25)).toEqual([1.5,1.5])
  })

  it('bounds peaks, closes the gate and observes the stage order',()=>{
    const fx=effect('limiter',{native:1,limitCeiling:-6,compThreshold:-20,compRatio:2,limitGain:3,gateThreshold:-40,gateGain:0})
    const p=settings(fx)
    expect(channelTransfer(p,.001)).toBe(0)
    expect(channelTransfer(p,1)).toBeCloseTo(dbGain(-7))
    expect(channelDb(8,.5,0)).toBe(16)
    expect(channelLimit(p)(-2)).toBeCloseTo(-dbGain(-6))
  })

  it('preserves v5–7 inactive settings, reserved bytes and sidechain when edited',()=>{
    const fx=effect('limiter',{native:1,limitGain:-6,compRatio:.5,compKnee:-.4})
    for(const length of [161,168,169]){
      const state=writeEffect(fx,120,false)!.state.slice(0,length)
      state[0]=length===161?5:length===168?6:7
      state[160]=84
      if(length>=168)state[164]=3
      if(length===169)state[168]=17
      const decoded=readEffect('fruity limiter',new DataView(state.buffer),120)!
      expect(isValidEffect(decoded)).toBe(true)
      expect(decoded.params!.limitGain).toBeCloseTo(-6,1)
      expect(writeEffect(decoded,120,false)!.state).toEqual(state)
      decoded.params!.compKnee=.8
      const edited=writeEffect(decoded,120,false)!.state
      expect(edited.slice(76)).toEqual(state.slice(76))
      expect(new DataView(edited.buffer).getInt32(44,true)).toBe(800)
      expect(isValidEffect({...decoded,nativeState:'bad'})).toBe(false)
    }
  })

  it('round-trips offset views and rejects invalid state',()=>{
    const raw=new Int32Array([101,64,192,2,1,116,47182,101])
    const fx=readEffect('Fruity PanOMatic',new DataView(raw.buffer,4,24),120)!
    expect(isValidEffect(fx)).toBe(true)
    expect([...new Int32Array(writeEffect(fx,120,true)!.state.buffer)]).toEqual([...raw.slice(1,-1)])
    raw[6]=55001
    expect(readEffect('Fruity PanOMatic',new DataView(raw.buffer,4,24),120)).toBeUndefined()
    expect(readEffect('Fruity Limiter',new DataView(raw.buffer),120)).toBeUndefined()
  })
})
