// @vitest-environment node
import { projectedPoints } from './automation'
import { valueAt } from './curve'
import { parseProject } from './persistence'
import { expect, it } from 'vitest'
import { arrangementName, copiedLanes, pasteArrangement, extractArrangement } from './editorsArrangement'
import { placeAutomation, playlistItems } from './editorsPlacement'
import { duplicateItems } from './editorsSelection'
import { change, createArrangement, demoProject, startHistory, travel } from './project'

const target={insert:0,target:'volume'} as const
it('builds a distinct arrangement name from a numbered clone',()=>{
  expect(arrangementName(['Arrangement','Arrangement #2'])).toBe('Arrangement #3')
  expect(arrangementName(['Verse','Verse #2','Verse #3'],'Verse #2')).toBe('Verse #4')
  expect(arrangementName([],'a'.repeat(160)).length).toBeLessThanOrEqual(160)
})

it('pastes selected clips across arrangements with shared patterns and isolated curves in one edit',()=>{
  const project=demoProject()
  placeAutomation(project,target)
  const items=playlistItems(project)
  const saved=copiedLanes(project,items)
  const next=duplicateItems(items,8)
  const empty=change(startHistory(project),d=>{createArrangement(d,'Short mix')})
  const plan=pasteArrangement(empty.current,next,saved)
  if(typeof plan==='string')throw Error(plan)
  const pasted=change(empty,plan)
  const p=pasted.current
  expect(p.patterns).toEqual(project.patterns)
  expect(p.clips[0]!.pattern).toBe(project.clips[0]!.pattern)
  expect(p.clips[0]!.id).not.toBe(project.clips[0]!.id)
  expect(p.clips[0]!.start).toBe(project.clips[0]!.start+8)
  expect(p.automation[0]!.points).toEqual(project.automation[0]!.points)
  expect(p.automation[0]!.points[0]).not.toBe(project.automation[0]!.points[0])
  expect(p.automation[0]!.id).not.toBe(project.automation[0]!.id)
  expect(p.automation[0]!.clips![0]!.start).toBe(8)
  expect(p.alternates![0]!.clips).toEqual(project.clips)
  expect(playlistItems(travel(pasted,false).current)).toEqual([])
})

it('keeps existing automation and makes the pasted curve unique on a shared destination',()=>{
  const p=demoProject()
  placeAutomation(p,target)
  const items=playlistItems(p).filter(c=>'source' in c)
  const saved=copiedLanes(p,items)
  const next=duplicateItems(items,32)
  createArrangement(p,'Alternative',true)
  const other=p.automation[0]!
  other.points[0]!.value=.123
  const plan=pasteArrangement(p,next,saved)
  if(typeof plan==='string')throw Error(plan)
  plan(p)
  expect(p.automation).toHaveLength(1)
  expect(other.points[0]!.value).toBe(.123)
  expect(other.clips![1]!.points).toEqual(p.alternates![0]!.automation[0]!.points)
  delete other.clips
  expect(pasteArrangement(p,next,saved)).toMatch(/continuous/)
})

it('extracts a time range to an independent arrangement, keeping trims, curves, holds and shared pattern markers',()=>{
  const p=demoProject()
  const clip=p.clips[0]!
  p.clips=[{...clip,start:4,length:16}]
  p.markers=[{id:'bar',step:10,name:'Chorus',color:'#ffaaaa'},
    {id:'pat',step:2,name:'Accent',pattern:clip.pattern,color:'#ffdabb'}]
  p.automation=[
    {id:'a',insert:1,target:'volume',points:[{step:0,value:.1,shape:'curve',tension:.4},{step:20,value:.9}]},
    {id:'b',insert:2,target:'volume',points:[{step:0,value:.6},{step:2,value:.8}],
      clips:[{id:'last',track:2,start:2,length:2},{id:'next',track:2,start:10,length:2}]},
  ]
  const extract=extractArrangement(p,{start:8,end:16})
  if(typeof extract==='string')throw new Error(extract)
  const out=change(startHistory(p),d=>extract(d,'Verse')).current
  parseProject(JSON.parse(JSON.stringify(out)))
  expect(out.alternates![0]!.clips).toEqual(p.clips)
  expect(out.clips[0]).toMatchObject({start:0,offset:4,length:8,pattern:clip.pattern})
  expect(out.markers!.map(m=>m.step)).toEqual([2,2])
  for(const i of [0,1]) {
    const before=projectedPoints(p,p.automation[i]!),after=projectedPoints(out,out.automation[i]!)
    for(let s=0;s<8;s+=.125)expect(valueAt(after,s)).toBeCloseTo(valueAt(before,s+8),6)
  }
})
