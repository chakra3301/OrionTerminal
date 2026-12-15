// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { compileScore, visitWindow } from './audioPlan'
import { bounceDefaults, placePrints, planBounce, printProject } from './editorsBounce'
import { mergePatterns } from './editorsMerge'
import { expandedPatterns, rackPreview, setPianoLoop } from './editorsRack'
import { clipPeriods } from './editorsSources'
import { split } from './editorsTimeline'
import type { Clip, Project } from './model'
import { parseProject } from './persistence'
import { change, newProject, startHistory, stepNote } from './project'
import { burnLoop } from './rackLoops'

function phrase() {
  const p=newProject()
  const a=p.patterns[0]!
  const id=p.channels[0]!.id
  const other=p.channels[1]!.id
  a.notes=[stepNote(id,0,60,3),stepNote(id,4,63,1),stepNote(other,1,65,1)]
  a.length=16
  p.clips=[{id:'take',pattern:a.id,start:0,track:0,length:16}]
  p.triggerPatterns=true
  p.chaseNotes=false
  setPianoLoop(p,a.id,id,4)
  return {p,a,id}
}

function events(p:Project) {
  const score=compileScore(p,'song',p.patterns[0]!.id)
  const out:number[][]=[]
  visitWindow(score,0,64,false,(_c,n,time,_elapsed,duration)=>{
    out.push([n.pitch,time,Math.round(duration*p.bpm/15*1e6)/1e6])
  })
  return out
}
const validate=(p:Project)=>parseProject(JSON.parse(JSON.stringify(p)))

describe('Piano roll and Playlist rack loops',()=>{
  it('previews repeated notes, excludes notes beyond a fixed loop and respects its per-pattern display budget',()=>{
    const {p,a}=phrase()
    const projected=expandedPatterns(p,new Set([a.id])).get(a.id)!
    expect(projected.notes.map(n=>n.start)).toEqual([0,1,4,8,12])
    expect(rackPreview(p,a,8).notes).toEqual(projected.notes)
    expect(rackPreview(p,a,1).notes.map(n=>n.start)).toEqual([0,1,4])
    expect(a.notes.map(n=>n.start)).toEqual([0,4,1])
  })
  it('keeps identical audible results after slicing and merging, without expanding the shared source',()=>{
    const {p,a}=phrase()
    const initial=events(p)
    p.clips=split(p.clips[0]!,6,clipPeriods(p).get(a.id)!) as Clip[]
    expect(events(p)).toEqual(initial)
    const merged=mergePatterns(p,new Set(p.clips.map(c=>c.id)))
    if(typeof merged==='string')throw Error(merged)
    const history=change(startHistory(p),merged.apply)
    expect(history.error).toBeUndefined()
    const out=validate(history.current)
    expect(out.patterns[0]!.notes).toHaveLength(3)
    expect(out.patterns[1]!.notes).toHaveLength(5)
    expect(out.patterns[1]!.rackLoop).toBeUndefined()
    expect(events(out)).toEqual(initial)
  })
  it('honors a play-truncated override at left cuts, including after merging into a new pattern',()=>{
    const {p}=phrase()
    p.clips=split(p.clips[0]!,6,0) as Clip[]
    p.playTruncated=true
    expect(events(p)).toContainEqual([60,6,1])
    const merged=mergePatterns(p,new Set(p.clips.map(c=>c.id)))
    if(typeof merged==='string')throw Error(merged)
    expect(events(change(startHistory(p),merged.apply).current)).toEqual(events(p))
    p.chaseNotes=true
    p.playTruncated=false
    expect(events(p)).not.toContainEqual([60,6,1])
  })
  it('prints repetitions exactly once, retaining active source loop points when muting a rendered range',()=>{
    const {p,a,id}=phrase()
    const opts={...bounceDefaults(),from:'range' as const}
    const plan=planBounce(p,new Set(['take']),opts,{start:4,end:12})
    if(typeof plan==='string')throw Error(plan)
    const print=printProject(p,plan.jobs[0]!)
    expect(events(print)).toEqual(events(p))
    const sample={sample:'data:audio/wav;base64,AAAA',filename:'print.wav',duration:1,peaks:[.1]}
    const out=validate(change(startHistory(p),d=>placePrints(d,plan,[sample])).current)
    expect(out.clips.filter(c=>c.pattern===a.id).map(c=>[c.start,c.offset,!!c.muted])).toEqual([[0,undefined,false],[4,4,true],[12,12,false]])
    expect(out.patterns[0]!.rackLoop?.points[id]).toBe(4)
    expect(out.patterns[1]!.rackLoop).toBeUndefined()
  })
  it('burns a single channel as editable notes and does not change other channels',()=>{
    const {p,a,id}=phrase()
    const burned=validate(change(startHistory(p),d=>burnLoop(d,a.id,new Set([id]))).current)
    expect(burned.patterns[0]!.rackLoop?.points[id]).toBe('off')
    expect(burned.patterns[0]!.notes.filter(n=>n.channel===id).map(n=>n.start)).toEqual([0,4,8,12])
    expect(events(burned)).toEqual(events(p))
  })
})
