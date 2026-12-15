// @vitest-environment node
import { describe,expect,it } from 'vitest'
import { additivePart, cloneAdditive, defaultAdditive, isAdditiveSettings, partialLevel, partialRatio, spectrum } from './additive'
import { analyzeTimbre, customHarmonics, drawPartial, fromWave, harmonicPresets } from './additivePresets'
import { addChannel, change, newProject, startHistory, travel } from './project'
import { parseProject } from './persistence'

describe('Harmonic synthesizer',()=>{
  it('validates factory patches and rejects unsafe arrays and feedback values',()=>{
    expect(harmonicPresets.length).toBe(16)
    for(const preset of harmonicPresets)expect(isAdditiveSettings(preset.settings),preset.name).toBe(true)
    const bad=cloneAdditive(defaultAdditive)
    bad.parts[1]!.amplitudes[18]=NaN
    expect(isAdditiveSettings(bad)).toBe(false)
    bad.parts[1]!.amplitudes=Array(64)
    expect(isAdditiveSettings(bad)).toBe(false)
    bad.parts.pop()
    bad.parts[0]!.resonance=1000
    expect(isAdditiveSettings(bad)).toBe(false)
    expect(customHarmonics('not-json')).toEqual([])
    expect(customHarmonics(JSON.stringify([{name:'invalid',settings:bad},...harmonicPresets]))).toEqual(harmonicPresets)
  })
  it('round trips a two-part patch and detaches nested arrays before editing',()=>{
    const project=newProject()
    addChannel(project,'additive','Harp').additive=cloneAdditive(defaultAdditive)
    const h=change(startHistory(project),p=>{
      const a=p.channels.at(-1)!.additive!
      a.parts[0]!.phases[2]=.21
      a.parts[1]!.amplitudes[4]=.2
      a.parts[1]!.subs[1]=.9
    })
    expect(parseProject(JSON.parse(JSON.stringify(h.current))).channels.at(-1)!.additive!.parts[1]!.subs[1]).toBe(.9)
    expect(travel(h,false).current.channels.at(-1)!.additive).toEqual(defaultAdditive)
    const broken=structuredClone(h.current)
    broken.channels.at(-1)!.additive!.parts[0]!.phases[2]=1.2
    expect(()=>parseProject(broken)).toThrow(/harmonic/)
  })
  it('draws across skipped partials in both directions',()=>{
    const a=Array(5).fill(.1)
    expect(drawPartial(a,0,0,4,1)).toEqual([0,.25,.5,.75,1])
    expect(drawPartial(a,4,1,0,0)).toEqual([0,.25,.5,.75,1])
    expect(drawPartial(a,0,0,0,.8)).toEqual([.8,.1,.1,.1,.1])
    expect(a.every(v=>v===.1)).toBe(true)
  })
  it('uses measured subharmonic ratios and tracks fractional spacing independently of part pitch',()=>{
    const part=additivePart(h=>h===1?1:0,{subs:[1,1,1],spacing:1.07})
    expect(partialRatio(part,3)).toBeCloseTo(4.21)
    const tones=spectrum(part,440,22050,0,()=>0)
    expect(tones.map(t=>[t.ratio,t.level])).toEqual([[2.5,.4],[1.5,2/3],[.5,1],[1,1]])
    part.below=true
    expect(spectrum(part,440,22050,0,()=>0).map(t=>t.ratio)).toEqual([.125,.25,.5,1])
  })
  it('keeps phase after seeking while excluding out-of-band partials',()=>{
    const part=additivePart(h=>1/h)
    part.phases[0]=.25
    const tones=spectrum(part,440,1000,1/880,()=>0)
    expect(tones.length).toBe(2)
    expect(tones[0]!.phase).toBeCloseTo(Math.PI*1.5)
    expect(tones[1]!.phase).toBeCloseTo(0)
    expect(tones[1]!.level).toBeCloseTo(.5)
  })
  it('starts the attack at zero, reaches the peak and settles to sustain',()=>{
    const part=additivePart(()=>0,{attack:.125,decay:.5,sustain:.42})
    expect(partialLevel(part,0)).toBe(0)
    expect(partialLevel(part,.0625)).toBe(.5)
    expect(partialLevel(part,.125)).toBe(1)
    expect(partialLevel(part,2)).toBeCloseTo(.42,4)
  })
})
describe('recorded timbre transfer',()=>{
  const rate=44100,frequency=329.62756
  const data=Float32Array.from({length:rate},(_,i)=>{
    const t=2*Math.PI*frequency*i/rate
    return .4*Math.sin(t+.41)+.2*Math.sin(2*t+.82+Math.PI*.5)+.1*Math.sin(5*t+2.05+Math.PI)
  })
  it('recovers amplitudes and relative phase from non-integer frequencies',()=>{
    const {amplitudes,phases}=analyzeTimbre(data,rate,frequency,21827)
    expect(amplitudes[0]).toBe(1)
    expect(amplitudes[1]).toBeCloseTo(.5,3)
    expect(amplitudes[2]).toBe(0)
    expect(amplitudes[4]).toBeCloseTo(.25,3)
    expect(phases[0]).toBeCloseTo(0,4)
    expect(phases[1]).toBeCloseTo(.25,3)
    expect(phases[4]).toBeCloseTo(.5,3)
  })
  it('finds a voiced region on the right side and handles silence safely',async()=>{
    const silent=new Float32Array(rate)
    const signal=new AbortController().signal
    const a=await fromWave({rate,left:silent,right:data},signal)
    expect(Math.abs(a.frequency-frequency)).toBeLessThan(2)
    expect(a.amplitudes[4]).toBeCloseTo(.25,2)
    await expect(fromWave({rate,left:silent,right:silent},signal)).rejects.toThrow(/stable note/)
    expect(()=>analyzeTimbre(silent,rate,frequency,200)).toThrow(/audible/)
  })
})
