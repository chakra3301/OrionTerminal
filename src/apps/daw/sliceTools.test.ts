// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { emptyProject, makeChannel } from './model'
import { parseProject } from './persistence'
import { cloneSlices, isSlicePatch, readSlices, sliceCues, sliceVoice, writeSlices } from './formatsSlices'
import { representsAudio } from './editorsSources'
import { cueWave, extractRegion } from './sliceAudio'
import {
  addMarker, assignKeys, cueEnd, decodedRange, detectSlices, dropMarker, dumpSlices, findSlice, framesIn, grooves,
  loopBeats, moveMarker, openSlices, remapKey, sampleInfo, sliceByGrid, sliceScore, updateSlices,
} from './sliceTools'

async function source() {
  const project=emptyProject()
  const c=makeChannel('sample','Orange',1)
  const seconds=2
  c.duration=seconds
  project.bpm=120
  project.channels.push(c)
  openSlices(c,120)
  const p=c.slices!
  p.rate=48000
  const total=framesIn(seconds,p)
  sliceByGrid(p,total,8)
  const left=Float32Array.from({length:88200},(_,i)=>i%11025<400?.6*Math.exp(-(i%11025)/160):0)
  const wave={left,right:left.map(v=>-v),rate:44100}
  const initial=await cueWave(wave,p,total)
  c.sample=await base64(initial)
  return {p,total,wave,c,project}
}
const base64=async(blob:Blob)=>'data:audio/wav;base64,'+Buffer.from(await blob.arrayBuffer()).toString('base64')

describe('Sampler loop editor',()=>{
  it('keeps phase and trigger metadata consistent from 48 kHz markers through 44.1 kHz editing',async()=>{
    const {p,total,wave,c}=await source()
    p.regions[1]!.name='Cläp'
    p.regions[1]!.reverse=true
    p.regions[1]!.key=100
    expect(sampleInfo(c)?.rate).toBe(44100)
    expect(decodedRange(p,1,total,wave)).toEqual([11025,22050])
    const pcm=extractRegion(wave,p,1,total,true)
    expect(pcm.left).toHaveLength(11025)
    expect(pcm.right.at(-1)).toBeCloseTo(-.6)
    const blob=await cueWave(wave,p,total)
    const cues=sliceCues(new Uint8Array(await blob.arrayBuffer()))
    expect(cues?.regions[1]).toMatchObject({name:'Cläp',start:11025})
    expect(cues).toMatchObject({beats:4,bpm:120,rate:44100})
    const next={...c,slices:undefined,sample:await base64(blob)}
    updateSlices(c,next,true)
    expect(next.slices).toMatchObject({rate:44100})
    const imported=sampleInfo(next)?.cues!
    expect(imported.regions[1]?.name).toBe('Cläp')
    expect(sliceVoice(next,100,2)).toMatchObject({sampleStart:.125,sampleEnd:.25,reverse:true})
    const roundtrip=readSlices('Fruity Slicer',writeSlices(p,'Orange.wav',2))
    expect(roundtrip?.patch.regions[1]).toEqual(p.regions[1])
  })
  it('detects stereo transients and keeps the native marker rate when editing across sample rates',async()=>{
    const {p,total,wave}=await source()
    detectSlices(p,total,wave,.5)
    expect(p.regions.map(r=>r.start)).toEqual([0,12000,24000,36000,48000,60000,72000,84000])
    expect(loopBeats(2,118)).toBe(4)
    expect(loopBeats(3.5,120)).toBe(7)
    expect(loopBeats(4.8,100)).toBe(8)
  })
  it('orders, bounds and remaps markers while retaining custom key assignments',async()=>{
    const {p,total}=await source()
    expect(addMarker(p,19000,total)).toBe(2)
    expect(addMarker(p,19000,total)).toBe(2)
    expect(p.regions[3]!.key).toBe(63)
    moveMarker(p,2,90000,total)
    expect(p.regions[2]!.start).toBe(23999)
    expect(findSlice(p,23999)).toBe(2)
    expect(cueEnd(p,2,total)).toBe(24000)
    dropMarker(p,2)
    expect(p.regions[2]).toMatchObject({key:62,start:24000})
    remapKey(p,2,60)
    expect(p.regions[2]!.key).toBe(60)
    expect(p.regions[0]!.key).toBe(62)
    addMarker(p,8000,total)
    expect(new Set(p.regions.map(r=>r.key)).size).toBe(9)
    assignKeys(p,0)
    dropMarker(p,0)
    expect(p.regions[0]).toMatchObject({key:0,start:0})
    sliceByGrid(p,total,128)
    expect(addMarker(p,18,total)).toBe(-1)
    expect(()=>sliceByGrid(p,total,129)).toThrow()
    expect(isSlicePatch(p)).toBe(true)
  })
  it('dumps all grooves into valid patterns, aligns full clips and preserves unrelated notes',async()=>{
    const {c,project}=await source()
    const a=project.patterns[0]!
    const original=project.channels[1]=makeChannel('kick','Kick',2)
    const note={id:'keep',channel:original.id,start:17,pitch:60,velocity:1,length:1}
    a.length=32
    a.notes.push(note)
    project.clips.push({id:'clip',pattern:a.id,length:a.length,start:0,track:0})
    for(const mode of grooves) {
      dumpSlices(project,a.id,c,mode)
      expect(a.notes).toContain(note)
      expect(a.notes).toHaveLength((mode==='Stutter quarter'?32:mode==='Stutter half'?16:8)+1)
      expect(a.length).toBe(32)
      parseProject(project)
    }
    a.notes=[]
    dumpSlices(project,a.id,c,'Reverse',[3,5])
    expect(a.notes.map(n=>n.pitch)).toEqual([65,64,63])
    expect(a.notes.map(n=>n.start)).toEqual([0,2,4])
    expect(a.length).toBe(6)
    expect(project.clips[0]!.length).toBe(6)
    expect(sliceScore(c,180,'Original length')!.steps).toBe(24)
    expect(sliceScore(c,180,'Random',undefined,()=>.2)!.notes.map(n=>n.pitch).sort()).toEqual([60,61,62,63,64,65,66,67])
  })
  it('loads embedded markers, permits individual inversions and never mistakes a key trigger for a full audio clip',async()=>{
    const {c,p,project}=await source()
    const original=cloneSlices(p)
    delete c.slices
    openSlices(c,120)
    expect(c.slices).toMatchObject({rate:44100})
    expect(isSlicePatch(c.slices)).toBe(true)
    const a=project.patterns[0]!
    a.notes.push({id:'hit',channel:c.id,pitch:60,start:0,length:a.length,velocity:1})
    expect(representsAudio(a,c)).toBe(false)
    c.slices=original
    original.regions[2]!.reverse=true
    original.toEnd=true
    expect(sliceVoice(c,62,2)).toMatchObject({sampleStart:.25,sampleEnd:1,reverse:true})
    c.reverse=true
    expect(sliceVoice(c,62,2)?.reverse).toBe(false)
    expect(sliceVoice(c,90,2)).toBeUndefined()
    parseProject(project)
  })
})
