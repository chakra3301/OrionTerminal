// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest'
import { emptyProject, makeChannel } from './model'
import { burnUnitMidi, outputPattern } from './unitMidi'
import type { UnitDetails, UnitSettings } from './unit'
const send=vi.hoisted(()=>vi.fn())
vi.mock('./unitTransport',()=>({unitCommand:send}))
const id='cp:'+'ee'.repeat(32)
const setting:UnitSettings={unit:{kind:'effect',id,name:'Transposer',version:'1',gm:false,v3:false},
  source:'test',pitch:60,params:[],tail:0}
const details:UnitDetails={parameters:[],presets:[],midiInput:true,midiOutput:true,midiOnly:true}
function fixture(){
  const project=emptyProject()
  project.bpm=120
  const channel=makeChannel('keys','Piano',1)
  project.channels.push(channel)
  return {project,channel,pattern:project.patterns[0]!}
}
afterEach(()=>send.mockReset())

describe('native MIDI output',()=>{
  it('pairs overlapping same-pitch notes by ID, preserves channel and clips a held note to the end',()=>{
    const {project,channel}=fixture()
    const events=[[0,1,60,127,30],[100,1,60,63,31],[150,1,60,0,31],[550,1,60,0,30],[21900,7,64,55,-1]]
    const pattern=outputPattern(project,channel.id,'Take',events,22050,1)
    expect(pattern.notes.map(n=>Math.round(n.length*5512.5))).toEqual([550,50,150])
    expect(pattern.notes.map(n=>n.color)).toEqual([1,1,7])
    expect(pattern.length).toBe(4)
    expect(pattern.notes[1]!.velocity).toBeCloseTo(63/127)
    expect(project.patterns.length).toBe(1)
  })
  it('orders legacy MIDI notes by timestamp and keeps duplicate unisons',()=>{
    const {project,channel}=fixture()
    const events=[[310,1,60,0,-1],[100,1,60,99,-1],[400,1,60,0,-1],[200,1,60,77,-1]]
    const pattern=outputPattern(project,channel.id,'Take',events,8192,16)
    expect(pattern.notes.map(n=>Math.round(n.length*5512.5))).toEqual([210,200])
    expect(pattern.length).toBe(16)
  })
  it('rejects malformed output, silence and excessive event counts',()=>{
    const {project,channel}=fixture()
    for(const output of [null,[],[[2,0,60,0,-1]],[[512,0,60,88,1]],[[0,1,60,129,1]],[[0,16,60,85,1]],
      [[0,1,60,100]],[[0,1,60,100,Infinity]],new Array(16385).fill([0,0,60,88,0])])
      expect(()=>outputPattern(project,channel.id,'Take',output,512,1)).toThrow()
  })
  it('burns a MIDI-only plugin without starting an audio session or sending source samples',async()=>{
    const target=fixture()
    send.mockResolvedValue(new TextEncoder().encode('{"events":[[7,2,65,107,44],[37492,2,65,0,44]]}').buffer)
    const pattern=await burnUnitMidi(target,setting,details,target.channel.id,new AbortController().signal)
    expect(send).toHaveBeenCalledTimes(1)
    expect(send.mock.calls[0]![0]).toMatchObject({op:'midi',id,frames:88200,bpm:120,notes:[[0,37485,60,107]]})
    expect(send.mock.calls[0]![1]).toBeUndefined()
    expect(pattern.notes[0]).toMatchObject({pitch:65,color:2,channel:target.channel.id})
    expect(pattern.notes[0]!.start).toBeCloseTo(7/5512.5)
  })
  it('cancels the isolated job when closing the browser mid-capture',async()=>{
    const target=fixture()
    const controller=new AbortController()
    let release!:()=>void
    send.mockImplementationOnce(()=>new Promise<void>(resolve=>{release=resolve})).mockResolvedValue(null)
    const burn=burnUnitMidi(target,setting,details,target.channel.id,controller.signal)
    controller.abort()
    release()
    await expect(burn).rejects.toThrow()
    expect(send.mock.calls[1]![0]).toEqual({op:'cancel',job:send.mock.calls[0]![0].job})
  })
})
