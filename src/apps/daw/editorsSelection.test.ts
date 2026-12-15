// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { emptyProject, makeChannel, type Clip } from './model'
import { stepNote } from './project'
import { adjacentRange, duplicateItems, neighbor, repeatItems, rotateItems, timeSpan, uniqueClips, withGroups } from './editorsSelection'
import { audioPattern, audioSources, pickerUsage, reorderPattern, sourceLength, transposeSources } from './editorsSources'
import { rowLayout, setTrack, toggleTrack, trackGroup } from './editorsTracks'
import { processNotes } from './editorsTools'

const notes=[0,2,4].map((start,i)=>({...stepNote('a',start),group:i<2?'chord':undefined}))

describe('Piano roll sources and selections',()=>{
  it('sets Ctrl+B period by the ruler independently of the score or clip selection',()=>{
    const area={start:128.25,end:144.75}
    const next=repeatItems(notes,area)
    expect(next.map(n=>n.start)).toEqual([16.5,18.5,20.5])
    expect(next[0]!.group).not.toBe('chord')
    expect(repeatItems(next,area).map(n=>n.start)).toEqual([33,35,37])
    const c={id:'clip',track:1,start:320,length:7,pattern:'p',offset:2}
    expect(repeatItems([c],area)[0]).toMatchObject({track:1,start:336.5,length:7,offset:2})
    expect(repeatItems([c])[0]!.start).toBe(327)
    expect(repeatItems([c],{start:4,end:4})[0]!.start).toBe(327)
    expect(repeatItems([])).toEqual([])
  })
  it('moves selections by their own fractional duration and preserves an edge-aligned span',()=>{
    expect(adjacentRange({start:3,end:5.5},10,1)).toEqual({start:5.5,end:8})
    expect(adjacentRange({start:1,end:4},10,-1)).toEqual({start:0,end:3})
    expect(adjacentRange({start:5,end:9},10,1)).toEqual({start:6,end:10})
    expect(adjacentRange({start:0,end:12},8,1)).toEqual({start:0,end:8})
  })
  it('includes groups on click and assigns fresh groups on duplicate or cross-channel paste',()=>{
    expect(withGroups([notes[0]!],notes)).toEqual(notes.slice(0,2))
    const copied=duplicateItems(notes,7,'b')
    expect(copied[0]!.group).not.toBe(notes[0]!.group)
    expect(copied[1]!.group).toBe(copied[0]!.group)
    expect(copied[2]!.group).toBeUndefined()
    expect(copied.map(n=>'channel' in n&&n.channel)).toEqual(['b','b','b'])
    expect(timeSpan(copied)).toEqual({start:7,end:12})
    expect(rotateItems(copied,-2,7,11).map(n=>n.start)).toEqual([9,7,11])
  })
  it('cycles through active or populated channels and avoids gluing distinct ghost voices',()=>{
    const channels=['a','b','c','d'].map(id=>({...makeChannel('kick',id,1),id}))
    expect(neighbor(channels,'a',-1)).toBe('d')
    expect(neighbor(channels,'a',1,new Set(['c','d']))).toBe('c')
    expect(neighbor(channels,'d',1,new Set())).toBe('d')
    expect(processNotes([stepNote('a',1),stepNote('b',2)],'glue',1)).toHaveLength(2)
  })
})

describe('Playlist track groups and source picker',()=>{
  it('preserves custom sizes while folded and maps vertical positions back to logical track numbers',()=>{
    const p=emptyProject()
    setTrack(p,0,{collapsed:true})
    setTrack(p,1,{grouped:true,height:82})
    setTrack(p,2,{grouped:true,height:44})
    setTrack(p,3,{height:96})
    const rows=rowLayout(p.tracks,30,false)
    expect(rows.total).toBe(498*30+66)
    expect(rows.at(29.9)).toBe(0)
    expect(rows.at(30)).toBe(3)
    expect(rows.at(125)).toBe(3)
    expect(rows.at(126)).toBe(4)
    expect(rows.at(1e6)).toBe(499)
    expect(rows.move(3,-1)).toBe(0)
    expect(rowLayout(p.tracks,17,true).total).toBe(128*17)
    setTrack(p,0,{collapsed:false})
    expect(rowLayout(p.tracks,30,false).top(3)).toBe(156)
  })
  it('handles solo/mute on any group member and bounds the final track',()=>{
    const p=emptyProject()
    setTrack(p,499,{grouped:true})
    setTrack(p,500,{grouped:true})
    expect(p.tracks?.[500]).toBeUndefined()
    expect(trackGroup(p,499)).toEqual([498,499])
    toggleTrack(p,499,false,true)
    expect(p.mutedTracks).toEqual([498,499])
    toggleTrack(p,498,true,true)
    expect(p.mutedTracks).toHaveLength(498)
    expect(p.mutedTracks.at(-1)).toBe(497)
    toggleTrack(p,499,true,true)
    expect(p.mutedTracks).toEqual([])
  })
  it('makes separate sources for selected clips without losing IDs, trim or placement on reorder',()=>{
    const p=emptyProject()
    const a=p.patterns[0]!
    a.notes=[stepNote('voice',2)]
    p.clips=['a','b','c'].map((id,i):Clip=>({id,track:i,pattern:a.id,start:i*16,length:8,offset:2}))
    const plan=uniqueClips(p,new Set(['a','b']))
    if(!plan||typeof plan==='string')throw Error('Missing copies')
    plan.apply(p)
    expect(p.patterns.map(a=>a.name)).toEqual(['Pattern 1','Pattern 1 #2','Pattern 1 #3'])
    expect(p.clips[2]!.pattern).toBe(a.id)
    expect(new Set(p.clips.map(c=>c.pattern)).size).toBe(3)
    expect(new Set(p.patterns.map(a=>a.notes[0]!.id)).size).toBe(3)
    reorderPattern(p,plan.id!,a.id)
    expect(p.patterns[0]!.id).toBe(plan.id)
    expect(p.clips[0]!).toMatchObject({start:0,track:0,offset:2,pattern:plan.id})
  })
  it('retains fractional sample duration in trimmed and pitched audio clips',()=>{
    const p=emptyProject()
    const c=makeChannel('sample','Shaker',1)
    p.channels.push(c)
    Object.assign(c,{sample:'data:audio/wav;base64,AAA=',duration:1,sampleStart:.2,sampleEnd:.8,tune:12})
    const a=audioPattern(p,c)
    p.patterns.push(a)
    expect(sourceLength(a,audioSources(p).has(a.id))).toBeCloseTo(2.6)
    expect(c.audioClip).toBeUndefined()
    expect(sourceLength(a,false)).toBe(3)
    a.notes.push(stepNote(c.id,1))
    expect(audioSources(p).has(a.id)).toBe(false)
  })
})

it('Shift + V makes independent sources at the end of a drag without replacing the originals',()=>{
  const p=emptyProject()
  const clip={id:'source',pattern:p.patterns[0]!.id,track:0,start:0,length:16}
  p.clips.push(clip)
  const plan=uniqueClips(p,new Set(['source']),new Map([['source','duplicate']]))
  if(!plan||typeof plan==='string')throw Error('Cannot plan a copy')
  const moved={...clip,id:'duplicate',start:42}
  p.clips.push(moved)
  plan.apply(p)
  expect(moved.pattern).toBe(plan.id)
  expect(moved.start).toBe(42)
  expect(clip.pattern).toBe(p.patterns[0]!.id)
  expect(moved.pattern).not.toBe(clip.pattern)
})

it('includes hidden arrangements when finding unused picker sources and transposes shared notes only once',()=>{
  const p=emptyProject()
  const first=p.patterns[0]!
  first.notes=[{...stepNote('c',0,56),fine:12},{...stepNote('c',1,62),slide:true}]
  const clip={id:'a',pattern:first.id,start:0,length:8,track:1}
  p.alternates=[{id:'hidden',name:'Hidden',automation:[],mutedTracks:[1],clips:[clip,{...clip,id:'b',start:8}]}]
  const usage=pickerUsage(p)
  expect(usage.used.has(first.id)).toBe(true)
  expect(usage.current.has(first.id)).toBe(false)
  const up=transposeSources(p,new Set([first.id]),12)
  if(typeof up==='string')throw Error(up)
  up(p)
  expect(first.notes).toMatchObject([{pitch:68,fine:12},{pitch:74,slide:true}])
  expect(transposeSources(p,new Set([first.id]),55)).toMatch(/outside MIDI/)
  expect(first.notes[0]!.pitch).toBe(68)
})
