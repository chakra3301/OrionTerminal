// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { emptyProject, type Note } from './model'
import { fitPitch, inScale, moveTrack, processNotes, scales, type Scale } from './editorsTools'

const triad: Note[] = [60,64,67].map((pitch,i)=>({
  pitch,id:'note'+i,channel:'c',start:1,length:4,velocity:.75,pan:.2,
}))

describe('Piano roll tools', () => {
  it('keeps all scale snaps in range and on a degree for every root', () => {
    for (const scale of Object.keys(scales) as Scale[]) {
      for (let root=0; root<12; root++) {
        const pitches=Array.from({length:128},(_,n)=>fitPitch(n,root,scale))
        expect(pitches.every(n=>n>=0 && n<=127 && inScale(n,root,scale))).toBe(true)
      }
    }
    expect(fitPitch(61,0,'Major')).toBe(60)
  })
  it('cycles pitches through a chord span, creates distinct ids and preserves note properties', () => {
    const arp=processNotes(triad,'arpDown',1)!
    expect(arp.map(n=>n.pitch)).toEqual([67,64,60,67])
    expect(arp.map(n=>n.start)).toEqual([1,2,3,4])
    expect(new Set(arp.map(n=>n.id)).size).toBe(4)
    expect(arp.every(n=>n.length===1 && n.pan===.2 && n.velocity===.75)).toBe(true)
    expect(processNotes(triad,'arpUp',8)?.length).toBe(3)
    expect(processNotes([{...triad[0]!,length:1_000_000}],'chop',.25)).toBeNull()
  })
  it('spreads a chord either way without moving its release or mutating the source', () => {
    for (const tool of ['strumUp','strumDown','humanize'] as const) {
      const spread=processNotes(triad,tool,1,()=>.75)!
      for (const n of spread) expect(n.start+n.length).toBeCloseTo(5)
      if (tool==='humanize') expect(spread[0]?.velocity).toBeCloseTo(.79)
      else expect(spread[0]?.start).toBeLessThan(spread[2]!.start)
    }
    expect(triad.every(n=>n.start===1)).toBe(true)
  })
  it('makes chords legato and rejoins chopped notes by pitch', () => {
    const sequence=triad.concat({...triad[0]!,id:'later',start:9})
    expect(processNotes(sequence,'legato',1)?.map(n=>n.length)).toEqual([8,8,8,4])
    expect(processNotes(processNotes(triad,'chop',.5)!,'glue',1)).toEqual(triad)
    expect(processNotes(triad,'flip',1)?.map(n=>n.pitch)).toEqual([67,63,60])
    expect(processNotes(sequence,'reverse',1)?.map(n=>n.start)).toEqual([9,9,9,1])
  })
})

it('moving a Playlist track swaps clips, metadata and mute state without touching prior metadata', () => {
  const p=emptyProject()
  const old={1:{name:'Pad',color:'#abcdef'}}
  p.tracks=old
  p.clips=[{id:'x',track:1,start:0,length:4,pattern:p.patterns[0]!.id}]
  p.mutedTracks=[1,4]
  moveTrack(p,1,2)
  expect(p.mutedTracks).toEqual([2,4])
  expect(p.clips[0]!.track).toBe(2)
  expect(p.tracks).toEqual({2:old[1]})
  expect(old[1].name).toBe('Pad')
})
