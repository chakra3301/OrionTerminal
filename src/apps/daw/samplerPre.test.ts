// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { exportFlEdits, importSequence, openFlSource } from './formats'
import { writeFlp } from './formatsFlWriter'
import { readPreBlock, writePreBlock } from './formatsFlPre'
import { waveLoop } from './formatsSlices'
import { emptyProject, makeChannel } from './model'
import { clipSlope, precompute, SampleProcessingCache } from './samplerPre'
import { isSamplerSettings, sampleRates, type SamplerSettings } from './samplerSettings'

const ctx={
  createBuffer(channels:number,length:number,sampleRate:number) {
    const planes=Array.from({length:channels},()=>new Float32Array(length))
    return {getChannelData:(index:number)=>planes[index],length,numberOfChannels:channels,sampleRate} as AudioBuffer
  },
}
function compute(s:SamplerSettings,x:number[],y?:number[],reverse=false,normalize=false) {
  const source=ctx.createBuffer(y?2:1,x.length,44100)
  source.getChannelData(0).set(x)
  if(y)source.getChannelData(1).set(y)
  const c={...makeChannel('sample','Test',1),sampler:s,reverse,normalize}
  const work=precompute(ctx,c,source)
  for(;;) {
    const item=work.next()
    if(!item.done)continue
    return {left:[...item.value.buffer.getChannelData(0)],
      right:item.value.buffer.numberOfChannels>1?[...item.value.buffer.getChannelData(1)]:[],
      loop:item.value.loop}
  }
}

describe('Sampler source processing',()=>{
  it('validates independent controls, switch types, beat lengths and native integer positions',()=>{
    expect(isSamplerSettings({preOffset:.5,preTrim:128,preDelay:-30,preFadeIn:913,preLoop:true,beats:1})).toBe(true)
    for(const s of [{preSwap:1},{preTrim:300},{preFadeIn:-1},{prePogo:1.5},{preOffset:NaN},
      {preEdge:6},{beats:0},{preBoost:65},{preFrequency:1024},{preDelay:4096}])
      expect(isSamplerSettings(s)).toBe(false)
  })
  it('keeps pre- and post-24.2 native source times independent of PPQ and user multiplier',()=>{
    for(const modern of [true,false]){
      const s={time:1.5,beats:2}
      const view=new DataView(new ArrayBuffer(168))
      const c=makeChannel('sample','Sample',1)
      c.duration=.5
      writePreBlock({...c,sampler:s},view,false,modern)
      expect(modern?view.getFloat32(96,true):view.getInt32(96,true)).toBe(384)
      readPreBlock(c,view,false)
      expect(c.sampler?.beats).toBe(2)
      expect(sampleRates(c,60,120)).toEqual({stretch:1,rate:.5})
      expect(sampleRates(c,60,180)).toEqual({stretch:1,rate:.75})
      c.sampler={...s,mode:'stretch'}
      expect(sampleRates(c,60,120)).toEqual({stretch:3,rate:1})
    }
  })
  it('exchanges all source controls and safely changes only known original FLP bits',()=>{
    const p=emptyProject()
    const c=makeChannel('sample','Tone',1)
    p.channels.push(c)
    const s=c.sampler={preFadeIn:256,preFadeOut:93,preTrim:76,preOffset:.25,preBoost:6,preDelay:-10,preDc:true,
      preInvert:true,preSwap:true,prePan:true,preLoop:true,preRing:231,preFrequency:17,preCrossfade:16,prePogo:108,beats:4}
    const bytes=writeFlp(p,new Map([[c.id,'Tone.wav']]))
    const saved=bytes.slice()
    const {project,source}=openFlSource(bytes,'demo.flp')
    const d=project.channels[0]!
    expect(d.sampler).toMatchObject(s)
    expect(exportFlEdits(source,project)).toEqual(saved)
    Object.assign(d.sampler!,{preLoop:false,preDelay:17,preFadeOut:138,prePan:false,preRing:37,preBoost:50,preOffset:.75,beats:8})
    d.reverse=true
    const copy=exportFlEdits(source,project)
    expect(copy.length).toBe(saved.length)
    expect(copy.filter((n,i)=>n!==saved[i]).length).toBeLessThan(14)
    const result=importSequence(copy,'edited.flp').project.channels[0]!
    expect(result.reverse).toBe(true)
    expect(result.source).toBe('Tone.wav')
    expect(result.sampler).toMatchObject({preSwap:true,preFrequency:17,preRing:37,preDelay:17,preFadeOut:138,preOffset:.75,beats:8})
    expect(result.sampler?.preLoop).toBeFalsy()
    expect(result.sampler?.prePan).toBeFalsy()
    expect(bytes).toEqual(saved)
  })
  it('matches native trim thresholds, DC removal, level and signed stereo shift',()=>{
    const q=1/32768
    expect(compute({preTrim:16},[0,15*q,16*q,.5,12*q]).left).toEqual([16*q,.5])
    expect(compute({preDc:true,preInvert:true,preBoost:8},[.25,.5]).left).toEqual([.1875,-.1875])
    const out=compute({preDelay:-2},[.125,.25],[.5,.75])
    expect(out.left).toEqual([.125,.25,0,0])
    expect(out.right).toEqual([0,0,.5,.75])
    expect(compute({preSwap:true},[.125,.25],[.5,.75]).left).toEqual([.5,.75])
  })
  it('preserves fade endpoints, stereo pan, loop region and ring frequency',()=>{
    const x=Array.from({length:81},()=>.25)
    expect(compute({preFadeOut:512},x).left[20]).toBe(.125)
    expect(compute({preFadeIn:256},x).left[20]).toBe(.0625)
    const fade=compute({prePan:true},x)
    expect(fade.left[40]).toBeCloseTo(Math.SQRT1_2*.25,6)
    expect(fade.right[80]).toBe(.25)
    const ring=compute({preRing:256,preFrequency:64},x,x)
    expect(ring.left[20]).toBeCloseTo(.25,6)
    expect(ring.right[0]).toBeCloseTo(.25,6)
    expect(ring.right[20]).toBeCloseTo(0,6)
    expect(compute({preCrossfade:512},x.slice(0,80)).loop).toEqual({start:.25,end:1})
    expect(compute({preCrossfade:512,preLoop:false},x).loop).toBeUndefined()
    expect(compute({preBoost:64,preClip:true},x).left[0]).toBe(1)
    expect(compute({preBoost:14,preFadeIn:128,preFadeOut:128},x,undefined,false,true).left[40]).toBeCloseTo(1,6)
    expect(clipSlope(5,.5,true)).toBeCloseTo(.7102,3)
    expect(clipSlope(3,.5,false)).toBeCloseTo(.5,6)
  })
  it('uses the first unbounded forward WAV sample loop with an inclusive last frame',()=>{
    const bytes=new Uint8Array(12+24+8+256+68)
    const d=new DataView(bytes.buffer)
    const label=(at:number,x:string)=>bytes.set(new TextEncoder().encode(x),at)
    label(0,'RIFF');d.setUint32(4,bytes.length-8,true);label(8,'WAVEfmt ')
    d.setUint32(16,16,true);d.setUint16(20,1,true);d.setUint16(22,1,true)
    d.setUint32(24,8000,true);d.setUint16(32,2,true);d.setUint16(34,16,true)
    label(36,'data');d.setUint32(40,256,true);label(300,'smpl');d.setUint32(304,60,true)
    d.setUint32(336,1,true);d.setUint32(352,24,true);d.setUint32(356,79,true)
    expect(waveLoop(bytes)).toEqual({start:.003,end:.01})
    d.setUint32(356,128,true)
    expect(waveLoop(bytes)).toBeUndefined()
    expect(waveLoop(bytes.subarray(0,-1))).toBeUndefined()
  })
  it('does not reprocess identical sources, and refuses excessive allocations before touching PCM',async()=>{
    const cache=new SampleProcessingCache(ctx)
    const c=makeChannel('sample','Tone',1),x=ctx.createBuffer(1,512,44100)
    c.sampler={preBoost:16}
    x.getChannelData(0)[0]=.25
    expect(await cache.prepare(c,x)).toBe(true)
    expect(await cache.prepare(c,x)).toBe(false)
    expect(cache.get(c.id)?.getChannelData(0)[0]).toBe(.5)
    expect(x.getChannelData(0)[0]).toBe(.25)
    await expect(cache.prepare(c,{length:1e9,numberOfChannels:1,sampleRate:44100} as AudioBuffer)).rejects.toThrow(/128 MiB/)
    cache.prune(new Set())
    expect(cache.bytes()).toBe(0)
  })
})
