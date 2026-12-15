// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'
import type { Parameter, Unit } from './unit'
import { LiveUnit, liveChanges, mergeLiveEdits, midiMessage, monitorKey } from './unitLive'

const dls:Unit={kind:'instrument',name:'Synth',id:'61756d75646c73206170706c',version:'1',gm:true,v3:false}
const response=()=>new TextEncoder().encode(JSON.stringify({frames:512,peak:.32})).buffer as ArrayBuffer

describe('live Audio Unit control protocol',()=>{
  it('yields modified, composing and text input keys to the host and editor',()=>{
    const event={code:'KeyA'}
    expect(monitorKey(event as KeyboardEvent)).toBe(0)
    expect(monitorKey({code:'KeyP'} as KeyboardEvent)).toBe(15)
    for(const flag of [{metaKey:true},{altKey:true},{ctrlKey:true},{isComposing:true},
      {code:'Space'},{code:'KeyQ'},{target:{closest:()=>true}}])
      expect(monitorKey({...event,...flag} as unknown as KeyboardEvent)).toBe(-1)
  })
  it('keeps only valid mirrored editor changes and drops overrides restored to factory values',()=>{
    const rows=[{id:1,min:0,max:1,value:.5},{id:2,min:0,max:1,value:0,integer:true}] as Parameter[]
    const next=mergeLiveEdits({params:[[1,.2]]},[[1,.5],[2,.92],[9,1],[1,-1],[1,NaN]],rows)
    expect(next.params).toEqual([[2,1]])
    expect(mergeLiveEdits(next,[[2,1]],rows)).toBe(next)
  })
  it('accepts channel voice messages and rejects truncated or out of range events',()=>{
    expect(midiMessage([144,60,100])).toEqual([144,60,100])
    expect(midiMessage(new Uint8Array([0xc0,13]))).toEqual([192,13,0])
    expect(midiMessage([0xdf,23])).toEqual([223,23,0])
    for(const bad of [null,{},[144],[144,60],[128,64,129],[176,-1,4],[240,0,0],[145,12.4,71],[255,0,0]])
      expect(midiMessage(bad)).toBeUndefined()
  })

  it('restores controls to their initial values when an override disappears',()=>{
    const defaults=[{id:10,value:2},{id:11,value:-3},{id:12,value:15}] as Parameter[]
    const before={program:0,params:[[10,3],[11,-8]] as [number,number][]}
    const after={program:1,params:[[11,-8],[12,1]] as [number,number][]}
    expect(liveChanges(before,after,defaults)).toEqual({program:1,params:[[10,2],[12,1]]})
    expect(liveChanges(after,after,defaults)).toEqual({})
  })

  it('batches pending knob edits while retaining ordered note-on and note-off',async()=>{
    const packets:unknown[]=[]
    let unblock!:()=>void
    const command=vi.fn(async (packet:unknown)=>{
      packets.push(packet)
      if(packets.length===1)await new Promise<void>(ready=>{unblock=ready})
      return response()
    })
    const state=vi.fn(),error=vi.fn(),session=new LiveUnit(state,error,command)
    session.start(dls,125,{params:[]},.4)
    session.change({midi:[[144,64,81]],params:[[1,3]],volume:.5})
    session.change({midi:[[128,64,0]],params:[[1,4]],volume:.7})
    expect(command).toHaveBeenCalledTimes(1)
    unblock()
    await vi.waitFor(()=>expect(state).toHaveBeenCalledTimes(2))
    expect(packets[1]).toMatchObject({op:'live',midi:[[144,64,81],[128,64,0]],params:[[1,4]],volume:.7})
    session.stop()
    session.stop()
    session.change()
    expect(command).toHaveBeenCalledTimes(3)
    expect(packets[2]).toMatchObject({op:'end',job:(packets[0] as {job:number}).job})
    expect(error).not.toHaveBeenCalled()
  })

  it('discards late replies after shutdown and reports a failed monitor only once',async()=>{
    const state=vi.fn(),error=vi.fn()
    const first=new LiveUnit(state,error,async()=>response())
    first.start(dls,120,{params:[]},0)
    first.stop()
    await Promise.resolve()
    expect(state).not.toHaveBeenCalled()
    const command=vi.fn(async()=>{throw new Error('worker exited')})
    const second=new LiveUnit(state,error,command)
    second.start(dls,120,{params:[]},0)
    await Promise.resolve()
    second.change()
    expect(error).toHaveBeenCalledTimes(1)
    expect(command).toHaveBeenCalledTimes(2)
  })
})
