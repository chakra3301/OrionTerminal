// @vitest-environment node
import {describe,expect,it} from 'vitest'
import {makePattern} from './model'
import {stepNote} from './project'
import {cell,drawGraph,graphLevel,paintSteps,setGraph,stepHit,stepsIn} from './rackSteps'

describe('Channel rack graph',()=>{
  it('keeps velocity, offset and retrigger identities through mute and unmute',()=>{
    const pattern=makePattern(1)
    const note=stepNote('snare',1,60,1,.67)
    const shifted=setGraph('shift',[note],.2,16)
    const repetitions=setGraph('repeat',shifted,3/7,16)
    const kick=stepNote('kick',1)
    pattern.notes=[kick,...repetitions]
    expect(repetitions).toHaveLength(4)
    expect(new Set(repetitions.map(n=>n.id)).size).toBe(4)
    expect(repetitions.every(n=>n.rackStep===note.id&&stepHit(n)&&cell(n)===1)).toBe(true)
    expect(graphLevel('repeat',repetitions)).toBeCloseTo(3/7)
    expect(graphLevel('shift',repetitions)).toBeCloseTo(.2)
    expect(repetitions[3]!.start+repetitions[3]!.length).toBeCloseTo(2)
    paintSteps(pattern,'snare',[1],true,true)
    expect(repetitions.every(n=>n.muted)).toBe(true)
    expect(pattern.notes[0]!.muted).toBeUndefined()
    paintSteps(pattern,'snare',[1,1],false,true)
    expect(pattern.notes).toHaveLength(5)
    expect(repetitions.every(n=>!n.muted&&n.velocity===.67)).toBe(true)
    paintSteps(pattern,'snare',[1],true,false)
    expect(pattern.notes).toEqual([kick])
    paintSteps(pattern,'snare',[-1,0,0,16],false,false)
    expect(pattern.notes.map(n=>n.start)).toEqual([1,0])
  })
  it('retains chord intervals and the fractional final step',()=>{
    const first=[stepNote('s',8,60),stepNote('s',8,67)]
    const raised=setGraph('pitch',first,.75,8.5)
    expect(raised.map(n=>n.pitch)).toEqual([66,73])
    expect(first[0]!.pitch).toBe(60)
    const rows=setGraph('repeat',raised,1,8.5)
    expect(rows).toHaveLength(16)
    expect(rows.every(n=>n.start+n.length<=8.5)).toBe(true)
    const reset=setGraph('repeat',rows,null,8.5)
    expect(reset.map(n=>n.id)).toEqual(first.map(n=>n.id))
    expect(reset.every(n=>n.length===.5)).toBe(true)
  })
  it('handles backwards ramps, relative changes and resets across empty cells',()=>{
    const steps=stepsIn([stepNote('x',1,60,1,.25),stepNote('x',3,60,1,.6),stepNote('x',9,60,1,.9)])
    const from={step:9,value:1},to={step:1,value:0}
    const ramp=drawGraph(steps,'velocity',from,to,false,false)
    expect([...ramp]).toEqual([[9,1],[3,.25],[1,0]])
    const scale=drawGraph(steps,'velocity',to,{step:3,value:.5},false,true)
    expect([...scale.values()]).toEqual([.5,.85,1])
    expect([...drawGraph(steps,'velocity',from,to,true,false).values()]).toEqual([null,null,null])
    const reset=setGraph('velocity',steps.get(9)!,null,16)
    expect(reset[0]!.velocity).toBe(.82)
  })
})
