// @vitest-environment node
import {describe,expect,it} from 'vitest'
import {encodePcm,renderBits,renderDefaults,wrapTail,renderLength, type Encoding} from './bounce'
import {CaptureBuffer} from './capture'
import {demoProject} from './project'
import {renderMix} from './audio'

const audio=(...values:number[])=>Float32Array.of(...values)
const read24=(v:DataView,i:number)=>(v.getUint16(i,true)|v.getInt8(i+2)<<16)

describe('PCM writer',()=>{
  it('records exact signed 24-bit fields and pads the last RIFF byte',()=>{
    const mono=audio(-1.2,-.5,0,.5,1.4)
    const data=encodePcm(mono,mono,{...renderDefaults,channels:1})
    const v=new DataView(data)
    expect(v.byteLength).toBe(60)
    expect(v.getUint32(4,true)).toBe(52)
    expect(v.getUint16(22,true)).toBe(1)
    expect(v.getUint32(28,true)).toBe(44100*3)
    expect(v.getUint32(40,true)).toBe(15)
    expect([44,47,50,53,56].map(i=>read24(v,i))).toEqual([-8388608,-4194304,0,4194304,8388607])
    expect(v.getUint8(59)).toBe(0)
  })
  it('interleaves stereo, keeps float headroom, removes nonfinite values, and normalizes jointly',()=>{
    const l=audio(2,NaN),r=audio(-Infinity,.25)
    const options={...renderDefaults,bits:32 as const,rate:96000}
    const v=new DataView(encodePcm(l,r,options))
    expect(v.getUint16(20,true)).toBe(3)
    expect(v.getUint32(24,true)).toBe(96000)
    expect([44,48,52,56].map(i=>v.getFloat32(i,true))).toEqual([2,0,0,.25])
    const n=new DataView(encodePcm(l,r,{...options,normalize:true}))
    expect(n.getFloat32(44,true)).toBeCloseTo(10**(-1/20),6)
    expect(n.getFloat32(56,true)).toBeCloseTo(10**(-1/20)/8,6)
  })
  it('uses reproducible triangular dither, one LSB around digital silence',()=>{
    const z=new Float32Array(10000)
    const settings={...renderDefaults,channels:1 as const,bits:16 as const,dither:true}
    const a=encodePcm(z,z,settings)
    const b=encodePcm(z,z,settings)
    expect(new Uint8Array(a).every((v,i)=>v===new Uint8Array(b)[i])).toBe(true)
    const pcm=new Int16Array(a,44)
    const power=pcm.reduce((n,x)=>n+x*x,0)/pcm.length
    expect(Math.min(...pcm)).toBe(-1)
    expect(Math.max(...pcm)).toBe(1)
    expect(power).toBeGreaterThan(.2)
    expect(power).toBeLessThan(.3)
  })
  it.each<Encoding>(['flac','mp3','ogg','opus','aac'])('matches the native %s protocol',format=>{
    const s={...renderDefaults,bits:32 as const,format,rate:48000,bitrate:192}
    const v=new DataView(encodePcm(audio(.5),audio(1),s))
    expect(v.getUint8(0)).toBe(['wav','flac','mp3','ogg','opus','aac'].indexOf(format))
    expect(v.getUint8(1)).toBe(format==='flac'?24:32)
    expect(v.getUint8(2)).toBe(2)
    expect(v.getUint16(4,true)).toBe(192)
    expect(v.getUint32(6,true)).toBe(48000)
    expect(v.byteLength).toBe(10+renderBits(s)/4)
  })
  it('sums multiple tail laps and rejects malformed inputs',()=>{
    expect([...wrapTail(audio(1,.25,.5,.25,.5),2)]).toEqual([2,.5])
    expect(()=>wrapTail(audio(1),0)).toThrow()
    expect(()=>encodePcm(audio(0),audio(1,0),renderDefaults)).toThrow()
    expect(()=>encodePcm(audio(),audio(),renderDefaults)).toThrow()
  })
  it('uses selected time and refuses cancelled or unsupported renders before allocating audio',async()=>{
    const p=demoProject(),id=p.patterns[0]!.id
    expect(renderLength(p,'song',id)).toBeCloseTo(256*15/118)
    expect(renderLength(p,'pattern',id,{start:1.25,end:2.25})).toBeCloseTo(15/118)
    await expect(renderMix(p,'song',id,false,undefined,123)).rejects.toThrow(/rate/)
    await expect(renderMix(p,'song',id,false,undefined,44100,AbortSignal.abort())).rejects.toThrow()
  })
})

describe('uncompressed input',()=>{
  it('appends channels, measures peak and removes count-in frames',async()=>{
    const input=new CaptureBuffer(48000,2,24)
    input.append(audio(0,.5),audio(.25,1))
    input.mark(1)
    input.append(audio(-.25,0),audio(.25,.5))
    const m=input.poll()
    expect(m.peak).toBe(65535)
    expect(m.frames).toBe(4)
    expect(input.poll().peak).toBe(0)
    const v=new DataView(await input.wave().arrayBuffer())
    expect(v.getUint32(24,true)).toBe(48000)
    expect(v.getUint32(40,true)).toBe(18)
    expect([44,47,50,53,56,59].map(i=>read24(v,i))).toEqual([4194304,8388607,-2097152,2097152,0,4194304])
  })
  it('prepends silence for late sources and rejects zero-length takes',async()=>{
    const input=new CaptureBuffer(44100,1,16)
    expect(()=>input.wave()).toThrow(/No audio/)
    input.append(audio(-1,1,NaN))
    input.mark(-2)
    expect([...new Int16Array(await input.wave().arrayBuffer(),44)]).toEqual([0,0,-32768,32767,0])
    input.mark(4)
    expect(()=>input.wave()).toThrow()
  })
})
