// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cloneNative, enableNative, enableNativeFx, isNativePatch, nativeEnabled, nativeFxEnabled, nativeStateBytes, resetNative, sameNative, validNativeState, maxNativeState, type NativePatch } from './unitNative'
import { LiveUnit } from './unitLive'
import type { Unit } from './unit'

const id='v3:'+'e1'.repeat(32)
const prefix='d2'.repeat(32)+':'
const state=prefix+'AAB/'
const apple='61756d75646c73206170706c'
const patch:NativePatch={id,name:'Test',params:[[2,30]],state}
afterEach(resetNative)

describe('native snapshot data',()=>{
  it('requires a bounded opaque state with a class digest or matching Audio Unit identifier',()=>{
    const raw=btoa('x'.repeat(maxNativeState))
    expect(validNativeState(id,prefix+raw)).toBe(true)
    expect(nativeStateBytes(prefix+raw)).toBe(maxNativeState)
    expect(validNativeState(id,prefix+raw.replace(/=$/,'A'))).toBe(false)
    expect(validNativeState(apple,apple+':AQI=')).toBe(true)
    expect(validNativeState(apple,state)).toBe(false)
    for(const bad of [undefined,null,{},prefix,prefix+'A===',prefix+'AACA?',prefix+'='+raw,'https://example.org','test:'+raw])
      expect(validNativeState(id,bad)).toBe(false)
    expect(isNativePatch({...patch,state:prefix+'AAAA='})).toBe(false)
  })
  it('approves one state only and compares sparse parameters independently of object order',()=>{
    const copy=cloneNative(patch)
    const fx={...patch,instance:'instance-01'}
    const other=prefix+'AAAB'
    enableNative(patch)
    enableNativeFx(fx)
    expect(nativeEnabled(copy)).toBe(true)
    expect(nativeFxEnabled({...fx,state:other})).toBe(false)
    expect(nativeEnabled({...copy,state:other})).toBe(false)
    expect(nativeEnabled({...copy,state:undefined})).toBe(false)
    expect(sameNative(copy,patch)).toBe(true)
    expect(sameNative(copy,{...patch,state:other})).toBe(false)
    copy.params[0]![1]=31
    expect(sameNative(copy,patch)).toBe(false)
  })
  it('takes a snapshot after queued edits, discards unsolicited state and sends no MIDI to editor-only effects',async()=>{
    const messages:Record<string,unknown>[]=[]
    const updates=vi.fn(),fail=vi.fn()
    const host=new LiveUnit(updates,fail,async value=>{
      messages.push(value as Record<string,unknown>)
      return new TextEncoder().encode(JSON.stringify({peak:0,frames:512,state})).buffer
    })
    host.start({id,name:'F',kind:'effect'} as Unit,120,{params:[]},0)
    host.change({params:[[12,13]],midi:[[144,43,60]],capture:true})
    await vi.waitFor(()=>expect(updates).toHaveBeenCalledTimes(3))
    expect(messages[0]).toMatchObject({op:'monitor',effect:true})
    expect(messages[1]).toMatchObject({op:'live',params:[[12,13]],midi:[]})
    expect(messages[2]).toMatchObject({op:'live',capture:true})
    expect(updates.mock.calls.map(([v])=>v.state)).toEqual([undefined,undefined,state])
    expect(fail).not.toHaveBeenCalled()
    host.stop()
  })
})
