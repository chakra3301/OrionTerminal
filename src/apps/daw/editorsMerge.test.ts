// @vitest-environment node
import { describe,expect,it } from 'vitest'
import { mergeAutomation, mergePatterns, linkPattern } from './editorsMerge'
import { projectedPoints } from './automation'
import { valueAt } from './curve'
import { parseProject } from './persistence'
import { change, newProject, startHistory, stepNote } from './project'
import type { Project } from './model'

function score() {
  const p=newProject()
  const a=p.patterns[0]!
  a.length=4
  const c=p.channels[0]!.id
  a.notes=[{...stepNote(c,0,60,2),group:'input',color:2,rackStep:'kick'},
    {...stepNote(c,1,65,1),slide:true,group:'input',color:2},stepNote(c,3,67,2)]
  p.clips=[{id:'a',pattern:a.id,start:4,track:0,length:6,offset:1},
    {id:'b',pattern:a.id,start:10,track:1,length:4}]
  return p
}
function apply(p:Project,plan:ReturnType<typeof mergePatterns>) {
  if(typeof plan==='string')throw new Error(plan)
  const next=change(startHistory(p),plan.apply)
  expect(next.error).toBeUndefined()
  return parseProject(JSON.parse(JSON.stringify(next.current)))
}
const both=new Set(['a','b'])

describe('Merge pattern clips',()=>{
  it('expands visible repetitions and trimmed sustains without mutating the shared source',()=>{
    const p=score()
    const merged=apply(p,mergePatterns(p,both))
    const a=merged.patterns[1]!
    expect(a.length).toBe(10)
    expect(merged.clips).toHaveLength(1)
    expect(merged.clips[0]).toMatchObject({track:0,start:4,length:10,pattern:a.id})
    expect(a.notes.map(n=>[n.start,n.pitch,n.length])).toEqual([
      [0,60,1],[0,65,1],[2,67,2],[3,60,2],[4,65,1],[6,60,2],[7,65,1],[9,67,1],
    ])
    expect(a.notes[0]!.group).toBe(a.notes[1]!.group)
    expect(a.notes[0]!.group).not.toBe(a.notes[3]!.group)
    expect(a.notes[0]!.rackStep).toBeUndefined()
    expect(a.notes[1]).toMatchObject({slide:true,color:2})
    expect(merged.patterns[0]).toEqual(p.patterns[0])
  })
  it('uses a linked instance for each matching phrase and preserves unrelated clips',()=>{
    const p=score()
    p.clips.push(...p.clips.map(c=>({...c,id:c.id+'2',start:c.start+16,track:c.track+2})))
    p.clips.push({...p.clips[0]!,id:'other',start:38})
    const merged=apply(p,mergePatterns(p,both,true))
    expect(merged.patterns).toHaveLength(2)
    expect(merged.clips.map(c=>c.start)).toEqual([38,4,20])
    expect(merged.clips.slice(1).every(c=>c.pattern===merged.patterns[1]!.id)).toBe(true)
    const ids=new Set(merged.clips.slice(1).map(c=>c.id))
    const linked=apply(merged,linkPattern(merged,ids,merged.patterns[0]!,true))
    expect(linked.clips.slice(1).every(c=>c.pattern===linked.patterns[2]!.id)).toBe(true)
  })
  it('renders volume envelopes via audio and protects against unbounded repetition',()=>{
    const p=score()
    p.clips[0]!.fadeIn=2
    expect(mergePatterns(p,both)).toBe('audio')
    p.clips[0]!.fadeIn=0
    p.patterns[0]!.length=.1
    p.clips[0]!.length=50_000
    expect(mergePatterns(p,both)).toMatch(/many repeated/)
  })
  it('joins independent automation segments while preserving jumps, gaps and later copies',()=>{
    const p=score()
    const lane=p.automation[0]={id:'master',target:'volume',insert:0,
      points:[{step:0,value:.1,shape:'curve',tension:-.2},{step:4,value:.9}],
      clips:[{id:'l',track:0,start:4,length:4},{id:'m',track:1,start:10,length:2,offset:1},
        {id:'n',track:2,start:14,length:4}]}
    const ids=new Set(['l','m'])
    const out=apply(p,mergeAutomation(p,ids))
    const before=projectedPoints(p,lane),after=projectedPoints(out,out.automation[0]!)
    expect(out.automation[0]!.clips).toHaveLength(2)
    expect(out.automation[0]!.points).toEqual(lane.points)
    for(let step=0;step<=20;step+=.125)expect(valueAt(after,step)).toBeCloseTo(valueAt(before,step),8)
  })
})
