// @vitest-environment node
import { describe,it,expect } from 'vitest'
import { activeArrangement, arrangements, change, cloneProject, createArrangement, demoProject, removeArrangement,
  removeChannel, removePattern, renameArrangement, resizePattern, splitChannels, startHistory, switchArrangement, travel } from './project'
import { parseProject } from './persistence'
import { addLane, chTarget, fxTarget, swapTargets } from './automation'
import { makeInsert } from './model'

function example() {
  const p=demoProject()
  const a=p.patterns[0]!, c=p.channels[0]!
  p.tracks={1:{name:'Synths',color:'#ccffee'}}
  p.markers=[{id:'verse',name:'Verse',step:0,color:'#bbccaa'},{id:'groove',name:'Break',pattern:a.id,step:1,color:'#ddccaa'}]
  const lane=addLane(p,{insert:c.insert,target:chTarget(c.id,'bend')})!
  lane.clips=[{id:'ramp',track:1,start:0,length:16,points:[{step:0,value:.51},{step:16,value:.63}]}]
  return p
}

describe('Multiple arrangements',()=>{
  it('keeps the original order and marker scopes when creating and switching Playlists',()=>{
    const p=example()
    const song=p.clips.map(c=>c.id)
    const pattern=p.patterns[0]!
    const second=createArrangement(p,'B')!
    expect(p.clips).toEqual([])
    expect(p.automation).toEqual([])
    expect(p.markers?.map(m=>m.id)).toEqual(['groove'])
    const third=createArrangement(p,'C')!
    switchArrangement(p,second)
    renameArrangement(p,'main','A')
    expect(arrangements(p).map(a=>a.name)).toEqual(['A','B','C'])
    switchArrangement(p,'main')
    expect(p.clips.map(c=>c.id)).toEqual(song)
    expect(p.patterns[0]).toBe(pattern)
    expect(p.tracks?.[1]?.name).toBe('Synths')
    expect(p.markers?.map(m=>m.id)).toEqual(['groove','verse'])
    expect(p.automation[0]?.clips?.[0]?.id).toBe('ramp')
    switchArrangement(p,third)
    removeArrangement(p,second)
    expect(p.arrangement!.index).toBe(1)
    removeArrangement(p,third)
    expect(activeArrangement(p)).toEqual({id:'main',name:'A'})
    removeArrangement(p,'main')
    expect(arrangements(p)).toHaveLength(1)
    expect(parseProject(p)).toBe(p)
  })
  it('clones placements, unique curves and tracks independently and respects edit history',()=>{
    const original=example()
    const h=change(startHistory(original),p=>{
      createArrangement(p,'Radio edit',true)
      p.clips[0]!.start=12
      p.automation[0]!.clips![0]!.points![1]!.value=.8
      p.tracks![1]!.name='Stars'
      p.mutedTracks.push(3)
    })
    const p=h.current
    expect(p.clips[0]!.id).not.toBe(p.alternates![0]!.clips[0]!.id)
    expect(p.alternates![0]!.automation[0]!.clips![0]!.points![1]!.value).toBe(.63)
    expect(p.alternates![0]!.tracks![1]!.name).toBe('Synths')
    expect(p.alternates![0]!.mutedTracks).toEqual([])
    const next=change(h,d=>switchArrangement(d,'main'))
    expect(next.current.clips).toEqual(original.clips)
    expect(parseProject(JSON.parse(JSON.stringify(next.current))).alternates![0]!.name).toBe('Radio edit')
    expect(travel(next,false).current).toEqual(p)
    expect(travel(travel(next,false),false).current).toBe(original)
  })
  it('applies global pattern and mixer changes to all Playlists without mutating undo history',()=>{
    const p=example()
    const original=p.patterns[0]!
    const c=p.channels[0]!
    const fx=p.inserts.findIndex(i=>i.effects[0])
    const effect=p.inserts[fx]!.effects[0]!
    addLane(p,{insert:fx,target:fxTarget(0,effect.type,'mix')})
    createArrangement(p,'Other',true)
    const untouched=JSON.stringify(p)
    const h=change(startHistory(p),d=>{
      d.channels[0]!.insert=7
      const slots=d.inserts[fx]!.effects
      ;[slots[1],slots[0]]=[slots[0]!,slots[1]!]
      swapTargets(d,fx,0,1)
      resizePattern(d,original.id,24)
    })
    for(const row of [h.current,...h.current.alternates!]) {
      expect(row.automation.find(a=>a.target===chTarget(c.id,'bend'))?.insert).toBe(7)
      expect(row.automation.some(a=>a.target===fxTarget(1,effect.type,'mix'))).toBe(true)
      expect(row.clips.filter(x=>x.pattern===original.id).every(x=>x.length===24)).toBe(true)
    }
    const cleaned=change(h,d=>{
      removeChannel(d,c.id)
      removePattern(d,original.id)
      d.inserts[fx]=makeInsert(fx)
    }).current
    for(const row of [cleaned,...cleaned.alternates!]) {
      expect(row.automation).toHaveLength(0)
      expect(row.clips.some(a=>a.pattern===original.id)).toBe(false)
    }
    expect(JSON.stringify(p)).toEqual(untouched)
    expect(parseProject(cleaned)).toBe(cleaned)
  })
  it('splits a pattern on every Playlist and keeps all copies on valid tracks',()=>{
    const p=example()
    createArrangement(p,'Clone',true)
    const id=p.patterns[0]!.id
    const original=p.clips.length
    const first=p.patterns.length
    splitChannels(p,id)
    expect(p.patterns.length).toBeGreaterThan(first)
    expect(p.clips.length).toBeGreaterThan(original)
    expect(p.alternates![0]!.clips.length).toBe(p.clips.length)
    expect(parseProject(p)).toBe(p)
  })
  it('limits alternate playlists and validates all hidden placements, tracks and curves',()=>{
    const p=example()
    createArrangement(p,'B',true)
    for(const mutate of [
      (a:typeof p)=>a.alternates![0]!.clips[0]!.pattern='missing',
      (a:typeof p)=>a.alternates![0]!.tracks![1]!.height=-1,
      (a:typeof p)=>a.alternates![0]!.markers![0]!.pattern=p.patterns[0]!.id,
      (a:typeof p)=>a.alternates![0]!.automation[0]!.clips![0]!.points![0]!.value=2,
      (a:typeof p)=>a.arrangement!.index=9,
      (a:typeof p)=>a.arrangement!.id='main',
    ]) {
      const bad=cloneProject(p)
      mutate(bad)
      expect(()=>parseProject(bad)).toThrow(/Invalid/)
    }
    for(let i=0;i<40;i++)createArrangement(p,'Take '+i)
    expect(arrangements(p)).toHaveLength(32)
    expect(parseProject(p)).toBe(p)
  })
})
