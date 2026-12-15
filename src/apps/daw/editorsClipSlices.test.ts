// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { emptyProject } from './model'
import { placeAudio } from './media'
import { change, startHistory } from './project'
import { audioPlan, timedPeaks } from './editorsAudio'
import { overlapAudition, songAudition, sourceAudition } from './editorsClipAudition'
import { clipCuts, projectCuts, sliceChange, slicedClips, sourceWave } from './editorsClipSlices'
import { tempoMap } from './tempo'

function fixture() {
  const p=emptyProject()
  p.bpm=120
  const c=placeAudio(p,{duration:1,sample:'data:audio/wav;base64,AAA=',filename:'Click.wav',peaks:[1,1,1,1]},{track:2,step:8})
  const a=p.patterns.at(-1)!,clip=p.clips[0]!
  const plan=()=>({...audioPlan(p,a,c,clip),clip})
  const samples=new Float32Array(8000)
  for(const pos of [0,2000,4000,6000])samples.fill(.8,pos,pos+100)
  return {p,c,a,clip,plan,raw:{left:samples,right:samples,rate:8000}}
}

describe('Linked Playlist slicing',()=>{
  it('maps extracted hits over a trimmed repeating clip with sample-accurate offsets',()=>{
    const {p,clip,plan,raw}=fixture()
    Object.assign(clip,{offset:1,length:14,fadeIn:.3,fadeOut:.4,gain:1.4,group:'paired'})
    const start=plan()
    const cuts=projectCuts(start,p.bpm,tempoMap(p),sourceWave(start,raw))
    const steps=cuts.attacks(.5)
    expect(steps).toEqual([9,11,13,15,17,19,21])
    const slices=slicedClips(start,steps)
    expect(slices.map(c=>c.offset)).toEqual([1,2,4,6,0,2,4,6])
    expect(slices.every(c=>c.gain===1.4&&c.group==='paired'&&c.pattern===clip.pattern)).toBe(true)
    expect(slices.filter(c=>c.fadeIn)).toEqual([slices[0]])
    expect(slices.filter(c=>c.fadeOut)).toEqual([slices.at(-1)])
    const operation=sliceChange(p,start,slices)
    if(typeof operation==='string')throw new Error(operation)
    const h=change(startHistory(p),operation)
    expect(h.error).toBeFalsy()
    expect(h.current.clips).toHaveLength(8)
    expect(h.current.channels).toHaveLength(1)
    expect(p.clips).toHaveLength(1)
  })
  it('projects attack frames through tempo automation and source trims',()=>{
    const {p,c,raw,plan}=fixture()
    c.sampleStart=.125
    c.sampleEnd=.875
    p.automation=[{id:'tempo',insert:0,target:'tempo',points:[{step:0,value:110/512},{step:16,value:50/512}]}]
    const clock=tempoMap(p)
    const projected=projectCuts(plan(),p.bpm,clock,sourceWave(plan(),raw))
    const steps=projected.attacks(.7)
    expect(steps).toHaveLength(3)
    steps.forEach((t,i)=>expect(clock.time(t)-clock.time(8)).toBeCloseTo(.125+i*.25,5))
    c.reverse=true
    const backwards=sourceWave(plan(),raw)
    expect(backwards.left[900]).toBeCloseTo(.8)
    expect(raw.left[900]).toBe(0)
    expect(backwards.left).toBe(backwards.right)
  })
  it('keeps fade envelopes intact and refuses undersized pieces or take lanes',()=>{
    const {p,clip,plan}=fixture()
    Object.assign(clip,{fadeIn:2,fadeOut:1})
    expect(clipCuts(clip,[8,9,10,11,11,11.00000001,15,16])).toEqual([11])
    const cuts=slicedClips(plan(),[11])
    clip.take='group'
    clip.takeLane=1
    expect(sliceChange(p,plan(),cuts)).toMatch(/take/)
  })
  it('snaps to a nearby stereo crossing without moving a cut already at zero',()=>{
    const {p,raw,plan}=fixture()
    raw.left.fill(-.1,0,4000)
    raw.left.fill(.1,4000)
    const {zero}=projectCuts(plan(),p.bpm,tempoMap(p),raw)
    expect(zero(12.01)).toBeCloseTo(12)
    expect(zero(12)).toBe(12)
    expect(zero(13)).toBe(13)
  })
})

describe('Clip preview',()=>{
  it('renders independent gain and raised cosine fades into the projected waveform',()=>{
    const {a,c,p,clip}=fixture()
    Object.assign(clip,{fadeIn:2,fadeOut:1,gain:.5})
    const path=(gain:boolean,fade:boolean)=>timedPeaks(a,c,clip,p.bpm,tempoMap(p),16,gain,fade)
    expect(path(false,false)).toMatch(/^M0,1L0.5,1/)
    expect(path(false,true)).toMatch(/^M0,50L0.5,43L1,26/)
    expect(path(true,false)).toMatch(/^M0,25L0.5,25/)
    expect(path(true,true)).toMatch(/^M0,50L0.5,46L1,38/)
  })
  it('previews a muted take and its source independently, preserving the arrangement',()=>{
    const {clip,a,p}=fixture()
    Object.assign(clip,{muted:true,gain:.4,offset:2})
    p.mutedTracks=[1,2]
    const job=songAudition(p,clip,[clip],{start:10,end:18})!
    expect(job.area).toEqual({start:10,end:16})
    expect(songAudition(p,clip,[clip],{start:10,end:13},14.5)?.area).toEqual({start:14.5,end:16})
    expect(job.project.clips[0]).toMatchObject({muted:false,gain:.4,offset:2})
    expect(job.project.mutedTracks).toEqual([1])
    expect(p.clips[0]!.muted).toBe(true)
    expect(sourceAudition(p,a)).toMatchObject({mode:'pattern',area:{start:0,end:a.length}})
  })
  it('isolates a same-track overlap with a beat of context',()=>{
    const {p,a,clip}=fixture()
    p.clips.push({...clip,id:'right',start:15},{...clip,id:'other',track:1},{...clip,id:'muted',muted:true})
    const job=overlapAudition(p,clip,new Map([[a.id,true]]),4)!
    expect(job.area).toEqual({start:11,end:20})
    expect(job.project.clips.map(c=>c.id)).toEqual([clip.id,'right'])
  })
})
