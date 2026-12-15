import { describe, it, expect } from 'vitest'
import { cloneFm, fmFrequency, fmOperator, fmPatch, isFmSettings } from './fm'
import { addRouting } from './fmRouting'
import { fmCoeffs, fmDamping, fmProcess, fmStep } from './fmFilterDsp'
import { fmArtLevel, fmArtRelease, scheduleFm, validEnvelope, type FmEnvelope } from './fmArt'
import { nativeShape, nativeUnison } from './fmNative'
import { readSytrus } from './formatsSytrus'
import { writeSytrus } from './formatsSytrusWriter'

function envelope():FmEnvelope {
  return {bpm:90,hold:3,loop:1,points:[0,.8,.25,.75,0].map((level,i)=>({
    time:i*.125,level,tension:i===1?.125:0,shape:i===2?2:0,
  }))}
}
function synth(){
  const op=fmOperator(.0625,1,{shape:213,pitchRange:300,offsetHz:-2.34,volumeEnv:envelope(),
    pitchEnv:envelope(),modEnv:envelope()})
  const fm=fmPatch([op],[],{native:true,volume:1,filter:'lowpass',cutoff:1290,resonance:1,
    unison:9,unisonPhase:.25,unisonLevel:.5})
  const r=addRouting(fm)
  r.direct[0]=-.25
  Object.assign(r.filters[0]!,{next:-.3,stages:2,volumeEnv:envelope(),
    cutoffEnv:envelope(),resonanceEnv:envelope(),bands:[.8,.4,.2]})
  Object.assign(r.filters[1]!,{next:.6,filter:'highpass',output:0})
  Object.assign(r.filters[2]!,{filter:'bandpass',output:-.5,cutoffX:Array(65).fill(.2)})
  return fm
}

describe('Sytrus native paths',()=>{
  it('translates signed routes, unison, wave shape and articulators without collapsing multi-point envelopes',()=>{
    const original=synth(),patch=readSytrus(writeSytrus(original),90)!
    expect(isFmSettings(patch.fm)).toBe(true)
    expect(patch.fm).toMatchObject({native:true,unison:9,unisonPhase:.25,unisonLevel:.5})
    const op=patch.fm.operators[0]!
    expect(op).toMatchObject({ratio:.0625,shape:213,offsetHz:-2.34,pitchRange:300})
    expect(fmFrequency(op,440)).toBeCloseTo(25.16,6)
    for(const curve of [op.volumeEnv,op.pitchEnv,op.modEnv])expect(curve).toEqual(envelope())
    const r=patch.fm.routing!
    expect(r.direct[0]).toBeCloseTo(-.25,2)
    expect(r.filters[0]!.input[0]).toBe(1)
    expect(r.filters[0]!.next).toBeCloseTo(-.3,2)
    expect(r.filters[0]!.stages).toBe(2)
    expect(r.filters[0]!.bands![1]).toBeCloseTo(.4,2)
    for(const curve of [r.filters[0]!.cutoffEnv,r.filters[0]!.resonanceEnv,r.filters[0]!.volumeEnv])
      expect(curve).toEqual(envelope())
    expect(r.filters[1]!.next).toBeCloseTo(.6,2)
    expect(r.filters[1]!.filter).toBe('highpass')
    expect(r.filters[2]!.output).toBeCloseTo(-.5,2)
    expect(r.filters[2]!.cutoffX![1]).toBeCloseTo(.2,6)
    const faster=readSytrus(writeSytrus(original),180)!
    expect(faster.fm.operators[0]!.volumeEnv!.points[1]!.time).toBeCloseTo(.0625)
  })
  it('bounds and deep-copies all editable controls',()=>{
    const source=synth(),copy=cloneFm(source)
    copy.operators[0]!.volumeEnv!.points[1]!.level=2
    copy.routing!.filters[0]!.input[0]=NaN
    copy.routing!.filters[0]!.bands![0]=Infinity
    copy.routing!.filters[2]!.cutoffX![1]=-.1
    expect(isFmSettings(source)).toBe(true)
    expect(isFmSettings(copy)).toBe(false)
    expect(isFmSettings({...source,unison:10})).toBe(false)
    expect(isFmSettings({...source,routing:{...source.routing,primary:3}})).toBe(false)
    expect(validEnvelope({...envelope(),hold:2,loop:2})).toBe(false)
    expect(validEnvelope({...envelope(),points:Array(129).fill(envelope().points[0])})).toBe(false)
  })
  it('preserves incoming holds, loops and scheduled key release, even when chased',()=>{
    const env=envelope()
    expect(fmArtLevel(env,.2)).toBe(.8)
    expect(fmArtLevel(env,.25)).toBe(.25)
    expect(fmArtLevel(env,.3125)).toBe(.5)
    expect(fmArtLevel(env,.5625)).toBe(.5)
    expect(fmArtRelease(env)).toBe(.125)
    const changes:number[][]=[]
    const add=(value:number,time:number)=>changes.push([value,time])
    scheduleFm({setValueAtTime:add,linearRampToValueAtTime:add} as unknown as AudioParam,env,1,.5625,.5,2)
    expect(changes[0]).toEqual([.5,1])
    expect(changes.at(-1)).toEqual([0,1.625])
    expect(changes.every((v,i)=>!i||v[1]!>=changes[i-1]![1]!)).toBe(true)
  })
  it('interpolates shape and preserves asymmetric unison spread',()=>{
    expect(nativeShape(128,.125)).toBe(.5)
    expect(nativeShape(192,.125)).toBe(1)
    expect(nativeShape(256,.125)).toBe(.75)
    expect(nativeShape(320,.125)).toBe(.875)
    expect(nativeShape(512,.15)).toBe(-1)
    const pair=[0,1].map(i=>nativeUnison(2,i,43.85,1,100/128,1))
    expect(pair[0]!.cents).toBeCloseTo(43.85)
    expect(pair[1]!.cents).toBeCloseTo(-53.45)
    expect(pair[0]!.level).toBeCloseTo(.634*100/128)
    expect(nativeUnison(3,1,10,1,100/128,0).level).toBeCloseTo(.45996*1.21875)
  })
  it('matches the measured static and modulated state-variable transfer functions',()=>{
    const f=fmStep(.5,44100)
    expect(f).toBe(.172109375)
    expect(fmDamping(.5)).toBeCloseTo(.6)
    const amp=(freq:number,mix:number[],stages=1)=>{
      const sine=Float32Array.from({length:8820},(_,i)=>Math.sin(i*freq*2*Math.PI/44100))
      const out=[new Float32Array(8820),new Float32Array(8820)]
      const step=fmProcess(stages,mix,44100,fmStep,fmDamping)
      step([sine],out,new Float32Array([.5]),new Float32Array([0]))
      if(stages===1){
        const {num,den}=fmCoeffs(f,1,mix)
        const refs=new Float64Array(128)
        for(let i=0;i<refs.length;i++){
          refs[i]=num.reduce((a,v,j)=>a+v*(sine[i-j]??0)-(j?den[j]!*(refs[i-j]??0):0),0)
          expect(out[0]![i]).toBeCloseTo(refs[i]!,6)
        }
      }
      return Math.sqrt(out[0]!.slice(4410).reduce((a,v)=>a+v*v,0)/2205)
    }
    expect(amp(440,[1,0,0])).toBeCloseTo(1.051315,4)
    expect(amp(440,[1,0,0],2)).toBeCloseTo(1.105,3)
    expect(amp(220,[0,1,0])).toBeCloseTo(.1846,3)
    expect(amp(220,[0,0,1])).toBeCloseTo(.0336,3)
  })
})
