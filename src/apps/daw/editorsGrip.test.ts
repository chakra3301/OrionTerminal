// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { cycleArticulation, jointResize, neighborGlue } from './editorsGrip'
import type { Note } from './model'
const low:Note={id:'A',start:2,length:3,channel:'lead',pitch:60,velocity:.55}
const high={...low,id:'B',pitch:67}
const tail={...low,id:'C',start:5,length:1}
const rows=[low,high,tail,{...low,id:'D',channel:'bass'},{...low,id:'E',color:2},{...low,id:'F',slide:true}]
describe('Piano roll mouse gestures',()=>{
  it('shares chord duration and carries a split boundary on a matching voice',()=>{
    const resize=jointResize(rows,low,'right')!
    const moved=resize(.5)
    expect(moved.map(x=>[x.id,x.start,x.length])).toEqual([['A',2,3.5],['B',2,3.5],['C',5.5,.5]])
    expect(rows[0]!.length).toEqual(3)
    expect(resize(4)[2]!.length).toBeCloseTo(1/24)
    expect(resize(-4)[1]!.length).toBeCloseTo(1/24)
    expect(jointResize(rows,low,'right',1/240)!(4)[2]!.length).toBeCloseTo(1/240)
    expect(jointResize(rows,low,'right',1/6)!(-4)[0]!.length).toBeCloseTo(1/6)
    expect(jointResize(rows,tail,'left')!(-.25).map(n=>n.length)).toEqual([2.75,1.25])
  })
  it('glues only touching notes of the same voice from either edge',()=>{
    const result=neighborGlue(rows,low,'right')
    expect(result).toEqual({note:{...low,length:4},remove:new Set(['C'])})
    expect(neighborGlue(rows,tail,'left')).toEqual(result)
    expect(neighborGlue(rows,high,'right')).toBeUndefined()
    expect(neighborGlue([{...tail,fine:10}],low,'right')).toBeUndefined()
  })
  it('cycles normal, slide and portamento without combining the flags',()=>{
    const slide=cycleArticulation([low]),port=cycleArticulation(slide)
    expect(slide[0]).toMatchObject({slide:true,portamento:undefined})
    expect(port[0]).toMatchObject({slide:undefined,portamento:true})
    expect(cycleArticulation(port)[0]).toEqual(low)
  })
})
