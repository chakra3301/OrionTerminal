// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { contourAt, melodyScore } from './waveContour'
import { analyzePitch, type AudioJob } from './wavePitch'
import { renderTune } from './waveStretch'
import { straight, stretchTo, type Tune } from './waveWarp'

const rate=44100
function finish<T>(job:AudioJob<T>) {
  let result=job.next()
  while(!result.done)result=job.next()
  return result.value
}
function voice(cents=0) {
  let phase=0
  const left=Float32Array.from({length:rate*2},(_,i)=>{
    phase+=2*Math.PI*440*2**(cents/1200*Math.sin(2*Math.PI*5*i/rate))/rate
    return .4*Math.sin(phase)
  })
  return {rate,left,right:left.map(n=>-n)}
}
function deviation(line:Float32Array) {
  const values=line.slice(12,-12)
  return 100*Math.sqrt(values.reduce((s,p)=>s+(p-69)**2,0)/values.length)
}

describe('Pitch editor expression',()=>{
  it('measurably flattens vibrato while preserving stereo phase and duration',()=>{
    const wave=voice(36)
    const contour=finish(analyzePitch(wave))
    const tune:Tune={blocks:contour.blocks.map(n=>({...n,variation:0})),markers:straight(wave.left.length),transpose:0,contour}
    const result=finish(renderTune(wave,tune,contour.attacks))
    const after=finish(analyzePitch(result))
    expect(deviation(contour.line)).toBeGreaterThan(20)
    expect(deviation(after.line)).toBeLessThan(7)
    expect(result.left.length).toBe(wave.left.length)
    expect(result.left.every((v,i)=>Math.abs(v+result.right[i]!)<1e-6)).toBe(true)
  })
  it('retains oscillator speed under a time stretch and applies independent level gain',()=>{
    const markers=stretchTo(straight(rate),rate*2)
    const block={pitch:69,target:69,start:0,end:rate,vibrato:40,rateHz:5,gain:-6}
    const tune={markers,blocks:[block],transpose:0}
    const peak=contourAt(tune,0,rate*.125,rate,rate*.25)
    const trough=contourAt(tune,0,rate*.175,rate,rate*.35)
    expect(peak.shift).toBeCloseTo(.4)
    expect(trough.shift).toBeCloseTo(-.4)
    expect(peak.gain).toBeCloseTo(10**(-.3))
  })
  it('blends adjacent corrected pitches without creating a glide through silence',()=>{
    const low={start:0,end:rate,pitch:60,target:61,transition:100}
    const high={start:rate,end:2*rate,pitch:65,target:67}
    const tune={blocks:[low,high],transpose:0,markers:straight(rate*2)}
    expect(contourAt(tune,0,rate-1,rate,rate-1).shift+60).toBeCloseTo(64,4)
    expect(contourAt(tune,1,rate,rate,rate).shift+65).toBeCloseTo(64)
    expect(contourAt(tune,1,rate+3000,rate,rate+3000).shift+65).toBeCloseTo(67)
    high.start+=rate*.1
    expect(contourAt(tune,0,rate-1,rate,rate-1).shift+60).toBeCloseTo(61)
  })
  it('converts warped melody blocks to sixteenth steps, bounded pitch and relative velocities',()=>{
    const wave=voice()
    const blocks=[{start:0,end:rate,pitch:69,target:69.22},{start:rate,end:2*rate,pitch:70,target:70,gain:-8}]
    const markers=[{source:0,out:0},{source:rate,out:rate*1.5},{source:rate*2,out:rate*3}]
    const {notes,length}=melodyScore({blocks,markers,transpose:2},wave,120,'synth')
    expect(length).toBe(24)
    expect(notes[0]).toMatchObject({channel:'synth',start:0,length:12,pitch:71,fine:22})
    expect(notes[1]).toMatchObject({start:12,length:12,pitch:72})
    expect(notes[1]!.velocity).toBeLessThan(notes[0]!.velocity)
    expect(notes[0]!.id).not.toBe(notes[1]!.id)
  })
})
