// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { detectKey, stampNotes, stampPitches, stampSets, stampSpan, type StampOptions } from './editorsStamps'
import { lassoNotes, matchingNotes, noteStretchBounds, overlappingNotes, randomSelection, stretchNotes, trimNotes } from './editorsSelectNotes'
import { stepNote } from './project'

const options=(stamp:string):StampOptions=>({
  stamp,root:0,scale:'Major',snap:false,inversion:0,group:true,channel:'s',color:4,beat:4,
})
const n=(start:number,pitch:number,length=1)=>stepNote('s',start,pitch,length,.8)
describe('Scale detection and piano roll stamps',()=>{
  it('detects a tonic from sounding notes and ignores slide and mute instructions',()=>{
    const a=[n(0,60),n(0,64),n(0,67),{...n(4,61,20),slide:true},{...n(7,68,15),muted:true}]
    expect(detectKey(a)).toEqual({root:0,scale:'Major'})
    expect(detectKey([n(0,57),n(0,60),n(0,64)])).toEqual({root:9,scale:'Natural minor'})
    expect(detectKey(a.slice(3))).toBeUndefined()
  })
  it('builds scale-degree chords and inversions with distinct note and shared group IDs',()=>{
    expect(stampPitches(options('Auto bottom-up'),62)).toEqual([62,65,69])
    expect(stampPitches(options('Auto top-down'),69)).toEqual([62,65,69])
    expect(stampPitches(options('Scale 9th'),60)).toEqual([60,64,67,71,74])
    expect(stampPitches({...options('Minor'),inversion:1},60)).toEqual([63,67,72])
    expect(stampPitches({...options('Minor'),inversion:-1},60)).toEqual([55,60,63])
    expect(stampPitches(options('Scale · Blues'),60)).toEqual([60,63,65,66,67,70,72])
    const notes=stampNotes(options('7♯9'),62,10,4)
    expect(new Set(notes.map(n=>n.id)).size).toBe(5)
    expect(notes.every(n=>n.group&&n.group===notes[0]!.group&&n.color===4&&n.length===4)).toBe(true)
  })
  it('keeps the pitch and time of all stamps legal at both keyboard edges',()=>{
    for(const stamp of Object.values(stampSets).flat())for(const pitch of [0,127])for(const inversion of [-2,3]) {
      const notes=stampNotes({...options(stamp),snap:true,inversion},pitch,1e6,2)
      expect(notes.every(n=>n.pitch>=0&&n.pitch<=127&&n.start<=1e6&&n.length>0)).toBe(true)
    }
  })
  it('lays out rhythms in beat units and shapes slides against sustained notes',()=>{
    const trio={...options('Triplet roll'),beat:2}
    const notes=stampNotes(trio,32,5,2)
    expect(stampSpan(trio,1)).toBe(8)
    expect(notes.map(n=>n.start)).toEqual(Array.from({length:12},(_,i)=>5+i*2/3))
    expect(notes.at(-1)!.length).toBeCloseTo(2/3)
    expect(stampNotes(options('Slide up'),60,4,4)).toMatchObject([
      {pitch:60,length:4,slide:false},{pitch:72,start:6,length:2,slide:true},
    ])
    expect(stampNotes(options('Portamento down'),60,4,4)).toMatchObject([
      {pitch:60,length:2},{pitch:48,start:6,portamento:true},
    ])
  })
})
describe('Piano roll selection editing',()=>{
  it('finds stacked and nested overlaps, without collecting separate MIDI voices',()=>{
    const start=n(0,60,4),stacked=n(0,60,4),overlap=n(2,60),nested=n(3,60)
    const notes=[start,stacked,overlap,nested,n(4,60),{...n(0,60,4),color:2},{...n(0,60),slide:true},n(0,72)]
    expect(overlappingNotes(notes,true)).toEqual(new Set([stacked.id]))
    expect(overlappingNotes(notes)).toEqual(new Set([stacked.id,overlap.id,nested.id]))
    expect(matchingNotes(notes,new Set([start.id]),'Pitch class').size).toBe(8)
    expect(matchingNotes(notes,new Set([start.id]),'Length').size).toBe(3)
  })
  it('adds a note without replacing the current selection',()=>{
    const a=n(1,60),b=n(4,64)
    const selection=randomSelection([a,b],new Set(),false,.1)
    expect(randomSelection([a,b],selection,true,.1)).toEqual(new Set([a.id,b.id]))
    expect(selection).toEqual(new Set([a.id]))
  })
  it('rescales onsets, durations and slide destinations, and trims and rebases intersecting events',()=>{
    const notes=[n(2,60,4),{...n(4,67,2),slide:true},n(8,62,2)]
    const bounds=noteStretchBounds(notes)!
    expect(bounds).toMatchObject({start:2,end:10})
    expect(stretchNotes(notes,bounds,6.15,1)).toMatchObject([
      {start:2,length:2},{start:3,length:1,slide:true},{start:5,length:1},
    ])
    expect(stretchNotes(notes,bounds,12.4,0,true).at(-1)).toMatchObject({start:9.5,length:2.5})
    expect(stretchNotes(notes,bounds,10,0)).toBe(notes)
    const tiny=stretchNotes(notes,bounds,0,0,false,1/240)
    expect(noteStretchBounds(tiny)!.end-bounds.start).toBeCloseTo(1/240,8)
    expect(tiny.every(n=>n.length>0)).toBe(true)
    expect(trimNotes(notes,{start:3,end:5})).toMatchObject([{start:0,length:2},{start:1,length:1}])
  })
  it('tests lasso intersections against visible note lengths, including points mid-note',()=>{
    const a=n(0,120,8)
    const path=[{x:30,y:70},{x:75,y:70},{x:75,y:80},{x:30,y:80}]
    expect(lassoNotes([a,n(10,120),n(4,121)],path,10,10)).toEqual(new Set([a.id]))
  })
})
