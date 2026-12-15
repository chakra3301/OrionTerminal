import { describe, expect, it } from 'vitest'
import { capturePlan, capturePresets, captureUnit, sustainLoop, type CaptureConfig } from './unitCapture'
import { validateFont } from './font'
import { unitRate } from './unit'

const base=capturePresets['Keys']!
const config:CaptureConfig={
  unit:{id:'61756d75646c73206170706c',name:'Piano',kind:'instrument',version:'1',gm:true,v3:false},
  patch:{params:[],program:40},name:'Strings',bpm:120,settings:{...base,low:60,high:60,hold:.5,loop:true},
}
const sine=(v:number)=>Float32Array.from({length:unitRate},(_,i)=>Math.sin(Math.PI*2*i*440/unitRate)*v)

describe('Audio Unit multisampling',()=>{
  it('covers each requested note and dynamic once, even for a partial last interval',()=>{
    for(const s of [...Object.values(capturePresets),{...base,interval:7,layers:3}]){
      const {keys,encoded}=capturePlan(s)
      expect(keys[0]!.pitch).toBe(s.low)
      expect(keys.at(-1)!.pitch).toBe(s.high)
      const counts=new Uint8Array(128*128)
      for(const key of keys){
        for(let pitch=key.low;pitch<=key.high;pitch++)
          for(let v=key.velMin;v<=key.velMax;v++)counts[pitch*128+v]!++
      }
      expect(counts.every((n,i)=>{
        const pitch=Math.floor(i/128)
        return n===Number(i%128>0&&(s.extend||pitch>=s.low&&pitch<=s.high))
      })).toBe(true)
      expect(encoded).toBeLessThan(96*1048576)
    }
  })

  it('bounds CPU, memory, key ranges and velocity layers before any plugin is launched',()=>{
    for(const patch of [{low:60,high:20},{interval:0},{layers:5},{layers:2.5},{hold:Infinity},
      {release:-1},{low:0,high:127,interval:1},{hold:8,layers:4}]){
      expect(()=>capturePlan({...base,...patch})).toThrow()
    }
  })

  it('matches both channel phases and avoids looping a decayed tail',()=>{
    const l=sine(.8),r=sine(-.44)
    const {loopStart,loopEnd}=sustainLoop(l,r,.8)!
    const start=Math.round(loopStart*unitRate),end=Math.round(loopEnd*unitRate)
    expect(end-start).toBeGreaterThan(unitRate*.3)
    for(const side of [l,r]){
      expect(side[end-1]).toBe(side[start-1])
      expect(Math.abs(side[end-1]!-side[start]!)).toBeLessThan(.06)
    }
    l.fill(0,unitRate/2);r.fill(0,unitRate/2)
    expect(sustainLoop(l,r,.8)).toBeUndefined()
  })

  it('preserves velocity response, root notes, preset metadata and valid stereo WAV loops',async()=>{
    const {font:patch,waveforms}=await captureUnit(config,new AbortController().signal,()=>{},async(_p,_u,_b,_n,v,_g,frames)=>
      Int16Array.from({length:frames*2},(_,i)=>Math.round(v*100*Math.sin(Math.PI*2*Math.floor(i/2)*440/unitRate))))
    expect(validateFont(patch)).toBeGreaterThan(1000)
    expect(patch).toMatchObject({preset:'Strings',program:40})
    expect(patch.samples).toHaveLength(2)
    expect(waveforms).toHaveLength(2)
    expect(Math.max(...waveforms[0]!)).toBeCloseTo(.9)
    expect(patch.samples[0]!.root).toBe(60)
    expect(patch.samples[0]!.loopStart).toBeGreaterThan(0)
    expect(patch.zones.map(z=>[z.velMin,z.velMax])).toEqual([[1,64],[65,127]])
    const peaks=patch.samples.map(s=>{
      const bytes=Uint8Array.from(atob(s.sample.split(',')[1]!),x=>x.charCodeAt(0))
      expect(String.fromCharCode(...bytes.slice(0,4))).toBe('RIFF')
      return new Int16Array(bytes.buffer,44).reduce((a,b)=>Math.max(a,Math.abs(b)),0)
    })
    expect(Math.abs(peaks[0]!-peaks[1]!)).toBeLessThan(5)
  })

  it('cancels between roots and refuses partial, silent or non-instrument captures',async()=>{
    const job=new AbortController()
    let count=0
    await expect(captureUnit(config,job.signal,()=>{},async()=>{
      ++count;job.abort();return new Int16Array(0)
    })).rejects.toMatchObject({name:'AbortError'})
    expect(count).toBe(1)
    const signal=new AbortController().signal
    await expect(captureUnit(config,signal,()=>{},async()=>new Int16Array(0))).rejects.toThrow(/Incomplete/)
    await expect(captureUnit(config,signal,()=>{},async()=>new Int16Array(unitRate))).rejects.toThrow(/silent/)
    await expect(captureUnit({...config,unit:{...config.unit,kind:'effect'}},signal,()=>{})).rejects.toThrow(/instrument/)
  })
})
