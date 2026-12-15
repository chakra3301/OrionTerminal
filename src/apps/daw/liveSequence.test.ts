// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { visitWindow } from './audioPlan'
import { atTime, capturedClips, clipRef, fromPlaylist, lane, patternRef, readLayout, syncDuration, type Surface } from './liveGrid'
import { baseScore, LiveSequence, syncStep, windowScore } from './liveSequence'
import { demoProject, newProject, stepNote } from './project'
import { makePattern } from './model'

function fixture() {
  const p=newProject()
  p.patterns.push(makePattern(2,8))
  p.patterns[0]!.notes.push(stepNote(p.channels[0]!.id,0,61,6),stepNote(p.channels[0]!.id,4,64))
  p.patterns[1]!.notes.push(stepNote(p.channels[1]!.id,0,75))
  const [a,b]=p.patterns.map(a=>patternRef(a.id))
  const grid:Surface={sync:4,rows:[{...lane(0),cells:[a!,b!]},{...lane(1),cells:[b!]}],scenes:['Intro','Build']}
  return {p,grid,seq:new LiveSequence(p,grid)}
}

describe('Live layouts',()=>{
  it('makes banks from Playlist intersections and keeps different offsets and gains distinct',()=>{
    const p=demoProject()
    const layout=fromPlaylist(p)
    expect(layout.rows.length%8).toBe(0)
    expect(layout.scenes.length%8).toBe(0)
    expect(layout.rows[0]!.cells[0]).toBe(clipRef(p.clips[0]!.id))
    expect(layout.rows[0]!.cells.some(ref=>p.clips.some(c=>clipRef(c.id)===ref&&c.pattern===p.patterns.at(-1)!.id))).toBe(true)
    const a=p.clips[0]!
    p.clips=[a,{...a,id:'again',start:32},{...a,id:'trim',start:64,offset:1},{...a,id:'loud',start:96,gain:2}]
    expect(fromPlaylist(p).rows[0]!.cells.slice(0,3)).toEqual([clipRef(a.id),'c:trim','c:loud'])
  })
  it('persists sparse assignments and rejects malformed rows, duplicate tracks and unsupported timings',()=>{
    const {grid}=fixture()
    grid.rows[1]!.cells[7]='p:8'
    const unpack=(v:unknown)=>readLayout(JSON.stringify(v))
    expect(unpack(grid)?.rows[1]!.cells[5]).toBe('')
    expect(unpack({...grid,rows:[grid.rows[0],grid.rows[0]]})).toBeUndefined()
    expect(unpack({...grid,rows:[{...lane(2),sync:7}]})).toBeUndefined()
    expect(unpack({...grid,rows:[{...lane(500)}]})).toBeUndefined()
    expect(readLayout('}')).toBeUndefined()
  })
  it('assigns unused patterns even without any arrangement',()=>{
    const {p}=fixture()
    const grid=fromPlaylist(p)
    expect(grid.rows[0]!.cells[0]).toBe(patternRef(p.patterns[0]!.id))
    expect(grid.rows[1]!.cells[0]).toBe(patternRef(p.patterns[1]!.id))
  })
})

describe('Audio clock and cue handling',()=>{
  it('resolves saved launch choices as musical divisions in odd and fractional meters',()=>{
    const {p,grid,seq}=fixture()
    p.signature={numerator:7,denominator:8}
    grid.sync=16
    seq.update(p,grid)
    seq.advance(2.5)
    seq.scene(0)
    expect(seq.status(0,2.5).pending?.at).toBe(14)
    expect(atTime(16,p)).toBe('2.2.1')
    expect(syncDuration(p,4)).toBe(2)
    expect(syncDuration(p,8)).toBe(4)
    expect(syncDuration(p,32)).toBe(28)
    p.signature={numerator:3,denominator:32}
    seq.update(p,grid)
    seq.scene(0)
    expect(seq.status(0,2.5).pending?.at).toBe(3)
    expect(atTime(1.875,p)).toBe('2.1.4')
  })
  it('is stable at exact beat and bar edges',()=>{
    expect(syncStep(0,16)).toBe(0)
    expect(syncStep(8,4)).toBe(8)
    expect(syncStep(8.001,4)).toBe(12)
    expect(syncStep(8.001,16)).toBe(16)
    expect(syncStep(8.001,0)).toBe(8.001)
  })
  it('changes scenes on the beat without overlapping clips and stops tracks where a scene is empty',()=>{
    const {seq}=fixture()
    seq.scene(0)
    expect(seq.advance(2).clips).toHaveLength(2)
    seq.scene(1)
    expect(seq.status(0,2).pending).toMatchObject({at:4,col:1})
    expect(seq.status(1,2).pending).toMatchObject({at:4,col:-1})
    expect(seq.advance(4).clips).toHaveLength(2)
    expect(seq.advance(4.1).cuts.map(c=>c.at)).toEqual([4,4])
    expect(seq.status(0,4).active?.col).toBe(1)
    expect(seq.status(1,4).active).toBeUndefined()
    expect(seq.take.map(c=>[c.track,c.start,c.length])).toEqual([[0,0,4],[1,0,4],[0,4,8]])
  })
  it('preserves playing tracks when layering, cancels pending stops and supports hold and latch',()=>{
    const {seq}=fixture()
    seq.scene(0)
    seq.advance(1)
    seq.scene(1,true)
    seq.advance(5)
    expect(seq.status(1,5).active?.col).toBe(0)
    seq.cue(0,1,1,undefined,true)
    expect(seq.status(0,5).pending?.col).toBe(-1)
    seq.cancel()
    expect(seq.status(0,5).pending).toBeUndefined()
    seq.release(1,0)
    seq.advance(6)
    expect(seq.status(1,6).active).toBeUndefined()
    expect(seq.status(0,6).active).toBeDefined()
  })
  it('keeps MIDI velocity, march order and phase over many wraps and late schedules',()=>{
    const {grid,seq}=fixture()
    grid.rows[0]!.motion='next'
    seq.cue(0,0,.65)
    seq.advance(2400)
    expect(seq.take).toHaveLength(200)
    expect(seq.take.every(c=>c.gain===.65)).toBe(true)
    expect(seq.take[199]).toMatchObject({start:2392,length:8})
    seq.advance(2401)
    expect(seq.status(0,2401).active?.clip.start).toBe(2400)
    grid.rows[0]!.motion='once'
    expect(seq.advance(2417).cuts[0]?.at).toBe(2416)
    expect(seq.status(0,2417).active).toBeUndefined()
  })
  it('keeps per-track sync while using a shared sync for grouped launches',()=>{
    const {grid,seq}=fixture()
    grid.rows[0]!.sync=16
    seq.advance(1)
    seq.cue(0,0)
    expect(seq.status(0,1).pending?.at).toBe(16)
    seq.scene(0)
    expect(seq.status(0,1).pending?.at).toBe(4)
    expect(seq.status(1,1).pending?.at).toBe(4)
  })
  it('preserves clip phase on the shared score engine and respects muted tracks and notes',()=>{
    const {p,grid}=fixture()
    p.clips.push({id:'source',track:3,length:6,start:8,gain:.7,fadeIn:1,offset:2,pattern:p.patterns[0]!.id})
    grid.rows[0]!.cells[0]=clipRef('source')
    const seq=new LiveSequence(p,grid)
    seq.scene(0)
    const {clips}=seq.advance(6.1)
    const score=windowScore(baseScore(p),clips,new Set([1]))
    const heard:number[][]=[]
    visitWindow(score,0,6.1,false,(_,note,step,elapsed)=>heard.push([note.pitch,step,Math.round(step-score.clock.step(score.clock.time(step)-elapsed))]))
    expect(heard).toEqual([[61,0,2],[64,2,0],[61,6,2]])
    expect(score.clips[1]).toMatchObject({track:0,offset:2,gain:.7,fadeIn:1})
    p.patterns[0]!.notes[0]!.muted=true
    const edited=windowScore(baseScore(p),clips,new Set([1]))
    const notes:number[]=[]
    visitWindow(edited,0,6.1,false,(_,note)=>notes.push(note.pitch))
    expect(notes).toEqual([64])
  })
  it('trims capture at heard time, appends after the last bar, and gives every clip a fresh ID',()=>{
    const {p,seq}=fixture()
    seq.scene(0)
    seq.advance(16.4)
    const empty=capturedClips(p,seq.take,16)
    expect(empty.map(c=>c.start)).toEqual([0,0,8])
    p.clips=[{...empty[0]!,length:21}]
    const take=capturedClips(p,seq.take,11.5)
    expect(take.map(c=>[c.start,c.length])).toEqual([[32,11.5],[32,8],[40,3.5]])
    expect(new Set(take.map(c=>c.id)).size).toBe(3)
    expect(take[0]!.id).not.toBe(seq.take[0]!.id)
    p.patterns.pop()
    expect(()=>capturedClips(p,seq.take,11.5)).toThrow('deleted pattern')
  })
  it('appends after automation alone and counts its placements against the Playlist limit',()=>{
    const {p,seq}=fixture()
    const clip={id:'fader',start:12,length:12,track:4}
    p.automation.push({id:'a',insert:1,target:'volume',points:[{step:0,value:.8}],clips:[clip]})
    seq.scene(0)
    seq.advance(4)
    expect(capturedClips(p,seq.take,4).map(c=>c.start)).toEqual([32,32])
    p.automation[0]!.clips=Array(99_999).fill(clip)
    expect(()=>capturedClips(p,seq.take,4)).toThrow('too large')
  })
})

describe('Performance track trigger settings',()=>{
  it('queues requested clips in order and clears the entire chain on stop or cancel',()=>{
    const {seq,grid}=fixture()
    grid.rows[0]!.queue=true
    seq.cue(0,0,.3)
    seq.cue(0,1,.7)
    seq.cue(0,0,.9)
    expect(seq.status(0,0).queue?.map(c=>c.at)).toEqual([16,24])
    seq.advance(25)
    expect(seq.take.map(c=>[c.start,c.gain])).toEqual([[0,.3],[16,.7],[24,.9]])
    seq.cue(0,0)
    seq.cue(0,1)
    seq.cancel()
    expect(seq.status(0,25).pending).toBeUndefined()
    expect(seq.status(0,25).queue).toEqual([])
    seq.cue(0,0)
    seq.cue(0,1)
    seq.cue(0,-1)
    seq.advance(40)
    expect(seq.take.at(-1)!.length).toBe(4)
  })
  it('uses position sync for the first cycle and keeps subsequent cycles at full duration',()=>{
    const {seq,grid}=fixture()
    grid.rows[0]!.position=-1
    seq.advance(5.2)
    seq.cue(0,0)
    seq.advance(17)
    expect(seq.take[0]).toMatchObject({start:8,length:8,offset:8})
    expect(seq.take[1]).toMatchObject({start:16,length:16})
    expect(seq.take[1]!.offset).toBeUndefined()
  })
  it('retriggers at a missed edge only within the tolerance window',()=>{
    const {seq,grid}=fixture()
    Object.assign(grid.rows[0]!,{tolerant:true,sync:-1})
    seq.advance(16.7)
    seq.cue(0,1)
    expect(seq.status(0,16.7).pending!.at).toBe(16.7)
    seq.advance(18)
    expect(seq.take[0]!.offset).toBeCloseTo(.7)
    expect(seq.take[0]!.length).toBeCloseTo(7.3)
    seq.cue(0,0)
    expect(seq.status(0,18).pending!.at).toBe(32)
  })
  it('holds a clip until release and then applies its motion without one extra cycle',()=>{
    const {seq,grid}=fixture()
    Object.assign(grid.rows[0]!,{press:'motion',motion:'stop'})
    seq.cue(0,0,.75,0,false,true)
    seq.advance(18)
    expect(seq.status(0,17).active?.col).toBe(0)
    seq.release(0,0)
    seq.advance(28)
    expect(seq.status(0,23).active?.col).toBe(1)
    expect(seq.status(0,27).active).toBeUndefined()
    expect(seq.take.map(c=>c.length)).toEqual([16,2,8])
  })
  it('supports march-and-stay and non-repeating random in a sparse bank',()=>{
    const {seq,grid}=fixture()
    grid.rows[0]!.motion='stay'
    seq.cue(0,0)
    seq.advance(33)
    expect(seq.take.map(c=>c.length)).toEqual([16,8,8,8])
    grid.rows[0]!.motion='exclusive'
    seq.advance(64)
    expect(seq.take.slice(-2).map(c=>c.length)).toEqual([16,8])
  })
})
