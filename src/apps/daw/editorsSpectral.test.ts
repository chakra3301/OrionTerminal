// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { imageOf } from './editorsSpectral'
import { clipProbe } from './editorsAudio'
import { emptyProject } from './model'
import { placeAudio } from './media'
import { tempoMap } from './tempo'

describe('Playlist waveform display',()=>{
  it('caches independent stereo peaks and a bounded spectrogram by source',()=>{
    const rate=44100
    const tone=Float32Array.from({length:rate},(_,i)=>i<rate/2?.8*Math.cos(i*2*Math.PI*440/rate):0)
    const task=imageOf({left:tone,right:tone.map(v=>-.125*v),rate})
    let value=task.next()
    while(!value.done)value=task.next()
    const {left,right,bins,rows}=value.value
    expect(left.length).toBeLessThanOrEqual(2048)
    expect(left[100]).toBeCloseTo(.8,2)
    expect(right[100]).toBeCloseTo(.1,2)
    const row= Math.floor(rows*(1-Math.sqrt(440*2/rate)))
    expect(bins[100*rows+row]!).toBeGreaterThan(170)
    expect(bins[100*rows+row-20]!).toBeLessThan(10)
    expect(left[300]).toBe(0)
    expect(right[300]).toBe(0)
    expect(bins[300*rows+row]).toBe(0)
  })

  it('samples the current repeat, trim and fade even for reversed sources',()=>{
    const p=emptyProject()
    p.bpm=120
    const c=placeAudio(p,{duration:2,sample:'data:audio/wav;base64,AAA=',filename:'Keys.wav',peaks:[]},{step:0,track:0})
    const a=p.patterns.at(-1)!,clip=p.clips[0]!
    Object.assign(c,{reverse:true,sampleStart:.25,sampleEnd:.75})
    Object.assign(clip,{length:32,gain:2,fadeIn:4,offset:1})
    const probe=clipProbe(a,c,clip,p.bpm,tempoMap(p))
    expect(probe(0)?.gain).toBe(0)
    expect(probe(0)?.index).toBeCloseTo(.75-1/16)
    expect(probe(2)?.gain).toBeCloseTo(1)
    expect(probe(8)).toBeUndefined()
    expect(probe(15)).toEqual({index:.75,gain:2})
    expect(clipProbe(a,c,clip,p.bpm,tempoMap(p),false,false)(0)?.gain).toBe(1)
  })
})
