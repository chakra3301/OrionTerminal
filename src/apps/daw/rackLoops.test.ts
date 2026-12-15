// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { compileScore, retargetScore, visitWindow } from './audioPlan'
import { change, cloneProject, copyPattern, newProject, removeChannel, startHistory, stepNote } from './project'
import { burnLoop, expandedRack, ghosts, rackPeriods, setRackPoint } from './rackLoops'
import { exportMidi, importSequence } from './formats'
import { parseProject } from './persistence'
import type { Project } from './model'

function build() {
  const p=newProject(),a=p.patterns[0]!,first=p.channels[0]!.id,second=p.channels[1]!.id
  a.notes=[stepNote(first,0),stepNote(first,2),stepNote(second,1,67,1.5)]
  a.rackLoop={mode:'steps',enabled:true,points:{}}
  p.bpm=120
  p.triggerPatterns=true
  p.chaseNotes=false
  p.clips=[{id:'clip',track:0,start:0,length:16,pattern:a.id}]
  return {p,a,first,second}
}
function times(p:Project,from=0,to=16) {
  const hits:number[][]=[]
  visitWindow(compileScore(p,'song',p.patterns[0]!.id),from,to,true,(_c,n,step,elapsed)=>hits.push([n.pitch,step,elapsed]))
  return hits
}
describe('Channel rack loops',()=>{
  it('repeats step channels alone or all channels, ending at the next beat',()=>{
    const {p,a,first,second}=build()
    expect([...rackPeriods(p,a)]).toEqual([[first,3]])
    expect(ghosts(p,a,second,0,16)).toEqual([])
    expect(ghosts(p,a,first,8,11).map(n=>n.start).sort()).toEqual([8,9])
    expect(times(p).filter(n=>n[0]===60).map(n=>n[1])).toEqual([0,2,3,5,6,8,9,11,12,14,15])
    a.rackLoop!.mode='all'
    expect([...rackPeriods(p,a)]).toEqual([[first,4],[second,4]])
    expect(times(p).filter(n=>n[0]===67).map(n=>n[1])).toEqual([1,5,9,13])
    expect(a.notes).toHaveLength(3)
    expect(expandedRack(p).patterns[0]!.rackLoop).toBeUndefined()
    expect(importSequence(exportMidi(p,'pattern',a.id),'Loop.mid').project.patterns.flatMap(s=>s.notes)).toHaveLength(12)
  })
  it('honors meter changes, fixed-length cuts and native last-occupied-bar limits',()=>{
    const {p,a,first,second}=build()
    p.signature={numerator:3,denominator:8}
    p.markers=[{id:'m',name:'Meter',pattern:a.id,color:a.color,step:4,signature:{numerator:5,denominator:4}}]
    a.notes.push(stepNote(second,5,81,4))
    a.rackLoop={enabled:true,mode:'advanced',points:{[first]:35,[second]:'beat'}}
    expect([...rackPeriods(p,a)]).toEqual([[first,4],[second,12]])
    setRackPoint(a,first,2)
    expect(times(p).filter(n=>n[0]===60).map(n=>n[1])).toEqual([0,2,4,6,8,10,12,14])
    expect(ghosts(p,a,first,13,16).map(n=>n.start)).toEqual([14])
    expect(a.notes).toHaveLength(4)
  })
  it('burns one selection with independent retrigger groups and preserves the other channels',()=>{
    const {p,a,first,second}=build()
    a.notes[0]!.rackStep='roll'
    a.notes[0]!.length=.4
    a.notes.push({...stepNote(first,.5,60,.4),rackStep:'roll'})
    setRackPoint(a,second,'beat')
    const before=times(p)
    const history=change(startHistory(p),d=>burnLoop(d,a.id,new Set([first])))
    const next=history.current,copy=next.patterns[0]!,roll=copy.notes.filter(n=>n.rackStep&&n.start>=3&&n.start<4)
    expect(times(next)).toEqual(before)
    expect(roll.length).toBe(2)
    expect(roll[0]!.rackStep).toBe(roll[1]!.rackStep)
    expect(roll[0]!.rackStep).not.toBe('roll')
    expect(copy.rackLoop?.points).toEqual({[first]:'off',[second]:'beat'})
    expect(a.rackLoop!.points).toEqual({[second]:'beat'})
    burnLoop(next,copy.id)
    expect(copy.rackLoop).toBeUndefined()
    expect(times(next)).toEqual(before)
    parseProject(next)
  })
  it('rejects invalid references, preserves disabled points through history, duplication and cleanup',()=>{
    const {p,a,first}=build()
    a.rackLoop!.enabled=false
    setRackPoint(a,first,'beat')
    const b=copyPattern(p,a)
    setRackPoint(b,first,5)
    expect(a.rackLoop!.points[first]).toBe('beat')
    const c=cloneProject(p)
    removeChannel(c,first)
    expect(c.patterns[1]!.rackLoop!.points).toEqual({})
    parseProject(c)
    b.rackLoop!.points[first]=-1
    expect(()=>parseProject(p)).toThrow(/loop/)
  })
  it('separates the clip trim preference from chasing notes after a transport seek',()=>{
    const {p,a,first}=build()
    a.notes=[stepNote(first,0,60,8)]
    p.clips[0]!.offset=2
    expect(times(p)).toEqual([])
    const score=compileScore(p,'song',a.id)
    const cut={...p,playTruncated:true}
    expect(retargetScore(score,p,cut)).toBeUndefined()
    expect(times(cut)).toEqual([[60,0,.25]])
    expect(times(cut,1)).toEqual([])
    expect(times({...cut,chaseNotes:true},1)).toEqual([[60,1,.375]])
    expect(times({...p,playTruncated:false,chaseNotes:true},1)).toEqual([])
  })
  it('reads far into large patterns without enumerating earlier repetitions',()=>{
    const {p,a,first}=build()
    a.length=1000000
    setRackPoint(a,first,1)
    const late=ghosts(p,a,first,999996,1000000)
    expect(late.map(n=>n.start)).toEqual([999996,999997,999998,999999])
    expect(ghosts(p,a,undefined,0,1e6,8)).toHaveLength(8)
  })
})
