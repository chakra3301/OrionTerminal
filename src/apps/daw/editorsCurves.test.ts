// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { valueAt, type Curve } from './audioPlan'
import { changed, curveTension, geometry, hitPoint, pointStep, pointValue, pointY, ramp } from './editorsCurves'

const source:Curve=[
  {step:0,value:.25,shape:'linear'},
  {step:4,value:.5,shape:'curve',tension:.6},
  {step:8,value:.8,shape:'hold'},
]
const area={px:16,x:0,width:320,height:112}

describe('Automation lanes',()=>{
  it('keeps timing ordered during drags and carries outgoing interpolation',()=>{
    const [a,b,c]=changed(source,1,{step:9,value:.2})
    expect(b?.step).toBeCloseTo(8-1/24)
    expect(b).toMatchObject({shape:'curve',tension:.6,value:.2})
    expect(a).toBe(source[0])
    expect(c).toBe(source[2])
    expect(source[1]!.step).toBe(4)
    expect(pointStep(1.8,1)).toBe(2)
    expect(pointStep(1.24,0)).toBe(1.25)
    expect(changed(source,1,{step:9},1/240)[1]!.step).toBeCloseTo(8-1/240,9)
    expect(changed(source,1,{step:-1},1/6)[1]!.step).toBeCloseTo(1/6,9)
  })
  it('draws backwards through the snapped interval and preserves the current fader baseline',()=>{
    const a={step:2,value:.7},b={step:7,value:.8}
    expect(ramp([],.42,b,a)).toEqual([{step:0,value:.42},a,b])
    expect(ramp(source,.4,b,a)).toEqual([source[0],a,b,source[2]])
    expect(ramp(source,.4,b,{...b,value:0})).toEqual([source[0],source[1],{...b,value:0},source[2]])
  })
  it('places each hollow handle on the same curve used by audio and recovers the tension',()=>{
    for(const [a,b] of [[0,1],[1,0]] as const)for(const shape of ['smooth','curve'] as const) {
      const points:Curve=[{step:4,value:a,shape,tension:.51},{step:16,value:b}]
      const {handles}=geometry(points,0,area)
      expect(handles).toHaveLength(1)
      const handle=handles[0]!
      const expected=valueAt(points,handle.x/area.px)
      expect(handle.y).toBeCloseTo(pointY(expected,area.height))
      expect(curveTension(points[0]!,points[1]!,pointValue(handle.y,area.height))).toBeCloseTo(.51,3)
    }
  })
  it('draws a hold edge and selects the nearest overlapping handle in the scrolled window',()=>{
    const points:Curve=[{step:10,value:.1,shape:'hold'},{step:14,value:.8},{step:14.1,value:.2}]
    const view={...area,x:128}
    const rendered=geometry(points,0,view)
    expect(rendered.d).toContain('L96 96L96 ')
    expect(hitPoint(points,view,97,86)).toBe(2)
    expect(hitPoint(points,view,85,86)).toBe(-1)
    expect(geometry(points,0,view,true).dots).toEqual([])
  })
  it('bounds rendering work even for 50,000 imported automation points',()=>{
    const points=Array.from({length:50000},(_,i)=>({step:i/2500,value:i%2}))
    const result=geometry(points,.4,area)
    expect(result.d.length).toBeLessThan(20000)
    expect(result.dots.length).toBeLessThan(80)
    expect(result.handles).toHaveLength(0)
  })
})
