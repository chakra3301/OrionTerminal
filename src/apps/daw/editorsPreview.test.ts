// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest'
import { DawAudio } from './audio'
import { compileScore } from './audioPlan'
import { emptyProject, makeChannel } from './model'

const hardware=vi.hoisted(()=>({
  midiOutWindow:vi.fn(),midiOutClose:vi.fn(),midiOutUpdate:vi.fn(),midiOutStop:vi.fn(),previewMidiOut:vi.fn(),
}))
vi.mock('./midiOut',()=>hardware)

afterEach(()=>{vi.unstubAllGlobals();vi.clearAllMocks()})

describe('editor preview transports',()=>{
  it.each([false,true])('keeps external MIDI isolated while scheduling internal effects (externalMidi=%s)',async externalMidi=>{
    vi.stubGlobal('window',{clearTimeout:vi.fn(),setTimeout:vi.fn(),clearInterval:vi.fn()})
    const audio=externalMidi?new DawAudio():new DawAudio({externalMidi:false})
    const p=emptyProject(),a=p.patterns[0]!,c=makeChannel('midiout','Pitch',1)
    p.channels=[c]
    a.notes=[{id:'k',channel:c.id,start:0,pitch:60,velocity:.7,length:1}]
    const ctx={currentTime:0,close:vi.fn(),resume:vi.fn(async()=>{throw Error('Cancelled')})}
    const keys={has:()=>true,note:vi.fn(),flush:vi.fn()}
    const mixer={nativeDelay:0,keys,automate:vi.fn(),output:{gain:{setTargetAtTime:vi.fn()}}}
    const streams={pump:vi.fn(),close:vi.fn()}
    Object.assign(audio,{live:{ctx,bank:{}}})
    audio.update(p,'pattern',a.id,false,false)
    await expect(audio.play(p,'pattern',a.id,0,false,false)).rejects.toThrow('Cancelled')
    Object.assign(audio,{current:{settings:{project:p,mode:'pattern',patternId:a.id},score:compileScore(p,'pattern',a.id),
      anchorTime:0,anchorStep:0,nextStep:0,mixer,streams,voices:new Set()}})
    ;(audio as unknown as {pump:()=>void}).pump()
    expect(keys.note).toHaveBeenCalledOnce()
    await audio.preview(c,61)
    expect(keys.note).toHaveBeenCalledTimes(2)
    audio.dispose()
    expect(ctx.close).toHaveBeenCalledOnce()
    for(const method of Object.values(hardware))expect(method.mock.calls.length>0).toBe(externalMidi)
  })
})
