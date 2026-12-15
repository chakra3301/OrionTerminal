// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { bandsOf, cloneEffect, controls, delaySeconds, denormalize, initialBands, isValidEffect, normalize, presets, settings } from './fx'
import { impulseSide } from './fxAudio'
import { compressorDb, dbGain, filterBands, frequencyX, response, shapeFunction, xFrequency } from './fxMath'
import { effects } from './project'
import { type Effect, type EffectType } from './model'

const effect = (type:EffectType,params?:Record<string,number>):Effect=>({type,mix:1,enabled:true,amount:.45,params})

describe('effect parameters and project compatibility',()=>{
  it('round-trips all controls, legacy amounts and factory programs',()=>{
    for(const type of Object.keys(effects) as EffectType[]) {
      for(const amount of [0,.45,1]) {
        expect(isValidEffect({...effect(type),amount})).toBe(true)
        for(const c of Object.values(controls(type,amount))) {
          expect(c.initial).toBeGreaterThanOrEqual(c.min)
          expect(c.initial).toBeLessThanOrEqual(c.max)
          for(const v of [c.min,c.initial,c.max])expect(denormalize(c,normalize(c,v))).toBeCloseTo(v,9)
        }
      }
      for(const {params,mix,bands} of presets(type)) {
        const next={...effect(type,params),mix,bands}
        expect(isValidEffect(JSON.parse(JSON.stringify(next)))).toBe(true)
        expect(cloneEffect(next)).toEqual(next)
      }
    }
    expect(settings({...effect('lowpass',{trim:-3}),amount:0})('cutoff')).toBe(30)
    expect(bandsOf({...effect('eq'),amount:1})[5]!.gain).toBe(12)
  })

  it('rejects unknown types, out-of-range knobs, malformed EQ arrays and feedback loops at unity',()=>{
    for(const bad of [
      {...effect('delay'),type:'constructor'},
      effect('delay',{feedback:1}),effect('delay',{sync:2.1}),effect('reverb',{decay:Infinity}),
      effect('reverb',{constructor:2}),effect('compressor',{knee:NaN}),effect('lowpass',{cutoff:0}),
      {...effect('eq'),bands:initialBands().slice(1)},
      {...effect('drive'),bands:initialBands()},
      ...[{enabled:1},{frequency:10},{type:'__proto__'},{gain:19},{q:0}].map(bad=>({
        ...effect('eq'),bands:initialBands().map((b,i)=>i===4?{...b,...bad}:b),
      })),
    ])expect(isValidEffect(bad)).toBe(false)
  })

  it('keeps history independent when an EQ knob or band is edited',()=>{
    const before={...effect('eq',{trim:-4}),bands:initialBands()}
    const after=cloneEffect(before)
    after.bands![2]!.gain=6
    after.params!.trim=2
    expect(before.params!.trim).toBe(-4)
    expect(before.bands[2]!.gain).toBe(0)
  })
})

describe('filter and nonlinear transfer functions',()=>{
  it('plots frequencies logarithmically and calculates exact peak gain at the band center',()=>{
    const bands=initialBands()
    for(const hz of [20,35,500,1500,11600,20000]) {
      expect(xFrequency(frequencyX(hz))).toBeCloseTo(hz,7)
      expect(response(bands)(hz)).toBeCloseTo(0,7)
    }
    const peak=bands[3]!
    peak.gain=12
    expect(response(bands)(peak.frequency)).toBeCloseTo(12,7)
    peak.enabled=false
    expect(response(bands)(peak.frequency)).toBeCloseTo(0,7)
  })

  it('distinguishes shelves, cuts, notches and all four roll-off slopes',()=>{
    const bands=initialBands()
    bands[0]!.gain=8
    bands[6]!.gain=-6
    expect(response(bands)(20)).toBeGreaterThan(7)
    expect(response(bands)(18000)).toBeLessThan(-5.5)
    bands[2]!.type='notch'
    expect(response(bands)(295)).toBeLessThan(-90)
    for(const slope of [0,1,2,3]) {
      const low=filterBands(effect('lowpass',{slope,q:Math.SQRT1_2,cutoff:1200}))
      const high=filterBands(effect('highpass',{slope,q:Math.SQRT1_2,cutoff:1200}))
      expect(response(low)(1200)).toBeCloseTo(-3.0103*(slope+1),4)
      expect(response(low)(5000)).toBeLessThan(-23*(slope+1))
      expect(response(high)(300)).toBeLessThan(-23*(slope+1))
    }
  })

  it('saturates symmetrically, respects hard and soft ceilings and removes drive bias at silence',()=>{
    for(const softness of [0,.5,1]) {
      const limit=shapeFunction(effect('limiter',{ceiling:-5,softness}))
      const clip=shapeFunction(effect('clipper',{threshold:-5,softness}))
      for(let i=-100;i<=100;i++){
        const v=i/25
        expect(Math.abs(limit(v))).toBeLessThanOrEqual(dbGain(-5))
        expect(clip(v)).toBeCloseTo(-limit(-v),8)
      }
    }
    for(const curve of [0,1,2]) {
      const drive=shapeFunction(effect('drive',{gain:6,curve,bias:.08}))
      expect(drive(0)).toBe(0)
      expect(drive(.6)).not.toBeCloseTo(.6,3)
    }
  })

  it('compresses above threshold with a smooth knee',()=>{
    expect(compressorDb(-28,-20,4,4)).toBe(-28)
    expect(compressorDb(-12,-20,4,4)).toBe(-18)
    expect(compressorDb(-20,-20,4,4)).toBeCloseTo(-20.375)
    expect(compressorDb(-20,-20,4,0)).toBe(-20)
  })
})

describe('time effects',()=>{
  it('derives dotted and triplet subdivisions and honors free time independently',()=>{
    expect(delaySeconds(4,700,120)).toBe(.375)
    expect(delaySeconds(2,700,60)).toBeCloseTo(1/3)
    expect(delaySeconds(0,123,75)).toBe(.123)
    expect(delaySeconds(7,700,30)).toBe(4)
  })
  it('generates repeatable, decorrelated, energy-normalized room tails',()=>{
    const tail=(side:number)=>impulseSide(44100,1,.65,.86,side)
    const left=tail(0),right=tail(1),tailCopy=tail(0)
    expect(left.length).toBe(44100)
    expect(left.every((v,i)=>v===tailCopy[i])).toBe(true)
    function dot(a:Float32Array,b:Float32Array) {return a.reduce((sum,v,i)=>sum+v*b[i]!,0)}
    expect(dot(left,left)).toBeCloseTo(.88**2,5)
    expect(Math.abs(dot(left,right))).toBeLessThan(.05)
    const first=left.slice(0,4410),last=left.slice(-4410)
    expect(dot(first,first)).toBeGreaterThan(1e4*dot(last,last))
  })
})
