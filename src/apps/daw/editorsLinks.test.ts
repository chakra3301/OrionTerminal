// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { makeChannel, makePattern, type Project } from './model'
import { change, createArrangement, newProject, removeChannel, removePattern, startHistory, switchArrangement } from './project'
import { parseProject } from './persistence'
import { placeAudio } from './media'
import { audioTrackFor, linkAudioTrack, linkInstrumentTrack, recordingTrack, unusedInsert } from './editorsLinks'
import { setTrack, toggleTrack } from './editorsTracks'
import { moveTrack } from './editorsTools'

const sample={duration:1,sample:'data:audio/wav;base64,AAA=',filename:'Take.wav',peaks:[.5,.2,.1]}
function edit(p:Project,mutate:(draft:Project)=>void) {
  const h=change(startHistory(p),mutate)
  if(h.error)throw new Error(h.error)
  parseProject(JSON.parse(JSON.stringify(h.current)))
  return h.current
}
function instrument() {
  const p=newProject()
  const c=p.channels[0]!
  return edit(p,d=>{
    d.patterns.push(makePattern(2))
    setTrack(d,2,{name:'Voice',color:'#334455',icon:20})
    linkInstrumentTrack(d,2,1,c.id,d.patterns[1]!.id)
  })
}

describe('Playlist track mode',()=>{
  it('links labels in both directions with immutable edits across arrangements',()=>{
    const p=instrument()
    const initial={name:'Voice',color:'#334455',icon:20}
    expect(p.channels[0]).toMatchObject(initial)
    expect(p.inserts[1]).toMatchObject(initial)
    const q=edit(p,d=>{createArrangement(d,'Clone',true)})
    const x=edit(q,d=>setTrack(d,2,{name:'Header',color:'#cc8811'}))
    const y=edit(x,d=>{d.channels[0]!.icon=71})
    const z=edit(y,d=>{d.inserts[1]!.name='Bus'})
    expect(q.tracks![2]).toMatchObject(initial)
    expect(q.inserts[1]).toMatchObject(initial)
    expect(q.alternates![0]!.tracks![2]).toMatchObject(initial)
    for(const item of [z.tracks![2],z.channels[0],z.inserts[1],z.alternates![0]!.tracks![2]])
      expect(item).toMatchObject({name:'Bus',color:'#cc8811',icon:71})
    expect(z.patterns[1]!.name).toBe('Pattern 2')
    const back=edit(z,d=>switchArrangement(d,'main'))
    expect(back.tracks![2]!.name).toBe('Bus')
    expect(back.channels[0]!.name).toBe('Bus')
  })
  it('honors linked mute in either direction while keeping solo local to the Playlist',()=>{
    const p=instrument()
    const q=edit(p,d=>toggleTrack(d,2,false))
    expect(q.channels[0]!.muted).toBe(true)
    expect(p.channels[0]!.muted).toBe(false)
    const r=edit(q,d=>{d.channels[0]!.muted=false})
    expect(r.mutedTracks).toEqual([])
    const solo=edit(r,d=>toggleTrack(d,4,true))
    expect(solo.mutedTracks).toContain(2)
    expect(solo.channels[0]!.muted).toBe(false)
    const free=edit(r,d=>setTrack(d,2,{linkedMute:false}))
    const local=edit(free,d=>toggleTrack(d,2,false))
    expect(local.channels[0]!.muted).toBe(false)
  })
  it('handles rack reassignments, reordering, deleted channels, patterns and locks safely',()=>{
    const p=instrument()
    const q=edit(p,d=>{d.channels[0]!.insert=6})
    expect(q.tracks![2]!.insert).toBe(6)
    expect(q.inserts[6]!.name).toBe('Voice')
    const r=edit(q,d=>moveTrack(d,2,5))
    expect(r.tracks![2]).toBeUndefined()
    expect(r.tracks![5]!.channel).toBe(p.channels[0]!.id)
    const gone=edit(r,d=>removeChannel(d,d.channels[0]!.id))
    expect(gone.tracks![5]!.mode).toBeUndefined()
    const deleted=edit(p,d=>{
      setTrack(d,4,{pattern:d.patterns[1]!.id})
      removePattern(d,d.patterns[1]!.id)
    })
    expect(deleted.tracks![2]!.mode).toBeUndefined()
    expect(deleted.tracks![4]!.pattern).toBeUndefined()
  })
  it('preserves imported instrument links straight to Master without relabeling the master bus',()=>{
    const p=instrument()
    p.tracks![2]!.insert=p.channels[0]!.insert=0
    const q=edit(p,d=>setTrack(d,2,{name:'Strings'}))
    expect(q.tracks![2]).toMatchObject({mode:'instrument',insert:0})
    expect(q.channels[0]!.name).toBe('Strings')
    expect(q.inserts[0]!.name).toBe('Master')
  })
  it('assigns audio file drops, overlaps and grouped recording takes to the linked insert',()=>{
    const p=newProject()
    p.bpm=120
    const bus=unusedInsert(p)!
    expect(bus).toBe(5)
    const q=edit(p,d=>linkAudioTrack(d,8,bus))
    expect(audioTrackFor(q,bus)).toBe(8)
    expect(unusedInsert(q)).toBe(6)
    const r=edit(q,d=>{placeAudio(d,sample,{step:0,track:8})})
    expect(r.channels.at(-1)!.insert).toBe(bus)
    expect(recordingTrack(r,bus,8,4)).toBe(8)
    expect(recordingTrack(r,bus,2,4)).toBe(9)
    const take=edit(r,d=>{placeAudio(d,sample,{step:2,track:9}).insert=bus})
    expect(take.tracks![9]!.grouped).toBe(true)
    expect(recordingTrack(take,bus,0,4)).toBe(10)
    expect(recordingTrack(take,bus,0,1)).toBe(9)
    const muted=edit(take,d=>toggleTrack(d,8,false))
    expect(muted.inserts[bus]!.muted).toBe(true)
    expect(muted.channels.at(-1)!.muted).toBe(false)
    const next=edit(muted,d=>{d.inserts[bus]!.muted=false})
    expect(next.mutedTracks).toEqual([])
  })
  it('retains a recording destination after its source disappears and avoids reserved inserts',()=>{
    const p=newProject()
    const q=edit(p,d=>{
      const first=placeAudio(d,sample,{step:1,track:6})
      linkAudioTrack(d,6,first.insert,first.id)
    })
    const r=edit(q,d=>removeChannel(d,d.channels.at(-1)!.id))
    expect(r.tracks![6]).toMatchObject({mode:'audio',insert:5})
    expect(r.tracks![6]!.channel).toBeUndefined()
    r.inserts[6]!.name='Submix'
    r.inserts[1]!.sends=[{insert:7,amount:.2}]
    r.channels.push(makeChannel('bass','Bass',8))
    expect(unusedInsert(r)).toBe(9)
  })
})
