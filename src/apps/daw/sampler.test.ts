// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { stretchFrames, StretchCache } from './audioStretch'
import { constrainVoices, type PlayingVoice } from './audioVoices'
import { makeChannel, emptyProject } from './model'
import { cloneSampler, envelope, heldSampleStep, sampleTrigger, isSamplerSettings, lfoHz, sampleRates, type SamplerSettings } from './samplerSettings'
import { exportFst, importSequence } from './formats'

describe('sampler settings',()=>{
  it('keeps triggers, envelope gates and looped notes separate through a Sampler preset',()=>{
    const p=emptyProject(),c=makeChannel('sample','Snare',1)
    c.source='snare.wav'
    p.channels.push(c)
    expect(sampleTrigger(c,false)).toBe(false)
    expect(sampleTrigger(c,true)).toBe(true)
    expect(isSamplerSettings({oneShot:'true'})).toBe(false)
    const round=()=>importSequence(exportFst(p,c.id),'snare.fst').project.channels[0]!
    c.sampler={oneShot:true}
    const shot=round()
    expect(sampleTrigger(shot,false)).toBe(true)
    expect(sampleTrigger(shot,true,true)).toBe(false)
    expect(sampleTrigger({...shot,loopSample:true},true)).toBe(false)
    expect(sampleTrigger({...shot,audioClip:true},false)).toBe(false)
    c.sampler.oneShot=false
    const held=round()
    expect(sampleTrigger(held,true)).toBe(false)
    expect(heldSampleStep({...held,sample:'audio'})).toBe(true)
    expect(heldSampleStep({...held,sample:'audio',loopSample:true})).toBe(false)
  })
  it('cuts same-channel steps and sampler tails but leaves held piano notes alone',()=>{
    const c=makeChannel('sample','Snare',1)
    c.sampler={cut:7,cutBy:7}
    const hit=(step:boolean,oneShot:boolean):PlayingVoice=>({
      channel:c.id,step,oneShot,start:0,end:1,cutBy:7,release(time){this.end=time},
    })
    const keys=[hit(false,false),hit(false,true),hit(true,false)]
    constrainVoices(keys,c,.5)
    expect(keys.map(v=>v.end)).toEqual([1,.5,.5])
  })
  it('keeps old samples neutral and decouples time and tuning at the root in stretch mode',()=>{
    const c=makeChannel('sample','Loop',2)
    expect(sampleRates(c,60,120)).toEqual({stretch:1,rate:1})
    c.tune=12
    c.sampler={mode:'stretch',sourceBpm:120,root:62}
    expect(sampleRates(c,62,120)).toEqual({stretch:2,rate:2})
    expect(sampleRates(c,62,60)).toEqual({stretch:4,rate:2})
    expect(sampleRates(c,74,60)).toEqual({stretch:4,rate:4})
    c.sampler.mode='resample'
    expect(sampleRates(c,62,60)).toEqual({stretch:1,rate:1})
  })
  it('guards settings and clones state independently',()=>{
    expect(isSamplerSettings({})).toBe(true)
    const s:SamplerSettings={mode:'stretch',sourceBpm:105,time:.75,cut:2,lfoSync:true,lfoWave:'square',lfoVolume:.5}
    expect(isSamplerSettings(s)).toBe(true)
    const copy=cloneSampler(s)!
    copy.cut=10
    expect(s.cut).toBe(2)
    for(const bad of [null,[],{time:0},{root:7.2},{mode:'slow'},{declick:1},{lfoSync:'x'},
      {sourceBpm:NaN},{lfoWave:'noise'},{cutBy:100},{polyphony:-1},{other:12}]){
      expect(isSamplerSettings(bad)).toBe(false)
    }
  })
  it('follows hold, decay and sustain when seeking into the volume envelope',()=>{
    const c=makeChannel('sample','Loop',1)
    c.attack=.1
    c.sampler={hold:.25,decay:.5,sustain:.4}
    const {level}=envelope(c)
    expect(level(.05)).toBeCloseTo(.5)
    expect(level(.3)).toBe(1)
    expect(level(.6)).toBeCloseTo(.7)
    expect(level(.9)).toBe(.4)
    expect(lfoHz({lfoRate:.5,lfoSync:true},120)).toBe(1)
    expect(lfoHz({lfoRate:5},150)).toBe(5)
  })
  it('cuts matching groups, steals oldest voices and leaves future voices untouched',()=>{
    const c=makeChannel('sample','Closed hat',1)
    c.sampler={cut:12,polyphony:2}
    const v=(start:number,channel:string,cutBy?:number):PlayingVoice=>({
      start,end:10,channel,cutBy,release(t){this.end=t},
    })
    const old=v(0,c.id),newer=v(2,c.id),open=v(1,'open',12),other=v(2,'other',2),future=v(5,c.id,12)
    constrainVoices([newer,old,open,other,future],c,3)
    expect([old,newer,open,other,future].map(v=>v.end)).toEqual([3,10,3,10,10])
  })
})

describe('waveform-similarity time stretching',()=>{
  const rate=44100
  const source=Float32Array.from({length:rate},(_,i)=>Math.sin(2*Math.PI*440*i/rate))
  const render=(input:Float32Array[],size:number)=>{
    const output=input.map(()=>new Float32Array(size))
    for(const _ of stretchFrames(input,output,rate)){/* consume all windows */}
    return output
  }
  it('retains tone pitch at several durations and keeps stereo channels phase locked',()=>{
    for(const ratio of [.5,.84,1,1.25,1.85,2.5]) {
      const out=render([source,source.map(v=>-v)],Math.round(rate*ratio))
      const left=out[0]!,right=out[1]!
      let crossings=0
      for(let i=1;i<left.length;i++)if(left[i-1]!<0&&left[i]!>=0)crossings++
      expect(Math.abs(crossings/ratio-440)).toBeLessThanOrEqual(3)
      expect(left.every((v,i)=>Number.isFinite(v)&&v===-right[i]!)).toBe(true)
      expect(Math.abs(left.at(-1)!)+Math.abs(left.at(-2)!)).toBeGreaterThan(.001)
      if(ratio===1)expect(left.every((v,i)=>v===source[i])).toBe(true)
    }
  })
  it('handles silence and short regions without reading beyond either edge',()=>{
    for(const size of [1,5,8,64,127,500]) {
      const out=render([new Float32Array(size).fill(.5)],size*4)
      expect(out[0]!.every(v=>v===.5)).toBe(true)
    }
    expect(render([new Float32Array(600)],1500)[0]!.every(v=>v===0)).toBe(true)
  })
  it('aligns unequal stereo pitches, silence and opposite polarity without changing mono splices',()=>{
    const tone=(hz:number,a:number)=>Float32Array.from({length:rate/2},(_,n)=>a*Math.sin(2*Math.PI*hz*n/rate))
    const pair=[tone(420,.25),tone(920,.2)]
    for(const ratio of [1.1,1.5,2,3,4]){
      const out=render(pair,Math.round(rate*.5*ratio))
      out.forEach((plane,i)=>{
        let n=0
        for(let k=1;k<plane.length;k++)if(plane[k-1]!<0&&plane[k]!>=0)n++
        expect(Math.abs(n*rate/plane.length-(i?920:420))).toBeLessThanOrEqual(2)
      })
    }
    const mono=render([source],rate*2)[0]!
    const [quiet,loud]=render([new Float32Array(rate),source],rate*2)
    expect(quiet!.every(x=>x===0)).toBe(true)
    expect(loud!.every((x,i)=>x===mono[i])).toBe(true)
    const [a,b]=render([source,source.map(x=>-x)],rate*2)
    expect(a!.every((x,i)=>x===mono[i]&&x===-b![i]!)).toBe(true)
  })
  it('refuses excessive PCM allocation before creating any buffers',async()=>{
    const cache=new StretchCache({} as BaseAudioContext)
    const buffer={numberOfChannels:2} as AudioBuffer
    await expect(cache.prepare('c',buffer,0,rate*600,4)).rejects.toThrow(/256 MiB/)
  })
})
