// @vitest-environment node
import { describe,it,expect } from 'vitest'
import { change, startHistory, travel, cloneProject, stepNote, newProject, demoProject, canSplit, splitChannels,
  removePattern, removeChannel, replaceInstrument, resizePattern } from './project'
import { parseProject, persist, recents, restore } from './persistence'
import { makeChannel, makePattern, songLength, type Project } from './model'
import { openSession } from './session'
import { defaultOgun } from './ogun'
import { cloneFm, defaultFm } from './fm'
import { addLane, chTarget, link } from './automation'

describe('edit history',()=>{
  it('recovers an instrument on the same row, keeping the score and compatible controls',()=>{
    const p=newProject()
    const c=makeChannel('mini','My lead',5)
    Object.assign(c,{mini:Array(43).fill(0),rackGroup:'Leads',pan:.3,tune:-2,source:'Old instrument'})
    p.channels.push(c)
    p.patterns[0]!.notes.push(stepNote(c.id,0))
    const t={insert:5,target:chTarget(c.id,'pan')}
    expect(addLane(p,t)).toBeDefined()
    expect(addLane(p,{insert:5,target:chTarget(c.id,'mini0')})).toBeDefined()
    const h=change(startHistory(p),d=>replaceInstrument(d,c.id,{
      ...makeChannel('native',c.name,1),native:{id:'v3:'+'ab'.repeat(32),name:'Synth',params:[]},
    }))
    const next=parseProject(h.current)
    expect(next.channels.at(-1)).toMatchObject({id:c.id,voice:'native',name:'My lead',insert:5,pan:.3,tune:-2,rackGroup:'Leads'})
    expect(next.channels.at(-1)?.mini).toBeUndefined()
    expect(next.channels.at(-1)?.source).toBeUndefined()
    expect(next.automation).toHaveLength(1)
    expect(next.automation[0]).toMatchObject(t)
    expect(next.patterns).toEqual(p.patterns)
    expect(travel(h,false).current).toEqual(p)
  })
  it('groups one pointer gesture, branches on edit and restores the previous state',()=>{
    const h=startHistory(demoProject())
    const moved=change(change(h,p=>{p.bpm=144},'drag'),p=>{p.bpm=150},'drag')
    expect(moved.past).toEqual([h.current])
    const back=travel(moved,false)
    expect(back.current.bpm).toBe(118)
    expect(travel(back,true).current.bpm).toBe(150)
    const fork=change(back,d=>d.name='Branch')
    expect(fork.future).toHaveLength(0)
    expect(travel(fork,true)).toBe(fork)
  })
  it('shares untouched data even at 250,000 notes and rejects overflowing edits atomically',()=>{
    const project=newProject()
    const n=stepNote(project.channels[0]!.id,0)
    const a=project.patterns[0]!
    a.notes=Array.from({length:250000},(_,i)=>({...n,id:String(i),start:i}))
    a.length=250000
    const h=change(startHistory(project),d=>{d.inserts[1]!.volume=.55})
    expect(h.current.patterns).toBe(project.patterns)
    expect(h.current.clips).toBe(project.clips)
    expect(h.current.inserts[1]!.volume).toBe(.55)
    expect(project.inserts[1]!.volume).toBe(1)
    const tooBig=change(h,d=>{d.patterns[0]!.notes.push(n)})
    expect(tooBig.current).toBe(h.current)
    expect(tooBig.error).toMatch(/limits/)
  })
  it('does not leak accessors or write through shared structures',()=>{
    const p=demoProject()
    const channel=p.channels[0]!
    channel.voice='fm'
    channel.fm=cloneFm(defaultFm)
    p.inserts[4]!.sends=[{insert:2,amount:.3}]
    p.tracks={2:{name:'Percussion',color:'#aabece',grouped:true}}
    p.markers=[{id:'intro',step:4,color:'#ddeebb',name:'Intro'}]
    addLane(p,{insert:2,target:'pan'})
    link(p,{insert:2,target:'pan',channel:3,cc:1})
    const snapshot=JSON.stringify(p)
    const changed=change(startHistory(p),d=>{
      d.channels[0]!.fm!.matrix[0]![0]=.89
      d.inserts[4]!.sends![0]!.amount=.5
      d.inserts[6]!.effects[0]!.enabled=false
      d.tracks![2]!.height=78
      d.markers![0]!.name='Verse'
      d.patterns[1]!.notes[0]!.pitch=65
      d.clips[0]!.start=2
      d.mutedTracks.push(3)
      d.automation[0]!.points[0]!.value=.3
      d.links![0]!.cc=6
    }).current
    expect(changed.patterns[0]!.notes).toBe(p.patterns[0]!.notes)
    expect(JSON.stringify(p)).toBe(snapshot)
    expect(JSON.stringify(changed)).not.toBe(snapshot)
    expect(parseProject(structuredClone(changed))).toEqual(changed)
    for(const draft of [p,changed,cloneProject(p)])for(const item of [draft,...draft.patterns,...draft.automation])
      for(const prop of Object.values(Object.getOwnPropertyDescriptors(item)))expect(prop.get).toBeUndefined()
  })
  it('shares dense spectra for unrelated edits and isolates spectrum changes',()=>{
    const project=newProject()
    const patch=defaultOgun()
    patch.maps[0]=Array(120000).fill(.13)
    project.channels[0]!.ogun=patch
    const h=change(startHistory(project),d=>{d.channels[0]!.volume=.25})
    expect(h.current.channels[0]!.ogun).toBe(patch)
    const mod=change(h,d=>{d.channels[0]!.ogun!.maps[0]![1]=.12})
    expect(patch.maps[0]![1]).toBe(.13)
    expect(mod.current.channels[0]!.ogun!.maps[0]![1]).toBe(.12)
    expect(Object.getOwnPropertyDescriptor(h.current.channels[0]!,'ogun')?.get).toBeUndefined()
    expect(cloneProject(project).channels[0]!.ogun!.maps[0]).not.toBe(patch.maps[0])
    let next=mod
    for(let i=0;i<20;i++)next=change(next,d=>{d.channels[0]!.volume=.1+i/50})
    expect(next.past.length).toBeLessThan(16)
  })
  it('keeps at most 80 small undo entries',()=>{
    let h=startHistory(newProject())
    for(let i=0;i<115;i++)h=change(h,d=>{d.bpm=100+i})
    expect(h.past).toHaveLength(80)
  })
})

describe('arrangement changes',()=>{
  it('splits a drum pattern without overwriting or unmuting existing material at track 500',()=>{
    const p=demoProject()
    const a=p.patterns[0]!
    const old=a.notes.length
    const count=p.clips.filter(c=>c.pattern===a.id).length
    p.clips.at(-1)!.track=499
    p.mutedTracks=[0,5]
    const length=p.patterns.length
    expect(canSplit(p,a)).toBe(true)
    splitChannels(p,a.id)
    expect(p.patterns.length-length).toBe(3)
    const newRows=p.patterns.slice(length)
    expect(newRows.reduce((n,b)=>n+b.notes.length,a.notes.length)).toBe(old)
    const copies=p.clips.filter(c=>newRows.some(b=>b.id===c.pattern))
    expect(copies).toHaveLength(count*3)
    expect(copies.every(c=>c.muted&&c.track!==5&&c.track!==499)).toBe(true)
    expect(new Set(copies.map(c=>c.track)).size).toBe(3)
    parseProject(p)
  })
  it('retains sources exceeding the split budget and never removes the last pattern or channel',()=>{
    const p=demoProject(),a=p.patterns[0]!
    while(p.patterns.length<1024)p.patterns.push(makePattern(p.patterns.length+1))
    expect(canSplit(p,a)).toBe(false)
    splitChannels(p,a.id)
    expect(a.name).toBe('Main drums')
    const q=newProject()
    removePattern(q,q.patterns[0]!.id)
    for(const ch of q.channels)removeChannel(q,ch.id)
    expect(q.patterns.length).toBe(1)
    expect(q.channels.length).toBe(1)
  })
  it('resizes whole pattern clips, preserves slices, and drops dependent clips and markers on deletion',()=>{
    const p=demoProject(),a=p.patterns[0]!
    const clip=p.clips[0]!
    const partial={...clip,id:'part',start:16,length:8,offset:2}
    p.clips.push(partial)
    p.markers=[{id:'c1',pattern:a.id,name:'Marker',step:0,color:'#afabab'}]
    resizePattern(p,a.id,32)
    expect(clip.length).toBe(32)
    expect(partial.length).toBe(8)
    removePattern(p,a.id)
    expect(p.clips.some(c=>c.pattern===a.id)).toBe(false)
    expect(p.markers).toEqual([])
    expect(songLength(p)).toBeGreaterThan(0)
  })
})

describe('project recovery',()=>{
  it('validates file references, numeric limits and unique ids',()=>{
    const invalid:((p:Project)=>void)[]=[
      p=>p.channels[1]!.id=p.channels[0]!.id,
      p=>p.patterns[0]!.notes[0]!.channel='stale',
      p=>p.inserts[2]!.route=2,
      p=>p.tracks={1:{name:'x',color:'#cccdcf',height:500}},
      p=>p.clips[0]!.track=-1,
      p=>p.channels[0]!.sample='file:///music',
      p=>p.channels[0]!.pan=NaN,
      p=>p.patterns[0]!.notes[0]!.velocity=Infinity,
      p=>p.clips[0]!.group='',
      p=>p.links=[{insert:1,target:'pan',channel:0,cc:64}],
    ]
    for(const edit of invalid) {
      const p=demoProject()
      edit(p)
      expect(()=>parseProject(p)).toThrow(/Invalid Orion DAW project/)
    }
  })
  it('keeps unsaved revisions addressable without IndexedDB and reports that they are temporary',async()=>{
    const s=openSession(newProject())
    const next={...s,project:{...s.project,name:'Last revision'}}
    const results=await Promise.all([persist(s),persist(next)])
    expect(results).toEqual([false,false])
    expect((await restore(s.id)).project.name).toBe('Last revision')
    expect((await recents()).find(row=>row.id===s.id)).toMatchObject({name:'Last revision',temporary:true})
  })
})
