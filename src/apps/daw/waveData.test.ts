// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { pcm16 } from './audioPlan'
import { spectrumAnalyzer } from './waveDraw'
import { audibleSpan, fitView, modify, peakOf, saveHistory, sliceWave, zeroCrossing, zoomView, type Region, type Span } from './waveData'

function fixture(selection:Span=[1,4]):Region {
  return {
    wave:{left:Float32Array.of(0,.5,1,.25,0),right:Float32Array.of(0,-.5,0,-.25,0),rate:44100},
    selection,
  }
}

describe('Wave editor PCM regions',()=>{
  it('uses exclusive end frames, trims by both channels, and leaves the original intact',()=>{
    const region=fixture()
    const cut=modify(region,'cut')
    expect([...cut.wave.left]).toEqual([0,0])
    expect(cut.selection).toEqual([1,1])
    expect(modify(cut,'paste',0,sliceWave(region))).toEqual(region)
    expect([...modify(region,'crop').wave.left]).toEqual([.5,1,.25])
    expect(modify(region,'trim').wave).toEqual(sliceWave(region))
    expect([...modify(region,'reverse').wave.left]).toEqual([0,.25,1,.5,0])
    expect([...region.wave.left]).toEqual([0,.5,1,.25,0])
    region.wave.right[4]=.5
    expect(audibleSpan(region.wave)).toEqual([1,5])
    expect(()=>modify(modify(fixture(),'silence'),'trim')).toThrow(/threshold/)
  })
  it('edits selection edges symmetrically and handles single samples without NaN',()=>{
    const region=fixture()
    expect([...modify(region,'fadeIn').wave.left]).toEqual([0,0,.5,.25,0])
    expect([...modify(region,'fadeOut').wave.left]).toEqual([0,.5,.5,0,0])
    expect([...modify(region,'declick').wave.left]).toEqual([0,0,1,0,0])
    expect(peakOf(modify(fixture([2,3]),'fadeIn').wave)).toBe(.5)
    expect(peakOf(modify(region,'silence').wave)).toBe(0)
    expect(modify(region,'insertSilence',.25).wave.left.length).toBe(11030)
  })
  it('normalizes with linked channel gains and subtracts independent DC offsets',()=>{
    const region=fixture()
    const normalized=modify(region,'normalize').wave
    expect(peakOf(normalized)).toBeCloseTo(.99)
    expect(normalized.right[1]).toBeCloseTo(-.495)
    expect(peakOf(modify(region,'gain',6).wave)).toBeCloseTo(1.99526)
    const dc=modify(region,'dc').wave
    for(const data of [dc.left,dc.right]) expect(data.reduce((a,x)=>a+x,0)).toBeCloseTo(0)
  })
  it('routes, widens and reverses polarity within a selection',()=>{
    const region=fixture([2,3])
    const mono=modify(region,'mono')
    expect([...mono.wave.left]).toEqual([0,.5,.5,.25,0])
    expect(modify(region,'width',0)).toEqual(mono)
    expect(modify(region,'width',1)).toEqual(region)
    expect(modify(region,'swap').wave.right[2]).toEqual(1)
    expect(modify(region,'left').wave.right[2]).toEqual(1)
    expect(modify(region,'right').wave.left[2]).toEqual(0)
    expect(modify(region,'invert').wave.left[2]).toBe(-1)
  })
  it('resamples the selection and exports valid interleaved PCM16 with the expected frame count',async()=>{
    const region=modify(fixture(),'speed',-12)
    expect(region.selection).toEqual([1,7])
    expect([...region.wave.left]).toEqual([0,.5,.75,1,.625,.25,.25,0])
    const wave=sliceWave(region)
    const raw=new DataView(await pcm16(wave.left,wave.right,wave.rate).arrayBuffer())
    expect(raw.getUint32(40,true)).toBe(24)
    expect(raw.getInt16(44,true)).toBe(16384)
    expect(raw.getInt16(46,true)).toBe(-16384)
  })
  it('bounds zoom, snaps to a zero crossing and keeps recent history',()=>{
    expect(fitView([-4,44],40)).toEqual([0,40])
    expect(zoomView([0,100],2,40,100)).toEqual([20,70])
    const region=fixture()
    expect([0,4]).toContain(zeroCrossing(region.wave,2))
    expect(saveHistory(Array(40).fill(region),region)).toHaveLength(32)
  })
  it('locates a known tone in a stereo FFT even with opposite polarity channels',()=>{
    const left=Float32Array.from({length:1024},(_,i)=>Math.sin(i*2*Math.PI*32/1024))
    const right=Float32Array.from(left,x=>-x)
    const bands=spectrumAnalyzer({left,right,rate:44100})(512)
    expect(bands.indexOf(Math.max(...bands))).toBe(32)
    expect(bands[32]).toBeCloseTo(0)
    expect(bands[96]).toBeLessThan(-90)
  })
})
