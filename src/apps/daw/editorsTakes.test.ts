// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { clipGainAt } from './audioPlan'
import { overlapPairs, overlapPlan, removeFades } from './editorsFades'
import { arrangeTakes, compPlan, detachTakes, selectedTakes, takeGroups } from './editorsTakes'
import { duplicateItems } from './editorsSelection'
import { audioSources } from './editorsSources'
import { endOf, updateItems } from './editorsTimeline'
import { makePattern, type Clip, type Project } from './model'
import { parseProject } from './persistence'
import { addChannel, change, newProject, startHistory, stepNote } from './project'

function fixture() {
  const p=newProject()
  p.bpm=120
  const clips:Clip[]=[]
  for(let i=0;i<3;i++) {
    const s=addChannel(p,'sample','Loop '+(i+1))
    s.audioClip=true
    const a=makePattern(i+1,32)
    a.notes.push(stepNote(s.id,0,60,32,1))
    p.patterns.push(a)
    clips.push({id:String(i),start:16,pattern:a.id,length:32,track:i})
  }
  p.clips=clips
  return {p,clips,first:clips[0]!,second:clips[1]!,last:clips[2]!}
}

function apply(p:Project,c:Clip,start:number,end:number,fade?:number) {
  const result=compPlan(p,c,{start,end},fade)
  if(typeof result==='string')throw new Error(result)
  result.apply(p)
  return result.next
}

describe('Take folders and comping',()=>{
  it('defaults to the latest complete take, preserving a short final pass and reserved rows',()=>{
    const {p,clips,second,last}=fixture()
    last.length=7
    p.tracks={0:{name:'Vox',color:'#ac8722',mode:'audio',insert:1},2:{name:'Piano',color:'#eeffcc'}}
    const print=arrangeTakes(p,clips)!
    expect(print).toMatchObject({takeLane:0,muted:false,pattern:second.pattern,start:16,track:0,length:32})
    expect(p.clips.slice(0,3).map(c=>[c.track,c.takeLane,c.muted])).toEqual([[1,1,true],[3,2,true],[4,3,true]])
    expect(p.tracks[0]!.mode).toBe('audio')
    expect(p.tracks[2]!.name).toBe('Piano')
    expect(takeGroups(p.clips).get(print.take!)?.map(c=>c.takeLane)).toEqual([0,1,2,3])
    const saved=parseProject(JSON.parse(JSON.stringify(p)))
    expect(saved.clips).toEqual(p.clips)
  })
  it('recovers edit boundaries after automatic fades, maintaining source offsets without tiny fragments',()=>{
    const {p,clips,first,second,last}=fixture()
    arrangeTakes(p,clips)
    const a=apply(p,first,24,40)
    expect(a.map(c=>[c.start,c.offset??0])).toEqual([[16,0],[24,8],[40,24]])
    expect(a[0]?.fadeOut).toBeCloseTo(.096)
    expect(a[1]?.fadeIn).toBe(a[0]?.fadeOut)
    for(let t=24;t<24.097;t+=.01)
      expect(clipGainAt(a[0]!,t)+clipGainAt(a[1]!,t)).toBeCloseTo(1)
    const b=apply(p,second,32,40)
    expect(b.map(c=>[c.start,c.pattern])).toEqual([[16,last.pattern],[24,first.pattern],[32,second.pattern],[40,last.pattern]])
    const c=apply(p,second,32,40,0)
    expect(c.map(n=>n.length)).toEqual([8,8,8,8])
    const d=apply(p,last,24,40)
    expect(d).toHaveLength(1)
    expect(d[0]).toMatchObject({length:32,pattern:last.pattern})
    expect(d[0]?.fadeOut).toBeUndefined()
    expect(p.clips).toHaveLength(4)
    expect(p.clips.slice(0,3).every(n=>n.muted)).toBe(true)
    expect(new Set(p.clips.map(c=>c.id)).size).toBe(4)
  })
  it('preserves a source trim, external gain and fades while never extending a short take past its end',()=>{
    const {p,clips,first,last}=fixture()
    Object.assign(first,{length:6,offset:3,gain:.62})
    Object.assign(last,{fadeOut:1,fadeIn:.5})
    arrangeTakes(p,clips)
    const comp=apply(p,first,18,25)
    expect(comp[0]?.fadeIn).toBe(.5)
    expect(comp[1]).toMatchObject({offset:5,gain:.62,start:18,length:4})
    expect(comp[1]?.fadeOut).toBeUndefined()
    expect(comp[2]).toMatchObject({start:22,offset:6,fadeOut:1})
    expect(typeof compPlan(p,first,{start:30,end:31})).toBe('string')
    expect(first).toMatchObject({gain:.62,offset:3,length:6})
  })
  it('keeps a complete duplicate independent, supports release, and undoes stacking in one step',()=>{
    const {p,clips}=fixture()
    const batch=selectedTakes(p.clips,new Set(clips.map(c=>c.id)),audioSources(p))
    expect(batch).toEqual(clips)
    const h=change(startHistory(p),d=>{arrangeTakes(d,d.clips.slice())})
    const before=h.past[0]!,after=h.current
    expect(before.clips.every(c=>!c.muted&&!c.take)).toBe(true)
    const next=duplicateItems(after.clips,32) as Clip[]
    expect(new Set(next.map(c=>c.take)).size).toBe(1)
    expect(next[0]?.take).not.toBe(after.clips[0]?.take)
    expect((duplicateItems([after.clips[0]!])[0] as Clip).takeLane).toBeUndefined()
    detachTakes(after,after.clips[0]!.take!)
    expect(after.clips.every(c=>!c.take&&c.takeLane===undefined)).toBe(true)
    expect(after.clips.filter(c=>!c.muted)).toHaveLength(1)
  })
})

describe('Audio clip crossfades',()=>{
  it('links both edges on move, follows length edits and removes generated edges on separation',()=>{
    const {p,first,second}=fixture()
    p.autoCrossfade=true
    const moved={...second,start:44,track:first.track}
    updateItems(p,null,[moved])
    expect(p.clips.find(c=>c.id===first.id)).toMatchObject({fadeOut:4,autoOut:true})
    expect(p.clips.at(-1)).toMatchObject({fadeIn:4,autoIn:true})
    expect(moved.fadeIn).toBeUndefined()
    updateItems(p,null,[{...moved,start:45}])
    expect(p.clips.at(-1)?.fadeIn).toBe(3)
    updateItems(p,null,[],new Set([first.id]))
    expect(p.clips.at(-1)?.fadeIn).toBeUndefined()
    expect(p.clips.at(-1)?.autoIn).toBeUndefined()
  })
  it('honors a manual edge unless explicitly instructed and excludes unrelated tracks',()=>{
    const {p,first,second,last}=fixture()
    p.autoCrossfade=true
    first.fadeOut=1
    const moved={...second,start:44,track:first.track}
    updateItems(p,null,[moved])
    expect(p.clips.at(-1)?.fadeIn).toBeUndefined()
    const audio=audioSources(p)
    expect(overlapPlan(p.clips,audio,new Set([last.id])).count).toBe(0)
    const plan=overlapPlan(p.clips,audio,new Set([second.id]))
    expect(plan.count).toBe(1)
    plan.apply(p)
    expect(p.clips[0]?.fadeOut).toBe(4)
    expect(removeFades(p.clips).size).toBe(2)
  })
  it('avoids coincident, nested, triple and adjacent overlaps',()=>{
    const {first}=fixture()
    const clip=(start:number,length=8)=>({...first,start,length})
    expect(overlapPairs([clip(0),clip(0)])).toHaveLength(0)
    expect(overlapPairs([clip(0),clip(1,3)])).toHaveLength(0)
    expect(overlapPairs([clip(0),clip(2),clip(4)])).toHaveLength(0)
    expect(overlapPairs([clip(0),clip(endOf(clip(0)))])).toHaveLength(0)
    expect(overlapPairs([clip(0),clip(6),clip(12)])).toHaveLength(2)
  })
})
