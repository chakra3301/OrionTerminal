// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { mapControl, midiControls, midiFromEvents, midiSettings, type MidiSettings } from './editorsMidiEvents'

const header=[77,84,104,100,0,0,0,6,0,1,0,1,0,96]
function track(...messages:number[]) {
  return Uint8Array.from([...header,77,84,114,107,0,0,0,messages.length,...messages])
}

describe('Event editor MIDI controllers',()=>{
  it('retains track, channel, CC, tempo, pressure and full 14-bit bend resolution',()=>{
    const rows=midiControls(track(0,255,3,4,76,101,97,100,0,0xb1,74,10,96,74,11,0,74,127,
      0,0xd3,127,0,0xa1,61,64,0,0xe0,0,64,24,1,64,24,127,127,24,255,81,3,7,161,32,24,255,47,0))
    expect(rows.map(r=>r.name)).toEqual(['1 · Lead · Ch 2 · CC 74 · Cutoff','1 · Lead · Ch 4 · Channel pressure',
      '1 · Lead · Ch 2 · Key pressure · 61','1 · Lead · Ch 1 · Pitch bend','1 · Lead · Tempo'])
    expect(rows[0]!.points.map(n=>n.value)).toEqual([10/127,1])
    expect(rows[3]!.points.map(n=>n.value)).toEqual([.5,.5+1/16382,1])
    expect(rows[4]!.points[0]!.value).toBeCloseTo((120-10)/512)
    const area={start:10,end:26}
    const fitted=mapControl(rows[0]!,area,true,true)
    expect(fitted.points.map(n=>[n.step,n.shape])).toEqual([[10,'linear'],[18,'hold']])
    expect(mapControl(rows[0]!,area,false,false).end).toBe(18)
  })
  it('rejects truncated, invalid and note-only files',()=>{
    expect(()=>midiControls(track(0,0xb1,12))).toThrow(/Truncated/)
    expect(()=>midiControls(track(0,0xb1,128,0))).toThrow(/data byte/)
    expect(()=>midiControls(track(0,70,22))).toThrow(/channel message/)
    expect(()=>midiControls(track(0,144,64,110,10,64,0))).toThrow(/No controller/)
  })
})

describe('single lane MIDI export',()=>{
  const area={start:4,end:20}
  const source=[{step:0,value:0},{step:8,value:1,shape:'hold' as const},{step:12,value:.5}]
  const read=(settings:MidiSettings)=>midiControls(midiFromEvents('Lead',source,area,.4,settings).bytes)[0]!
  it('renders ramps and a held pan change from a cropped selection without losing the midpoint',()=>{
    const row=read({...midiSettings('ch:synth:pan'),channel:16})
    expect(row.name).toBe('1 · Lead · Ch 16 · CC 10 · Pan')
    expect(row.length).toBe(16)
    expect(row.points[0]).toMatchObject({step:0,value:.5})
    expect(row.points.at(-2)).toMatchObject({value:1})
    expect(row.points.at(-1)).toMatchObject({step:8,value:.5})
    expect(row.points.length).toBeGreaterThan(55)
    expect(row.points.length).toBeLessThan(70)
  })
  it('retains exact vertex timing, native controller names, pitch bend, pressure and tempo',()=>{
    const bend={...midiSettings('masterPitch'),resolution:0}
    expect(read(bend).points.map(n=>[n.step,n.value])).toEqual([[0,.5],[4,1],[8,.5]])
    expect(read({...bend,kind:'pressure'}).name).toContain('Channel pressure')
    expect(read({...bend,kind:'key',pitch:82,channel:3}).name).toContain('Ch 3 · Key pressure · 82')
    expect(read(midiSettings('tempo')).points[0]!.value).toBeCloseTo(.5,4)
    expect(read(midiSettings('volume')).name).toContain('CC 7 · Volume')
    expect(read(midiSettings('ch:kick:cutoff')).name).toContain('CC 74 · Cutoff')
  })
  it('sends long held tracks in constant space and rejects invalid output',()=>{
    const data=midiFromEvents('Long hold',[{step:4,value:.75}],{start:0,end:1e6},.5,midiSettings('volume'))
    expect(data.count).toBe(2)
    expect(data.bytes.length).toBeLessThan(128)
    expect(midiControls(data.bytes)[0]!.length).toBe(1e6)
    expect(()=>read({...midiSettings('volume'),channel:17})).toThrow(/channel/)
  })
})
