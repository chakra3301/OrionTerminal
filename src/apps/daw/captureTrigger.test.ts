// @vitest-environment node
import {describe,it,expect,vi} from 'vitest'
import {inputTrigger} from './captureTrigger'
import {midiReceiver} from './midiInput'

describe('Wait for input',()=>{
  it('launches before the first note is recorded and only once across a MIDI chord',async()=>{
    const trigger=inputTrigger()
    const played:number[]=[]
    let started=false
    const start=vi.fn(async()=>{started=true;return true})
    const midi=midiReceiver(()=>({focused:true,t:{
      keyDown(_,pitch){trigger.fire();if(started)played.push(...[pitch].flat())},
      keyUp(){},
    }}))
    const promise=trigger.arm('audio',start)
    midi.receive('keys',0xb0,64,127)
    midi.receive('keys',0x90,60,0)
    expect(trigger.get()).toBe('audio')
    expect(start).not.toHaveBeenCalled()
    for(const pitch of [60,64,67])midi.receive('keys',0x90,pitch,118)
    expect(played).toEqual([60,64,67])
    expect(start).toHaveBeenCalledOnce()
    expect(trigger.get()).toBeUndefined()
    await expect(promise).resolves.toBe(true)
  })
  it('stops pending captures on cancellation, replacement and launch failure',async()=>{
    const trigger=inputTrigger()
    const change=vi.fn()
    const unsubscribe=trigger.subscribe(change)
    const start=vi.fn(async()=>true)
    const old=trigger.arm('audio',start)
    const current=trigger.arm('transport',start)
    expect(await old).toBe(false)
    expect(trigger.get()).toBe('transport')
    trigger.cancel()
    expect(await current).toBe(false)
    expect(trigger.fire()).toBe(false)
    expect(start).not.toHaveBeenCalled()
    expect(change).toHaveBeenCalledTimes(4)
    unsubscribe()
    const failure=trigger.arm('audio',()=>{throw new Error('device lost')})
    trigger.fire()
    await expect(failure).rejects.toThrow(/device lost/)
    expect(trigger.get()).toBeUndefined()
    expect(change).toHaveBeenCalledTimes(4)
  })
})
