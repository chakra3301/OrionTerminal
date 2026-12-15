// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { dbGain, gainDb, maxClipGain } from './clipGain'
import { clipGainAt, pcm16 } from './audioPlan'
import { emptyProject, type Clip } from './model'
import { change, startHistory, travel } from './project'
import { placeAudio } from './media'
import { parseProject } from './persistence'
import { tempoMap } from './tempo'
import { clipTargets, dragLevels, fadeMs, fadeSteps, normalizeClips, normalizedLevels, placementPeak, sourcePeaks } from './editorsClipLevels'

function fixture(){
  const p=emptyProject()
  p.bpm=120
  const c=placeAudio(p,{duration:1,sample:'data:audio/wav;base64,'+btoa('RIFF'+'word'.repeat(50)),
    filename:'Peaks.wav',peaks:[.25,.5,.75,1]},{track:1,step:8})
  const first=p.clips[0]!,a=p.patterns.at(-1)!
  const next:Clip={...first,id:'next',start:16}
  p.clips.push(next)
  const audio=new Map([[a.id,c]])
  const selected=new Set(p.clips.map(x=>x.id))
  const rows=clipTargets(p,selected,audio,first)
  const wave={left:new Float32Array(8000),right:new Float32Array(8000),rate:8000}
  wave.left[201]=.25
  wave.right[2911]=-.5
  wave.left[4678]=.75
  wave.right[7892]=1
  return {p,c,a,first,next,wave,rows,audio}
}

describe('Playlist envelope handles',()=>{
  it('edits only the selected clip family and recovers relative gains after a drag past the ceiling',()=>{
    const {p,first,next,rows,audio}=fixture()
    first.gain=.5
    next.gain=2
    const pattern={...next,id:'beat',pattern:'kick'}
    p.clips.push(pattern)
    expect(clipTargets(p,new Set([next.id]),audio,first).size).toBe(1)
    expect(clipTargets(p,new Set(p.clips.map(c=>c.id)),audio,next).size).toBe(2)
    const clock=tempoMap(p)
    const top=change(startHistory(p),dragLevels(rows,first,'gain',32,clock),'drag')
    expect(top.current.clips.map(c=>c.gain)).toEqual([32,maxClipGain,2])
    const back=change(top,dragLevels(rows,first,'gain',1,clock),'drag')
    expect(back.current.clips[1]!.gain).toBeCloseTo(4)
    expect(travel(back,false).current).toBe(p)
    expect(change(back,dragLevels(rows,first,'gain',0,clock)).current.clips.map(c=>c.gain)).toEqual([0,0,2])
  })
  it('round trips both fade handles in milliseconds through a tempo ramp and respects the opposite fade',()=>{
    const {p,first,next,rows}=fixture()
    p.automation=[{id:'tempo',insert:0,target:'tempo',points:[{step:0,value:110/512},{step:28,value:50/512}]}]
    const clock=tempoMap(p)
    for(const c of [first,next])for(const key of ['fadeIn','fadeOut'] as const){
      expect(fadeMs(c,key,clock,fadeSteps(c,key,clock,350))).toBeCloseTo(350,7)
    }
    first.autoOut=true
    next.fadeOut=1
    const changed=change(startHistory(p),dragLevels(rows,first,'fadeOut',1,clock)).current
    expect(changed.clips[0]!.autoOut).toBeUndefined()
    expect(fadeMs(changed.clips[1]!,'fadeOut',clock)-fadeMs(next,'fadeOut',clock))
      .toBeCloseTo(fadeMs(first,'fadeOut',clock,1),7)
    next.fadeIn=7.5
    expect(fadeSteps(next,'fadeOut',clock,1000)).toBeCloseTo(.5)
  })
  it('stores up to +36 dB in linear float and hard-limits PCM16 at both extremes',async()=>{
    const {p,first}=fixture()
    first.gain=dbGain(36)
    expect(gainDb(parseProject(p).clips[0]!.gain!)).toBeCloseTo(36,9)
    const level=clipGainAt(first,first.start)
    const out=new DataView(await pcm16(Float32Array.of(level),Float32Array.of(-level),44100).arrayBuffer())
    expect(out.getInt16(44,true)).toBe(32767)
    expect(out.getInt16(46,true)).toBe(-32768)
    first.gain=maxClipGain+.001
    expect(()=>parseProject(p)).toThrow()
    expect(dbGain(-96.1)).toBe(0)
    expect(dbGain(-96)).toBeGreaterThan(0)
  })
})

describe('Clip normalization',()=>{
  it('queries both channels in partially exposed sample ranges, including offset, trim and reverse',()=>{
    const {p,first,a,c,wave}=fixture(),clock=tempoMap(p)
    const read=()=>placementPeak(sourcePeaks(wave,c),a,c,first,p.bpm,clock)
    first.length=2
    first.gain=.1
    first.fadeIn=1.5
    expect(read()).toBe(.25)
    first.offset=2
    expect(read()).toBe(.5)
    first.offset=6
    first.length=3
    expect(read()).toBe(1)
    first.offset=0
    c.reverse=true
    expect(read()).toBe(1)
    c.sampleEnd=.75
    expect(read()).toBe(.75)
    c.reverse=false
    c.sampleStart=.25
    first.length=2
    c.normalize=true
    expect(read()).toBeCloseTo(.5/.75)
    if(c.sampler)c.sampler.preOffset=.5
    expect(read()).toBe(1)
  })
  it('processes each source once, replaces gains individually and preserves balances for groups',async()=>{
    const {p,first,next,wave,rows,audio}=fixture(),clock=tempoMap(p)
    first.length=2
    next.offset=2
    next.length=2
    first.gain=.5
    next.gain=1
    let count=0
    const run=(group:boolean)=>normalizeClips(p,rows,audio,clock,group,new AbortController().signal,()=>{},async()=>{
      count++
      return wave
    })
    const group=change(startHistory(p),await run(true))
    expect(group.current.clips.map(c=>c.gain)).toEqual([1,2])
    expect(change(group,await run(false)).current.clips.map(c=>c.gain)).toEqual([4,2])
    expect(count).toBe(2)
    expect(travel(group,false).current).toBe(p)
  })
  it('preserves silent clips, maintains group ratios at the gain ceiling, and cancels without partial edits',async()=>{
    const {p,first,next,wave,rows,audio}=fixture(),clock=tempoMap(p)
    first.gain=1
    next.gain=2
    const peaks=new Map([[first.id,.0001],[next.id,.0002]])
    expect([...normalizedLevels(rows,peaks,true).values()]).toEqual([maxClipGain/2,maxClipGain])
    peaks.set(first.id,0)
    expect(normalizedLevels(rows,peaks,true).has(first.id)).toBe(false)
    expect(normalizedLevels(rows,peaks,false).has(first.id)).toBe(false)
    wave.left.fill(0)
    wave.right.fill(0)
    const controller=new AbortController()
    const run=()=>normalizeClips(p,rows,audio,clock,true,controller.signal,()=>{},async()=>wave)
    await expect(run()).rejects.toThrow(/no peak/)
    controller.abort()
    await expect(run()).rejects.toThrow()
    expect(p.clips.map(c=>c.gain)).toEqual([1,2])
  })
  it('queries arbitrary sub-block boundaries correctly',()=>{
    const {wave,c}=fixture()
    for(let n=0;n<wave.left.length;n++)wave.left[n]=Math.sin(n/154.92)
    const peak=sourcePeaks(wave,c)
    for(let a=0;a<8000;a+=317)for(let b=a;b<=8000;b+=1097){
      let max=0
      for(let i=a;i<b;i++)max=Math.max(max,Math.abs(wave.left[i]!),Math.abs(wave.right[i]!))
      expect(peak(a/8000,b/8000)).toBe(max)
    }
  })
})
