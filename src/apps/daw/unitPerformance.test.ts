// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { nativeDeadline, nativePerformance, nativeSummary, UnitPerformance } from './unitPerformance'

describe('live native performance meters',()=>{
  it('recovers after a temporary stall and bypasses on sustained overload even if isolated blocks arrive',()=>{
    const stream={missed:0,recovering:false,limit:66}
    const late=()=>nativeDeadline(stream,false,false)
    for(let i=0;i<6;i++)expect(late()).toBeUndefined()
    expect(nativeDeadline(stream,true,false)).toBeUndefined()
    expect(stream.missed).toBe(0)
    for(let i=0;i<6;i++)late()
    expect(late()).toBe('recovering')
    expect(nativeDeadline(stream,true,false)).toBeUndefined()
    expect(stream.recovering).toBe(true)
    expect(nativeDeadline(stream,true,true)).toBe('resumed')
    expect(stream.missed).toBe(0)
    expect(stream.recovering).toBe(false)
    for(let i=0;i<7;i++)late()
    while(stream.missed<65)nativeDeadline(stream,!!(stream.missed%2),false)
    expect(nativeDeadline(stream,true,false)).toBe('overloaded')
    expect(late()).toBeUndefined()
  })
  it('tracks wall time separately from missed deadlines and releases every session',()=>{
    const fx=new UnitPerformance('fx:sample',256)
    const ch=new UnitPerformance('ch:sample',4)
    try{
      fx.record(5,960,48000)
      fx.record(15,960,48000)
      fx.late++
      ch.record(60,4800,48000)
      ch.record(NaN,0,0)
      expect(nativePerformance()).toEqual({streams:2,blocks:3,late:1,load:.6,mean:60,peak:60,bypassed:0,latency:256})
      expect(nativePerformance('fx:sample')).toEqual({streams:1,blocks:2,late:1,load:.5,mean:10,peak:15,bypassed:0,latency:256})
      expect(nativeSummary()).toContain('60% of block time')
      fx.bypassed=true
      expect(nativeSummary()).toContain('1 bypassed')
      ch.close()
      expect(nativeSummary()).toContain('1 late block')
    }finally{
      ch.close();fx.close()
    }
    expect(nativeSummary()).toBe('')
    expect(nativePerformance().streams).toBe(0)
  })
})
