// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { compileScore, visitWindow } from './audioPlan'
import { projectedPoints } from './automation'
import { valueAt } from './curve'
import { extractArrangement } from './editorsArrangement'
import { eventClips, eventTargets, setEventData } from './editorsEvents'
import { mergePatterns, linkPattern } from './editorsMerge'
import { clipPeriods } from './editorsSources'
import { planTime } from './editorsTime'
import { scoreOnsets, split, transform } from './editorsTimeline'
import { makePattern, type Project } from './model'
import { performanceProject } from './patternEvents'
import { parseProject } from './persistence'
import { change, newProject, startHistory, stepNote } from './project'

function phrase() {
  const p=newProject(),a=p.patterns[0]!,id=p.channels[0]!.id
  p.triggerPatterns=true
  p.chaseNotes=false
  a.length=4
  a.notes=[stepNote(id,2,62,2),stepNote(id,0,60,4),stepNote(id,1,61,3)]
  p.clips=[{id:'a',pattern:a.id,start:0,track:0,length:9,offset:1},
    {id:'b',pattern:a.id,start:12,track:1,length:2}]
  return {p,a}
}

function audible(p:Project) {
  const score=compileScore(p,'song',p.patterns[0]!.id)
  const result:number[][]=[]
  visitWindow(score,0,64,true,(_c,n,time,_elapsed,duration)=>{
    result.push([n.pitch,time,Math.round(duration*p.bpm/15*1e6)/1e6])
  })
  return result
}
const validate=(p:Project)=>parseProject(JSON.parse(JSON.stringify(p)))

describe('Single-pass Playlist patterns',()=>{
  it('plays only in-bounds note-ons, sustaining past the right trim after merge',()=>{
    const {p}=phrase()
    function merged() {
      const result=mergePatterns(p,new Set(['a','b']))
      if(typeof result==='string')throw Error(result)
      const h=change(startHistory(p),result.apply)
      expect(h.error).toBeUndefined()
      return validate(h.current)
    }
    expect(audible(p)).toEqual([[61,0,3],[62,1,2],[60,12,4],[61,13,3]])
    expect(audible(merged())).toEqual(audible(p))
    p.chaseNotes=true
    expect(audible(merged()).sort()).toEqual(audible(p).sort())
    p.triggerPatterns=false
    expect(audible(merged()).sort()).toEqual(audible(p).sort())
  })

  it('previews the correct score slice and leaves silent tails intact after split, slip and relinking',()=>{
    const {p,a}=phrase(),clip=p.clips[0]!
    const trace=scoreOnsets(a)
    expect(trace().match(/M/g)).toHaveLength(3)
    expect(trace(1).match(/M/g)).toHaveLength(2)
    expect(trace(2.1)).toBe('')
    const period=clipPeriods(p).get(a.id)!
    expect(period).toBe(0)
    expect(split(clip,6,period)[1]).toMatchObject({offset:7,length:3})
    expect(transform({...clip,start:4},-2,'left',period,0)).toMatchObject({offset:0,start:3})
    expect(transform(clip,-5,'slip',period,0)).toMatchObject({offset:6})
    expect(transform(clip,3,'slip',period,0)).toMatchObject({offset:0})
    const edit=planTime(p,{start:4,end:5},'delete')
    if(typeof edit==='string')throw Error(edit)
    edit(p)
    const tail=p.clips.find(c=>c.start===4)!
    expect(tail.offset).toBe(6)
    const source=makePattern(2,2)
    p.patterns.push(source)
    const link=linkPattern(p,new Set([tail.id]),source,false)
    if(typeof link==='string')throw Error(link)
    link.apply(p)
    expect(tail.offset).toBe(6)
    const crop=extractArrangement(p,{start:5,end:7})
    if(typeof crop==='string')throw Error(crop)
    crop(p,'End')
    expect(validate(p).clips[0]).toMatchObject({offset:7,start:0,length:2})
  })

  it('keeps dedicated audio sources periodic, including fractional sample lengths',()=>{
    const {p,a}=phrase()
    Object.assign(p.channels[0]!,{voice:'sample',audioClip:true})
    a.notes=[{...a.notes[0]!,length:3.5,start:0}]
    const period=clipPeriods(p).get(a.id)!
    expect(period).toBe(3.5)
    expect(split(p.clips[0]!,3,period)[1]).toMatchObject({offset:.5})
  })

  it('converts event clips only where the original source is active and preserves the held tail',()=>{
    const {p,a}=phrase()
    const spec=eventTargets(p,1).find(t=>t.target==='pan')!
    setEventData(p,a.id,spec,[{step:0,value:.25},{step:4,value:1}])
    p.clips.push({id:'c',pattern:a.id,start:18,track:0,length:4,offset:6})
    const view=performanceProject(p,'song')
    const before=projectedPoints(view,view.automation[0]!)
    const plan=eventClips(p,a,spec,{anchor:'clips',remove:true,tolerance:0})
    if(typeof plan==='string')throw Error(plan)
    expect(plan.count).toBe(2)
    plan.apply(p)
    const after=projectedPoints(p,p.automation[0]!)
    for(const step of [0,1,2,3,4,6,10,12,13,14,21])expect(valueAt(after,step)).toBeCloseTo(valueAt(before,step))
    expect(validate(p).patterns[0]!.events).toBeUndefined()
  })
})
