import { describe,expect,it } from 'vitest'
import { curve } from './formatsCurve'
import { lightEnvelope,lightMotion,lightUnison,lightHarmonizer } from './harmlessMotion'
import { harmonicColor } from './harmonicShape'
import { harmonicResponse } from './harmonicFilter'
import type { HarmonicLayer } from './harmonicBank'

const voice=lightUnison()
function neutral(){
  const v=new Float64Array(106)
  v[27]=1000
  v[31]=1000
  v[47]=1
  v[54]=8192
  return v
}

describe('Harmless per-note motion',()=>{
  it('preserves voiced center and alternating detune above and below the note',()=>{
    const pitches=(count:number,mode:number)=>Array.from({length:count},(_,i)=>
      Number((1200*Math.log2(voice(count,i,mode,1,.5).ratio)).toFixed(4)))
    expect(pitches(3,0)).toEqual([65.775,0,-69.675])
    expect(pitches(4,0)).toEqual([65.775,-26.725,23.225,-88.575])
    expect(pitches(5,1)).toEqual([75,-37.5,0,37.5,-75])
    expect(pitches(2,2)).toEqual([66.7854,-80.7324])
    expect(voice(1,0,2,1,.5)).toEqual({ratio:1,phase:0})
  })
  it('winds the Blurred phase independently of the voice pan',()=>{
    expect(voice(3,1,2,1,.5).phase).toBe(.625)
    expect(voice(3,0,2,1,.5).phase).toBeCloseTo(.98847,4)
    expect(voice(3,2,0,1,.5).phase).toBeCloseTo(1/3,6)
    expect(voice(5,3,1,0,.5)).toEqual({ratio:1,phase:.3})
  })
  it('uses the global phase only when requested and respects the LFO source',()=>{
    const v=neutral()
    v[89]=5000;v[42]=1000
    const motion=(time:number,globalTime=0)=>lightMotion(v,time,69,.75,.25,curve,0,globalTime)
    expect(motion(.25).pitch).toBeCloseTo(-1200,6)
    expect(motion(.25,.5).pitch).toBeCloseTo(1200,6)
    v[86]=12
    expect(motion(.25).pitch).toBeCloseTo(900,6)
    v[88]=1000
    expect(motion(2.5).lfo).toBeCloseTo(.1875,6)
  })
  it('scales filter depth into the available headroom in adaptive mode',()=>{
    const v=neutral()
    v[54]=6144;v[52]=1000;v[49]=1000
    const cutoff=()=>lightMotion(v,0,60,.5,0,curve).cutoff
    expect(cutoff()).toBe(8192)
    v[53]=1
    expect(cutoff()).toBe(7168)
    v[52]=-1000
    expect(cutoff()).toBe(3072)
    v[47]=0
    expect(cutoff()).toBe(4096)
  })
  it('varies initial level below 200 ms and routes note-on separately from note-off',()=>{
    const v=neutral()
    const amp=(t:number,on=1,off=.5)=>lightEnvelope(v,t,1,on,off)
    v[26]=100
    expect(amp(.03)).toBeCloseTo(.85,1)
    v[26]=500
    expect(amp(.03)).toBeCloseTo(.052,2)
    expect(amp(.03,.125)).toBe(amp(.03))
    v[29]=1
    expect(amp(.03,.125)).toBeCloseTo(.061,2)
    expect(amp(.03)).toBeCloseTo(1,4)
    v[28]=740
    expect(amp(1.1,.5,0)).toBe(amp(1.1,.5,1))
    v[30]=1
    expect(amp(1.1,.5,0)).toBeGreaterThan(amp(1.1,.5,.5))
    expect(amp(1.1,.5,1)).toBeLessThan(.001)
  })
  it('starts per-partial damping after the attack and scales its duration with squared velocity',()=>{
    const v=neutral()
    const bank={light:true,options:[]} as unknown as HarmonicLayer
    const shade=harmonicColor(bank,69,harmonicResponse)
    const response=(t:number,velocity:number)=>shade(v,new Float64Array(40),t,1,velocity)
    v[31]=700;v[32]=1
    const a=response(.4043,24/128)
    expect(a(440,0)).toBeCloseTo(Math.exp(-5.934*.4),3)
    expect(a(880,1)).toBeCloseTo(a(440,0)**2,5)
    expect(response(.4043,100/128)(440,0)).toBeCloseTo(Math.exp(-.491*.4),3)
    v[26]=500
    expect(response(.4,.5)(440,0)).toBe(1)
    v[35]=1
    expect(response(.9,.5)(440,0)).toBe(1)
    expect(response(1.2,.5)(440,0)).toBeLessThan(1)
  })
})


describe('Harmless partial processing',()=>{
  const bank={light:true,options:[]} as unknown as HarmonicLayer
  const m=new Float64Array(40)
  it('normalizes a cubic harmonizer at different spreads and wet values',()=>{
    const harmonize=lightHarmonizer()
    const v=neutral()
    v[79]=1000;v[80]=500;v[83]=256
    const input=Float64Array.from({length:256},(_,i)=>1/(i+1))
    const a=harmonize(input,v,1,0)
    expect(a[0]).toBeCloseTo(.4572,3)
    expect(a[1]!*2).toBeCloseTo(1.344,3)
    expect(a[3]!*4).toBeCloseTo(1.727,3)
    v[79]=500
    expect(harmonize(input,v,1,0)[0]).toBeCloseTo(.771,3)
    v[79]=1000;v[82]=1
    expect(harmonize(input,v,.5,0)[0]).toBeCloseTo(.6849,3)
    expect(harmonize(input,v,0,0)).toEqual(input)
    expect(harmonize(input,v,1,0,j=>j?1:0)[0]).toBe(0)
    expect(input[0]).toBe(1)
  })
  it('changes frequency independently of amplitude at the Freq setting',()=>{
    const v=neutral()
    v[71]=1000;v[72]=2;v[73]=50;v[102]=9
    const filter=harmonicColor(bank,33,harmonicResponse)(v,m,.5)
    expect(filter(55,0)).toBe(1)
    expect(filter.shift!(55,0)*55).toBeCloseTo(43.051,3)
    expect(filter.shift!(110,1)*110).toBeCloseTo(86.134,3)
  })
  it('scales self-oscillation with resonance and suppresses stationary peaks under motion tracking',()=>{
    const v=neutral()
    v[54]=5100;v[56]=640;v[59]=750
    const process=harmonicColor(bank,33,harmonicResponse)
    const fixed=process(v,m,.12)
    expect(fixed.oscillator).toBeCloseTo(1691.24,0)
    expect(fixed.self).toBeCloseTo(1.008,3)
    expect(fixed(1650,29)).toBeCloseTo(9.56,1)
    v[64]=1
    expect(process(v,m,.13).self).toBe(0)
    v[54]=5350
    expect(process(v,m,.14).self).toBeCloseTo(fixed.self,6)
  })
})
