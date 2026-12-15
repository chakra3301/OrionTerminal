// @vitest-environment node
import { unzipSync } from 'fflate'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { renderAudio, renderDefaults } from './bounce'
import { renderMix } from './audio'
import { demoProject } from './project'
import { mixerTracks, stemName } from './stems'

vi.mock('./audio',()=>({renderMix:vi.fn(async()=>({getChannelData:(i:number)=>Float32Array.of(.125*(i+1),0)}))}))
beforeEach(()=>vi.clearAllMocks())

describe('Render mixer selection',()=>{
  const p=demoProject(),id=p.patterns[0]!.id
  const range={start:0,end:16}
  const run=(selected?:number[],split=true)=>renderAudio(p,'song',id,range,{...renderDefaults,split},
    new AbortController().signal,()=>{},selected)
  it('taps a single active insert by number even when the output is a single WAV file',async()=>{
    const blob=await run([2,10])
    expect(blob.type).toBe('audio/wav')
    expect(await blob.slice(0,4).text()).toBe('RIFF')
    expect(vi.mocked(renderMix).mock.calls[0]?.[8]).toEqual([2])
    expect(vi.mocked(renderMix).mock.calls[0]?.[4]).toEqual(range)
  })
  it('includes only active selected stems once, keeping the original archive files',async()=>{
    const zip=await run([3,2,3,10])
    expect(zip.type).toBe('application/zip')
    expect(vi.mocked(renderMix).mock.calls[0]?.[8]).toEqual([2,3])
    const entries=unzipSync(new Uint8Array(await zip.arrayBuffer()))
    expect(Object.keys(entries)).toEqual([stemName(p,2,'wav'),stemName(p,3,'wav')])
    expect(Object.values(entries).map(v=>v[46])).toEqual([16,48])
  })
  it('rejects a silent selection and preserves the whole mix and unfiltered split render commands',async()=>{
    await expect(run([10])).rejects.toThrow(/No active/)
    expect(renderMix).not.toHaveBeenCalled()
    const master=await run(undefined,false)
    expect(master.type).toBe('audio/wav')
    expect(vi.mocked(renderMix).mock.calls[0]?.[8]).toBeUndefined()
    const stems=await run()
    expect(stems.type).toBe('application/zip')
    expect(vi.mocked(renderMix).mock.calls[1]?.[8]).toEqual(mixerTracks(p,'song',id,range))
  })
})
