// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { emptyProject, makeChannel, type Project } from './model'
import { change, startHistory, travel } from './project'
import { acceptFill, fillCells, initialFill, paintFill, projectFill, rollFill, turnFill, type Sequence } from './rackFillPlan'
import { expandedRack } from './rackLoops'
import { rackNote } from './rackSteps'
import { parseProject } from './persistence'

function fixture(){
  const p=emptyProject()
  const a=p.patterns[0]!
  const kick=makeChannel('kick','Kick',1),hat=makeChannel('hat','Hat',2),other=makeChannel('tom','Tom',3)
  p.channels=[kick,hat,other]
  a.notes=[{...rackNote(kick.id,.25),velocity:.43,pan:-.8},rackNote(hat.id,6),rackNote(other.id,3)]
  p.clips.push({id:'a',pattern:a.id,track:0,start:0,length:16})
  return {p,a,k:kick.id,h:hat.id,x:other.id}
}
function cycle(length:number,count:number):Sequence {
  return {length,count,mode:'Euclidean',rotation:0,manual:[],loop:true}
}
function apply(p:Project,values:[string,Sequence][]){
  const plan=projectFill(p,p.patterns[0]!,new Map(values))
  if(typeof plan==='string')throw Error(plan)
  return {plan,h:change(startHistory(p),d=>acceptFill(d,plan.pattern))}
}

describe('Advanced fill',()=>{
  it('supports Euclidean pulse spacing, reversible rotation, manual paint and randomization at fixed density',()=>{
    expect(fillCells(cycle(14,5)).flatMap((on,i)=>on?[i+1]:[])).toEqual([1,3,6,9,12])
    const e=cycle(8,3)
    expect(fillCells(e)).toEqual([true,false,true,false,false,true,false,false])
    const s=turnFill(e,-1)
    expect(fillCells(s)).toEqual([false,true,false,false,true,false,false,true])
    const painted=paintFill(s,1,false)
    expect(painted.mode).toBe('Manual')
    expect(fillCells(rollFill(painted)).filter(Boolean)).toHaveLength(2)
    expect(fillCells(turnFill(painted,0))).toEqual([true,false,false,false,false,true,false,false])
    expect(fillCells({...e,mode:'Fill every',count:2})).toEqual([true,false,true,false,true,false,true,false])
  })
  it('edits multiple channels as one undo step, preserving graph details and turning only the edited channels into loops',()=>{
    const {p,a,k,h,x}=fixture()
    const {h:history}=apply(p,[[k,turnFill(cycle(5,1),2)],[h,cycle(4,2)]])
    const next=history.current.patterns[0]!
    expect(next.rackLoop!.points).toEqual({[k]:5,[h]:4,[x]:'off'})
    expect(next.notes.find(n=>n.channel===k)).toMatchObject({start:2.25,velocity:.43,pan:-.8,id:a.notes[0]!.id})
    const score=expandedRack(history.current,a.id).patterns[0]!
    expect(score.notes.filter(n=>n.channel===x)).toHaveLength(1)
    expect(score.notes.filter(n=>n.channel===h)).toHaveLength(8)
    expect(score.notes.filter(n=>n.channel===k).map(n=>n.start)).toEqual([2.25,7.25,12.25])
    expect(travel(history,false).current).toEqual(p)
    parseProject(history.current)
  })
  it('flags replacing Piano roll notes and stretches pattern-length placements only on accept',()=>{
    const {p,a,k}=fixture()
    a.notes[0]!.length=4
    const {h,plan}=apply(p,[[k,cycle(24,9)]])
    expect(plan.overwrites.has(k)).toBe(true)
    expect(p.clips[0]!.length).toBe(16)
    expect(h.current.clips[0]!.length).toBe(24)
    expect(h.current.patterns[0]!.length).toBe(24)
    parseProject(h.current)
  })
  it('preserves dormant rack setup and prints sparse cycles without shortening their period',()=>{
    const {p,a,k,x}=fixture()
    a.length=64
    a.rackLoop={enabled:false,mode:'advanced',points:{[x]:4}}
    const {plan,h}=apply(p,[[k,cycle(24,1)]])
    expect(plan.rendered).toBe(true)
    expect(plan.pattern.rackLoop).toEqual(a.rackLoop)
    expect(plan.pattern.notes.filter(n=>n.channel===k).map(n=>n.start)).toEqual([.25,24.25,48.25])
    parseProject(h.current)
  })
  it('retains muted hits for graph recall and can disable looping on one channel',()=>{
    const {p,a,k,x}=fixture()
    p.keepSteps=true
    a.rackLoop={enabled:true,mode:'advanced',points:{[k]:8,[x]:7}}
    const original=initialFill(a.notes.filter(note=>note.channel===k),a,8)
    const {plan}=apply(p,[[k,{...paintFill(original,0,false),loop:false}]])
    expect(plan.pattern.notes.find(n=>n.channel===k)).toMatchObject({muted:true,velocity:.43})
    expect(plan.pattern.rackLoop?.points).toEqual({[k]:'off',[x]:7})
  })
  it('rejects oversized explicit repeats, unknown channels and audio clip triggers',()=>{
    const {p,a,k}=fixture()
    a.rackLoop={enabled:false,mode:'steps',points:{}}
    a.length=1_000_000
    expect(()=>apply(p,[[k,cycle(1,1)]])).toThrow(/note limit/)
    expect(()=>apply(p,[['gone',cycle(9,3)]])).toThrow(/channel/)
    p.channels[0]!.audioClip=true
    p.channels[0]!.voice='sample'
    a.notes.length=1
    expect(()=>apply(p,[[k,cycle(8,2)]])).toThrow(/audio clip/)
  })
})
