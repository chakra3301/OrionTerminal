// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { slidePoint,stepStroke } from './editorsStepCurve'
import { assignPoints } from './editorsPlacement'
import { emptyProject, type AutomationPoint } from './model'

const points:AutomationPoint[]=[{step:0,value:.3},{step:2,value:.6,shape:'curve',tension:.4},{step:5,value:1},{step:8,value:.3}]
describe('Automation clip editing modes',()=>{
  it('moves the tail as a unit and respects the adjacent point',()=>{
    const next=slidePoint(points,1,6,.8)
    expect(next.map(p=>p.step)).toEqual([0,6,9,12])
    expect(next[1]).toMatchObject({value:.8,tension:.4})
    expect(slidePoint(points,1,-100,1)[1]!.step).toBeCloseTo(1/24)
    expect(slidePoint(points,1,-100,1,1/240)[1]!.step).toBeCloseTo(1/240,9)
    expect(points[1]!.step).toBe(2)
  })
  it('extends only linked clips reaching the actual source end',()=>{
    const p=emptyProject()
    const clips=[{id:'one',track:0,start:0,length:8},{id:'two',track:1,start:0,offset:1,length:7},
      {id:'trim',track:2,start:0,length:6},{id:'own',track:3,start:0,length:8,points:[...points]}]
    p.automation=[{id:'a',target:'pan',insert:0,points,clips}]
    assignPoints(p,'a','one',slidePoint(points,1,6,.8),true)
    expect(clips.map(c=>c.length)).toEqual([12,11,6,8])
    assignPoints(p,'a','own',slidePoint(points,1,4,.9),true)
    expect(clips.map(c=>c.length)).toEqual([12,11,6,10])
  })
  it('fills all crossed cells in either direction and supports pulse lines',()=>{
    const l={step:1,value:0},r={step:6,value:1}
    const normal=stepStroke(points,.5,r,l,x=>x+1,false)!
    expect(normal.map(p=>p.step)).toEqual([0,1,2,3,4,5,6,8])
    expect(normal[2]?.value).toBeCloseTo(.2)
    const pulse=stepStroke(points,.5,l,r,x=>x+1,true)!
    expect(pulse.slice(1,6).every(p=>p.shape==='hold'&&p.value===0)).toBe(true)
    expect(pulse.at(-1)).toBe(points.at(-1))
    expect(stepStroke(points,.5,l,r,x=>x+.00001,false)).toBeUndefined()
  })
})
