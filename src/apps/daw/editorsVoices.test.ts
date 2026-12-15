// @vitest-environment node
import { expect, it, describe } from 'vitest'
import { compose, settings, type Processor, type Settings } from './editorsCompose'
import { touchPresets } from './editorsArticulate'
import { processNotes } from './editorsTools'
import { recall } from './editorsPresets'
import { phrases } from './editorsVoices'
import { endOf } from './editorsTimeline'
import { makePattern, type Note } from './model'
import { stepNote } from './project'

const set=(tool:Processor,patch:Partial<Settings>={})=>({...settings(tool,1,0,'Major',false),seed:37,...patch})
const note=(start:number,pitch=60,length=2,props:Partial<Note>={})=>({...stepNote('keys',start,pitch,length,.8),...props})
const chord=(start:number)=>[60,64,67].map(pitch=>note(start,pitch,8))
const first=note(0)
const context=[first,note(1,67,1,{muted:true}),note(2,67,1,{slide:true}),note(2,70,1,{color:1}),
  note(2,63,1,{channel:'other'}),note(3,60,1,{velocity:0}),note(4,72)]

describe('Polyphonic note editing',()=>{
  it('keeps silent notes and slides out of quick-legato timing and respects MIDI channel boundaries',()=>{
    const tied=processNotes(context,'legato',1)!
    expect(tied[0]?.length).toBe(4)
    expect(tied.slice(1)).toEqual(context.slice(1))
    expect(first.length).toBe(2)
  })
  it('lets an unselected note guide articulation while preserving the selection mask',()=>{
    const s=set('Articulate',touchPresets.Tenuto)
    const selected=compose([first],s,'keys',16,undefined,undefined,context)!
    const all=compose([first],{...s,selectionOnly:false},'keys',16,undefined,undefined,context)!
    expect(selected).toEqual([first])
    expect(all).toEqual([{...first,length:4}])
    const bridge={...first,length:7}
    const gap=compose([bridge],{...s,...touchPresets['Ensure gap'],selectionOnly:false},'keys',16,undefined,undefined,context)!
    expect(gap[0]!.length).toBeCloseTo(4-12*120/15000)
  })
  it('chops at attacks and varies gate lengths repeatably',()=>{
    const held=[note(0,50,8),note(4,60,3)]
    const s=set('Articulate',touchPresets['Just chop chords'])
    const lengths=(seed:number,randomLength=0)=>compose(held,{...s,seed,randomLength},'keys',16)!.map(n=>n.length)
    expect(lengths(1)).toEqual([4,4,3])
    expect(lengths(2,50)).toEqual(lengths(2,50))
    expect(lengths(2,50)).not.toEqual(lengths(1,50))
  })
  it('strums in both directions, ignores single note strokes when alternating and separates start and release',()=>{
    const s=set('Strum',{spread:-.5,endSpread:.25,alternate:true,amount:-40})
    const out=compose([...chord(0),note(8),...chord(10)],s,'keys',20)!
    expect(out.map(n=>n.pitch)).toEqual([67,64,60,60,60,64,67])
    expect(out.map(n=>n.start)).toEqual([0,.5,1,8,10,10.5,11])
    const release=compose(chord(0),{...s,strumStart:false},'keys',16)!
    expect(release.map(endOf)).toEqual([8,8.25,8.5])
    expect(release.every(n=>n.velocity===.8&&n.start===0)).toBe(true)
    const attack=compose(chord(0),{...s,strumEnd:false},'keys',16)!
    expect(attack.map(endOf)).toEqual([8,8,8])
    expect(attack[2]?.velocity).toBeCloseTo(.4)
    expect(recall(s,{spread:-.5}).spread).toBe(-.5)
    expect(recall(set('Flam'),{spread:-.5}).spread).toBeGreaterThan(0)
  })
  it('trims partial cells on both ends in absolute chop mode',()=>{
    const out=compose([note(.25,60,2.5)],set('Chop',{clock:'Time'}),'keys',16)!
    expect(out.map(n=>[n.start,n.length])).toEqual([[.25,.75],[1,1],[2,.75]])
  })
  it('restarts score playback at releases in Chord mode, continues in Block mode and ends after one pass in Time mode',()=>{
    const notes=[note(0,40,4),note(0,80,1)]
    const guide={...makePattern(2,2),notes:[note(0,60,1),note(1,67,1)]}
    const run=(clock:Settings['clock'])=>{
      const out=compose(notes,set('Arpeggiate',{clock,template:'Score',groupChops:true}),'keys',16,guide)!
      const low=out.filter(n=>n.pitch<60)
      expect(low[0]!.group).toBeTruthy()
      expect(new Set(low.map(n=>n.group)).size).toBe(1)
      expect(new Set(out.map(n=>n.group)).size).toBe(2)
      return low.map(n=>n.pitch)
    }
    expect(run('Chord')).toEqual([40,40,47,40])
    expect(run('Block')).toEqual([40,47,40,47])
    expect(run('Time')).toEqual([40,47])
  })
  it('regroups arpeggio keys as a chord releases and shares horizontal groups across octaves',()=>{
    const notes=[note(0,60,8),note(0,64,8),note(0,67,1)]
    const run=(clock:Settings['clock'])=>compose(notes,set('Arpeggiate',{clock}),'keys',16)!.map(n=>n.pitch)
    expect(run('Block')).toEqual([60,64,60,64,60,64,60,64])
    expect(run('Chord')).toEqual([60,60,64,60,64,60,64,60])
    const out=compose(chord(0),set('Arpeggiate',{clock:'Time',groupChops:true,octaves:2}),'keys',16)!
    expect(out.map(n=>n.pitch)).toEqual([60,64,67,72,76,79])
    expect(new Set(out.map(n=>n.group)).size).toBe(3)
    expect(out[0]?.group).toBe(out[3]?.group)
  })
  it('bounds expansion of overlapping voices before allocating unbounded copies',()=>{
    expect(phrases(Array.from({length:2000},(_,i)=>note(i,60,5000)),'Chord')).toBeNull()
  })
})
