import { describe, expect, it } from 'vitest'
import { beepImage, beepPixels, isBeepImage } from './classicImage'
import { beepFrames, beepFrequency, imageEngine, sineTable } from './classicImageDsp'
import { defaultClassic, isClassicPatch, cloneClassic } from './classicSynth'
import { readBeep, readBitmap, writeBeep, writeBitmap } from './formatsBeep'

describe('BeepMap',()=>{
  it('reads uncompressed bottom-up, top-down and 16 bit maps, including row padding',()=>{
    const pixels=Uint8Array.of(220,19,70,2,254,4,5,6,7,8,9,10)
    const image=beepImage(2,2,pixels)
    const bitmap=writeBitmap(image)
    expect(readBitmap(bitmap)).toEqual(image)
    const v=new DataView(bitmap.buffer)
    v.setInt32(22,-2,true)
    expect(beepPixels(readBitmap(bitmap)!)).toEqual(Uint8Array.from([...pixels.slice(6),...pixels.slice(0,6)]))
    v.setInt32(18,1,true)
    v.setUint16(28,16,true)
    v.setInt32(2,62,true);v.setInt32(34,8,true)
    v.setUint16(54,0x7c00,true)
    v.setUint16(58,0x03e0,true)
    expect(beepPixels(readBitmap(bitmap.slice(0,62))!)).toEqual(Uint8Array.of(255,0,0,0,255,0))
  })
  it('checks bounded dimensions, unsupported compression and extra bytes',()=>{
    const p=defaultClassic('beepmap')
    const bytes=writeBeep(p)
    expect(readBeep(bytes)?.image).toEqual(p.image)
    const bad=cloneClassic(p)
    bad.image!.rgb=bad.image!.rgb.replace(/./,'!')
    expect(isClassicPatch(p)).toBe(true)
    expect(isClassicPatch(bad)).toBe(false)
    expect(isBeepImage({width:0,height:1,rgb:''})).toBe(false)
    expect(()=>beepImage(1024,256,new Uint8Array(3*1024*256))).toThrow()
    for(const offset of [0,4,8,12,32,60,64,68+2,68+10,68+18,68+22,68+28,68+30]){
      const copy=bytes.slice()
      new DataView(copy.buffer).setUint32(offset,0x7fffffff,true)
      expect(readBeep(copy)).toBeUndefined()
    }
    expect(readBeep(bytes.slice(0,-1))).toBeUndefined()
  })
  it('matches native frame counts and both pitch scales for an isolated pixel',()=>{
    expect([1,256,512,768,1024,2048,3072,3840].map(beepFrames)).toEqual([64,127,204,301,422,1279,3333,6598])
    expect([-.5,0,.5].map(y=>beepFrequency(440,y,2400,false))).toEqual([440,880,1760])
    expect([-.5,0,.5].map(y=>beepFrequency(440,y,2400,true))).toEqual([40,880,2680])
    expect(beepFrequency(110,.5,600,true)).toBe(670)
  })
  it('scans columns without cross-talk, terminates its final ramp and restarts on loop',()=>{
    const pixels=Uint8Array.of(255,0,0,0,255,0)
    const values=defaultClassic('beepmap').values
    function render(loop:boolean){
      values[5]=Number(loop)
      const scan=imageEngine(44100,{pixels,width:2,height:1},{hz:440,elapsed:0,values},sineTable(),beepFrames,beepFrequency)
      const left=new Float32Array(1200),right=new Float32Array(1200)
      expect(scan(left,right,0,1200)).toBe(loop)
      return [left,right] as const
    }
    const [l,r]=render(false)
    expect(l.slice(0,204).some(Boolean)).toBe(true)
    expect(r.slice(0,204).some(Boolean)).toBe(false)
    expect(l.slice(408).some(Boolean)).toBe(false)
    expect(r.slice(408,612).some(Boolean)).toBe(true)
    expect(r.slice(612).some(Boolean)).toBe(false)
    expect(render(true)[0].slice(612).some(Boolean)).toBe(true)
  })
})
