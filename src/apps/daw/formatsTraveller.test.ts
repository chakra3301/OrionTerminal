import { describe, expect, it } from 'vitest'
import { exportFlp, exportFst, importSequence } from './formats'
import { readTraveller, writeTraveller } from './formatsTraveller'
import { emptyProject, makeChannel } from './model'
import { parseProject } from './persistence'
import { cloneTraveller, defaultTraveller, isTravellerPatch, scratchPoint, scratchPreset, scratchPresets, setScratchGate } from './traveller'
import { prepareTraveller, scratchCurve, scratchSeconds } from './travellerAudio'

describe('Wave Traveller',()=>{
  it('round trips regions and both splines, without persisting source directories',()=>{
    const p=emptyProject()
    const c=makeChannel('sample','Deck',1)
    c.source='Vocal.wav'
    const patch=c.traveller=defaultTraveller()
    p.channels.push(c)
    scratchPresets.forEach((_,i)=>patch.keys[60+i]=scratchPreset(i))
    const phrase=patch.keys[60]!
    Object.assign(phrase,{absolute:true,start:.25,end:.625,speed:1.5,attack:13,release:90})
    setScratchGate(phrase,.125,.25,false)
    setScratchGate(phrase,.5,.75,false)
    setScratchGate(phrase,.5625,.625,true)
    expect(phrase.gates.map(x=>x.on)).toEqual([true,false,true,false,true,false,true])
    const raw=writeTraveller(patch,'Packs/Loops/Vocal.wav')
    expect(readTraveller(raw)?.source).toBe('Vocal.wav')
    for(const [data,name] of [[exportFlp(p),'audio.flp'],[exportFst(p,c.id),'deck.fst']] as const){
      const channel=parseProject(importSequence(data,name).project).channels[0]!
      expect(channel.voice).toBe('sample')
      expect(channel.source).toBe('Vocal.wav')
      const result=channel.traveller!
      expect(isTravellerPatch(result)).toBe(true)
      expect(Buffer.from(writeTraveller(result,channel.source!)).equals(Buffer.from(raw))).toBe(true)
      const copy=cloneTraveller(result)
      copy.keys[60]!.level[0]!.y=.1
      expect(result.keys[60]!.level[0]!.y).toBe(1)
    }
  })
  it('accepts both legacy and short point counts, rejects invalid spans and counts',()=>{
    const raw=writeTraveller(defaultTraveller(),'')
    const v=new DataView(raw.buffer)
    expect(v.getUint32(24,true)).toBe(296)
    v.setUint32(24,88,true)
    expect(readTraveller(raw)).toBeDefined()
    v.setUint32(24,89,true)
    expect(readTraveller(raw)).toBeUndefined()
    v.setUint32(24,88,true)
    v.setUint32(28+48,0x7fffffff,true)
    expect(readTraveller(raw)).toBeUndefined()
    const p=defaultTraveller()
    p.keys[60]!.end=0
    expect(()=>writeTraveller(p,'')).toThrow()
    expect(readTraveller(raw.subarray(0,999))).toBeUndefined()
  })
  it('matches measured phase shapes, including the tension midpoint',()=>{
    const line=(shape:number,tension=.5)=>scratchCurve([{...scratchPoint(0,0,shape),tension},scratchPoint(1,1)])
    for(const [i,m] of [.1,.0245,.064,.1564,.0123,.1].entries())expect(line(i+1)(.1)).toBeCloseTo(m,2)
    for(const t of [.1,.25,.5,.75,.9])expect(line(6,t)(.5)).toBeCloseTo(t,5)
    expect(line(6,.75)(.4)).toBeCloseTo(.659,2)
  })
  it('uses beats or source speed, evaluates reverse paths and shares only an identical rendered phrase',()=>{
    const ch=makeChannel('sample','Scratch',1)
    const p=ch.traveller=defaultTraveller()
    const s=p.keys[60]=scratchPreset(1)
    s.start=.25;s.end=.75
    expect(scratchSeconds(s,1,120)).toBe(2)
    s.absolute=true
    s.speed=2
    s.attack=0
    expect(scratchSeconds(s,1,90)).toBe(.25)
    const buffer=(length:number)=>{
      const data=Float32Array.from({length},(_,i)=>i/(length-1))
      return {duration:length/8000,sampleRate:8000,length,numberOfChannels:1,getChannelData:()=>data} as unknown as AudioBuffer
    }
    const ctx={sampleRate:8000,createBuffer:(_channels:number,length:number)=>buffer(length)} as unknown as BaseAudioContext
    const src=buffer(8000)
    const result=prepareTraveller(ctx,src,ch,60,120)!
    expect(result.length).toBe(2000)
    expect(result.getChannelData(0)[0]).toBeCloseTo(.75)
    expect(result.getChannelData(0)[1000]).toBeCloseTo(.5)
    expect(prepareTraveller(ctx,src,ch,60,120)).toBe(result)
    s.speed=1
    expect(prepareTraveller(ctx,src,ch,60,120)?.length).toBe(4000)
    expect(prepareTraveller(ctx,src,ch,120,120)).toBeUndefined()
    s.absolute=false;s.steps=256
    expect(()=>prepareTraveller(ctx,src,ch,60,10)).toThrow()
  })
})
