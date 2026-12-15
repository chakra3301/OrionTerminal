import { describe, expect, it, vi } from 'vitest'
import { midiReceiver } from './midiInput'

function receiver() {
  const state={focused:true,live:false,t:{keyDown:vi.fn(),keyUp:vi.fn()},control:vi.fn(),wheel:vi.fn(),unit:()=>false}
  return {...midiReceiver(()=>state),state}
}

describe('controller input',()=>{
  it('handles 14-bit pitch, exact asymmetric endpoints, and disconnects one port independently',()=>{
    const {state,receive,release}=receiver()
    receive('p',0xe1,0,0)
    receive('p',0xe1,1,64)
    receive('p',0xe1,127,127)
    receive('p2',0xe2,0,96)
    release('midi:p:')
    expect(state.wheel.mock.calls).toEqual([
      ['midi:p:1:',-1],['midi:p:1:',1/8191],['midi:p:1:',1],['midi:p2:2:',4096/8191],['midi:p:1:',0],
    ])
    receive('p2',0xb2,121,0)
    release()
    expect(state.wheel).toHaveBeenCalledTimes(6)
    expect(state.wheel).toHaveBeenLastCalledWith('midi:p2:2:',0)
    expect(state.control).not.toHaveBeenCalled()
  })
  it('scopes sustain to each device and channel, preserves genuine releases and rejects corrupt bytes',()=>{
    const {state,receive,release}=receiver()
    for(const c of [1,2])receive('a',0x90+c,60,100)
    receive('a',0xb1,64,127)
    receive('a',0x91,60,0)
    receive('a',0x82,60,65)
    receive('a',0x91,69,128)
    receive('a',0xe1,-1,0)
    expect(state.t.keyDown).toHaveBeenCalledTimes(2)
    expect(state.t.keyUp.mock.calls).toEqual([['midi:a:2:60']])
    receive('b',0xb1,64,0)
    receive('a',0xb1,11,64)
    expect(state.control.mock.calls).toEqual([[1,11,64/127]])
    expect(state.t.keyUp).toHaveBeenCalledTimes(1)
    receive('a',0xb1,64,0)
    state.focused=false
    receive('a',0xb1,11,78)
    receive('a',0xe1,127,127)
    receive('a',0x91,60,127)
    release()
    expect(state.t.keyDown).toHaveBeenCalledTimes(2)
    expect(state.t.keyUp).toHaveBeenLastCalledWith('midi:a:1:60')
    expect(state.wheel).not.toHaveBeenCalled()
    expect(state.control).toHaveBeenCalledTimes(1)
  })
  it('hands held keys and the pitch wheel off to the live instrument and resets its controllers',()=>{
    const {state,receive,release}=receiver()
    const sent:number[][]=[]
    const monitor=(evt:Event)=>sent.push((evt as CustomEvent).detail)
    window.addEventListener('orion-daw-unit-midi',monitor)
    try {
      receive('a',0x93,60,40)
      receive('a',0xe3,127,127)
      state.unit=()=>true
      receive('a',0x93,65,70)
      receive('a',0xe3,35,84)
      release()
      expect(state.t.keyUp.mock.calls).toEqual([['midi:a:3:60']])
      expect(state.wheel.mock.calls).toEqual([['midi:a:3:',1],['midi:a:3:',0]])
      expect(sent).toEqual([[0x93,65,70],[0xe3,35,84],[0xb3,64,0],[0xb3,123,0],[0xe3,0,64]])
    } finally {window.removeEventListener('orion-daw-unit-midi',monitor)}
  })
})
