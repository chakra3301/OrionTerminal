// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { chamberBytes, effectDelayBytes, fmRoomPeak, maxDelayBytes, roomBudget, roomCost } from './fxCapacity'
import { emptyProject, makePattern, type Effect } from './model'
import { stepNote } from './project'

const make=(type:Effect['type'],params:Record<string,number>={}):Effect=>({type,params,enabled:true,mix:1,amount:.5})
describe('mixer buffer and room budget',()=>{
  it('keeps fallback reverbs charged as convolvers',()=>{
    const room=make('reverb',{native:1})
    expect(roomBudget/roomCost(room)).toBe(64)
    expect(roomBudget/roomCost(room,false)).toBe(32)
    expect(roomBudget/roomCost(make('reverb'))).toBe(32)
    expect(roomBudget/roomCost(make('convolver'))).toBe(32)
    expect(effectDelayBytes(room,48000)).toBe(chamberBytes(48000))
    expect(effectDelayBytes(make('convolver',{time:2,space:2}),48000)).toBeGreaterThan(48000*15*8)
  })
  it('counts stereo offset lines, oversampled banks and long delay compensation',()=>{
    const rate=48000
    const bank=effectDelayBytes(make('delaybank'),rate)
    expect(bank).toBeGreaterThanOrEqual(rate*4.5*8)
    expect(effectDelayBytes(make('delaybank',{bank0on:0}),rate)).toBe(0)
    expect(effectDelayBytes(make('delaybank',{bank1on:1,oversample:1}),rate)).toBeGreaterThan(3.99*bank)
    expect(effectDelayBytes(make('delay3'),rate)).toBeGreaterThan(12*8*rate)
    expect(effectDelayBytes(make('maximus'),rate)).toBeGreaterThan(28*4*rate)
    expect(effectDelayBytes(make('delay3'),rate)*44).toBeGreaterThan(maxDelayBytes)
  })
  it('reserves simultaneous FM returns, including tails across transport wrap',()=>{
    const p=emptyProject(),ids=new Map([['a',5],['b',5],['c',5]])
    p.bpm=120
    for(const [i,key] of [...ids.keys()].entries()){
      const pattern=makePattern(i+2)
      p.patterns.push(pattern)
      pattern.notes.push(stepNote(key,0))
      p.clips.push({id:key,track:1,pattern:pattern.id,start:i*80,length:16})
    }
    expect(fmRoomPeak(p,'pattern',ids)).toBe(1)
    expect(fmRoomPeak(p,'song',ids)).toBe(2)
    p.clips[1]!.start=0
    expect(fmRoomPeak(p,'song',ids)).toBe(3)
    p.clips[1]!.muted=true
    expect(fmRoomPeak(p,'song',ids)).toBe(2)
  })
})
