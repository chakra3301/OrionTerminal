import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { LiveNotes, type LiveHit } from './liveNotes'
import { makeChannel } from './model'
import { stepNote } from './project'
import type { ChannelFunctions } from './channelFunctions'

describe('Channel preview and MIDI key performance',()=>{
  beforeEach(()=>{vi.useFakeTimers({toFake:['setTimeout','clearTimeout','performance']})})
  afterEach(()=>vi.useRealTimers())

  function instrument(f:ChannelFunctions){
    const piano=new LiveNotes(),c=makeChannel('osc3','Keys',1)
    c.misc=f
    const heard:LiveHit[]=[],errors:unknown[]=[]
    function play(pitch:number,velocity=.75){
      const flag=new AbortController()
      piano.start(c,stepNote(c.id,0,pitch,1,velocity),90,flag.signal,{bpm:120,ppq:960},
        async hit=>{heard.push(hit)},e=>errors.push(e))
      return ()=>flag.abort()
    }
    return {piano,heard,play,errors,keys:()=>heard.map(h=>h.note.pitch)}
  }
  it('starts a keyboard chord together, continues for multiple scheduling horizons and releases cleanly',async()=>{
    const {piano,play,heard,keys,errors}=instrument({direction:1,chord:-2,arpGate:24})
    const up=[64,60,67].map(n=>play(n))
    await vi.advanceTimersByTimeAsync(3010)
    expect(keys()).toEqual(Array.from({length:25},(_,i)=>[60,64,67][i%3]))
    expect(heard[0]!.duration).toBeCloseTo(.0625)
    up.forEach(fn=>fn())
    await vi.advanceTimersByTimeAsync(3000)
    expect(heard).toHaveLength(25)
    expect(piano.size).toBe(0)
    expect(errors).toEqual([])
    expect(vi.getTimerCount()).toBe(0)
  })
  it('aborts a key immediately but lets delayed releases ring on time',async()=>{
    const {piano,heard,keys,errors,play}=instrument({feedback:6400,pitch:-400,echoes:2,delay:48})
    const off=play(72)
    await vi.advanceTimersByTimeAsync(80)
    expect(keys()).toEqual([72])
    off()
    await vi.advanceTimersByTimeAsync(80)
    expect(heard[0]!.signal.aborted).toBe(true)
    expect(keys()).toEqual([72,68])
    expect(heard[1]!.duration).toBeCloseTo(.08)
    await vi.advanceTimersByTimeAsync(120)
    expect(keys()).toEqual([72,68,64])
    piano.stop()
    expect(heard[2]!.signal.aborted).toBe(true)
    expect(errors).toEqual([])
    expect(vi.getTimerCount()).toBe(0)
  })
  it('suppresses keys outside a zone and cancels future arpeggios on transport stop',async()=>{
    const {piano,play,keys,errors}=instrument({direction:1,chord:1,low:58,high:74,shift:1024})
    play(40);play(60);play(76)
    await vi.advanceTimersByTimeAsync(75)
    expect(keys()).toEqual([])
    await vi.advanceTimersByTimeAsync(450)
    expect(keys()).toEqual([60,64,67,60])
    piano.stop()
    await vi.advanceTimersByTimeAsync(1200)
    expect(keys()).toHaveLength(4)
    expect(errors).toEqual([])
  })
  it('resumes the older live note in mono mode with glide',async()=>{
    const {piano,play,heard,keys}=instrument({mono:true,slide:820})
    const up=play(60)
    await vi.advanceTimersByTimeAsync(150)
    const up2=play(67)
    await vi.advanceTimersByTimeAsync(125)
    up2()
    await vi.advanceTimersByTimeAsync(125)
    expect(keys()).toEqual([60,67,60])
    expect(heard[1]!.motion?.points[0]!.cents).toEqual(-700)
    expect(heard[2]!.motion?.points[0]!.cents).toBeCloseTo(700)
    up()
    await vi.advanceTimersByTimeAsync(125)
    expect(piano.size).toBe(0)
  })
})
