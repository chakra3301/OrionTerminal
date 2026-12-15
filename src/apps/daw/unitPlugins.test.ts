// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest'
import { inspectUnit, renderUnit, renderUnitKey, scanUnits, type Unit } from './unit'
import { LiveUnit } from './unitLive'
import { demoProject } from './project'

const native=vi.hoisted(()=>vi.fn())
vi.mock('@tauri-apps/api/core',()=>({invoke:native,isTauri:()=>true}))

const plugin:Unit={
  id:'v3:'+'01234567'.repeat(8),kind:'unknown',format:'VST3',name:'Fixture',version:'1',gm:false,v3:false,
}
const packet=(bytes:Uint8Array)=>JSON.parse(new TextDecoder().decode(bytes.slice(0,bytes.indexOf(0))))
const json=(data:unknown)=>new TextEncoder().encode(JSON.stringify(data)).buffer
afterEach(()=>native.mockReset())

describe('native plugin handoff',()=>{
  it('lists modules without inspecting any class or sending filesystem paths',async()=>{
    native.mockResolvedValueOnce(json({units:[plugin]}))
    const rows=await scanUnits()
    expect(rows).toEqual([plugin])
    expect(native).toHaveBeenCalledTimes(1)
    expect(packet(native.mock.calls[0]![1])).toEqual({op:'list'})
    const project=demoProject()
    await expect(renderUnit({project,channel:project.channels[0]!,pattern:project.patterns[0]!},{
      unit:rows[0]!,source:'test',pitch:60,tail:0,params:[],
    })).rejects.toThrow(/Open a plugin/)
    expect(native).toHaveBeenCalledTimes(1)
  })

  it('keeps the selected member of a multi-class plugin across every operation',async()=>{
    const unit:Unit={...plugin,kind:'instrument',classIndex:2}
    const project=demoProject()
    const patch={params:[[11,42]] as [number,number][],preset:1,fixedBlock:256}
    native.mockResolvedValueOnce(json({kind:'instrument',classes:[{id:2,name:'Synth'}],parameters:[],presets:[]}))
    native.mockResolvedValueOnce(new ArrayBuffer(44+44100*8))
    native.mockResolvedValueOnce(new ArrayBuffer(44+4000))
    native.mockResolvedValueOnce(json({peak:.1,frames:512}))
    native.mockResolvedValueOnce(new ArrayBuffer(0))
    expect((await inspectUnit(unit,1)).classes?.[0]?.name).toBe('Synth')
    await renderUnit({project,channel:project.channels[0]!,pattern:project.patterns[0]!},
      {unit,...patch,source:'test',pitch:60,tail:0})
    await renderUnitKey(patch,unit,120,64,80,500,1000,new AbortController().signal)
    const ready=vi.fn()
    const session=new LiveUnit(ready,vi.fn())
    session.start(unit,120,patch,.2)
    await vi.waitFor(()=>expect(ready).toHaveBeenCalledTimes(1))
    session.stop()
    const calls=native.mock.calls.map(([,bytes])=>packet(bytes))
    expect(calls.map(row=>row.op)).toEqual(['inspect','render','render','monitor','end'])
    for(const row of calls.slice(0,4))expect(row).toMatchObject({id:unit.id,classIndex:2,preset:1})
    for(const row of calls.slice(1,4))expect(row).toMatchObject(patch)
  })
})
