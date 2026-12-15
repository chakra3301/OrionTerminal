// @vitest-environment node
import { expect, it } from 'vitest'
import { newProject, change, startHistory, travel } from './project'
import { parseProject } from './persistence'
import { valueAt, type Curve } from './curve'
import { changeMixer, projectedPoints } from './automation'
import { defaultRecording as options, ensurePunch, eventTime, patternPunch, punchPoint, recordedStart } from './recordControls'
import { performanceProject } from './patternEvents'

const volume={insert:1,target:'volume'} as const

it('punches once into a moving curve, holding the untouched lead and retaining future points',()=>{
  const points:Curve=[{step:0,value:.6,shape:'curve',tension:.4},{step:6,value:.1},{step:10,value:.9}]
  const before=valueAt(points,2)
  punchPoint(points,4,.8,options)
  expect(valueAt(points,2)).toBeCloseTo(before,8)
  expect(valueAt(points,4)).toBe(.8)
  punchPoint(points,4,.5,options,4)
  expect(points.map(p=>p.step)).toEqual([0,4,4,6,10])
  expect(valueAt(points,4)).toBe(.5)
  punchPoint(points,7,.7,options,4)
  expect(points.map(p=>p.step)).toEqual([0,4,4,7,10])
  expect(valueAt(points,5.5)).toBeCloseTo(.6,8)
  expect(points.at(-1)).toEqual({step:10,value:.9})
})

it('can blend points or hold values and never removes unrelated data across a backwards seek',()=>{
  const points:Curve=[{step:0,value:.2},{step:5,value:.9},{step:15,value:.4}]
  const hold={...options,replace:false,stepped:true}
  punchPoint(points,3,.7,hold)
  punchPoint(points,7,.1,hold,3)
  expect(valueAt(points,4.8)).toBe(.7)
  expect(valueAt(points,5)).toBe(.9)
  expect(valueAt(points,14)).toBe(.1)
  punchPoint(points,2,.15,options,7)
  expect(valueAt(points,5)).toBe(.9)
  expect(points.at(-1)!.step).toBe(15)
})

it('honors project timebase or main snap and keeps changes undoable as one take',()=>{
  const p=newProject()
  p.ppq=384
  expect(eventTime(p,1.01,false,1)).toBeCloseTo(1+1/96)
  expect(eventTime(p,1.22,true,.5)).toBe(1)
  const h=change(startHistory(p),d=>changeMixer(d,volume,.5,3,undefined,{options}),'fader')
  const next=change(h,d=>changeMixer(d,volume,1.25,4,undefined,{options,previous:3}),'fader')
  const lane=next.current.automation[0]!
  expect(valueAt(lane.points,2.9)).toBe(.8)
  expect(valueAt(lane.points,3)).toBe(.4)
  expect(valueAt(lane.points,3.5)).toBeCloseTo(.7)
  expect(travel(next,false).current).toBe(p)
  expect(parseProject(next.current)).toBe(next.current)
})

it('records into cropped or looped pattern clips and creates a single new clip on a free audible lane',()=>{
  const p=newProject(),pat=p.patterns[0]!
  pat.length=16
  p.mutedTracks=[0]
  p.clips=[{id:'quiet',track:0,start:0,length:32,pattern:pat.id},
    {id:'slice',track:1,start:2,length:40,offset:5,pattern:pat.id}]
  expect(patternPunch(p,pat,4)!.step).toBe(7)
  p.triggerPatterns=false
  expect(patternPunch(p,pat,18)!.step).toBe(5)
  p.triggerPatterns=true
  const punch=patternPunch(p,pat,18)!
  expect(punch.step).toBe(2)
  expect(punch.create).toMatchObject({track:2,start:16})
  ensurePunch(p,punch.create!)
  ensurePunch(p,punch.create!)
  expect(p.clips).toHaveLength(3)
  changeMixer(p,volume,.75,punch.step,pat.id,{options})
  expect(p.automation).toHaveLength(0)
  expect(pat.events![0]!.points.map(n=>n.step)).toEqual([0,2,2])
  const view=performanceProject(p,'song')
  const pts=projectedPoints(view,view.automation[0]!)
  expect(valueAt(pts,17.9)).toBe(.8)
  expect(valueAt(pts,18)).toBeCloseTo(.6)
  expect(parseProject(p)).toBe(p)
})

it('preserves placement boundaries and uses the project bar length for gap recording',()=>{
  const p=newProject()
  p.signature={numerator:3,denominator:4}
  const points:Curve=[{step:0,value:0},{step:2,value:.1},{step:8,value:.8}]
  p.automation=[{id:'lane',...volume,points,clips:[{id:'a',start:0,length:8,track:1},{id:'b',start:8,length:8,track:2}]}]
  changeMixer(p,volume,.9,11,undefined,{options,previous:1})
  expect(valueAt(points,2)).toBe(.1)
  changeMixer(p,volume,.1,20,undefined,{options,previous:11})
  const last=p.automation[0]!.clips!.at(-1)!
  expect(last.start).toBe(20)
  expect(last.length).toBe(12)
  expect(last.points).toHaveLength(1)
})

it('keeps quantized takes inside the active range, cropped placement and current loop pass',()=>{
  expect(recordedStart(15.97,1,undefined,16,0)).toBe(15)
  expect(recordedStart(4.12,1,{start:4.1,end:8},16,0)).toBe(4.1)
  expect(recordedStart(47.9,1,undefined,16,-32)).toBe(47)
  expect(recordedStart(5.9,2,undefined,16,3,{start:3,length:3})).toBe(4)
  expect(recordedStart(3.5,1,undefined,16,3,{start:3.25,length:.55})).toBe(3.25)
  expect(recordedStart(7.99,1/3,undefined,8,0)).toBeCloseTo(7+2/3)
})
