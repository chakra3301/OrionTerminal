// @vitest-environment node
import { describe, it, expect, vi } from 'vitest'
import { stepNote } from './project'
import { importMidi } from './formatsMidi'
import { copyMidiNotes, readMidiNotes, writeMidiClipboard, readMidiClipboard, midiText, fromMidiText } from './editorsMidiClipboard'

const notes=[{...stepNote('a',3,60,2),color:9},{...stepNote('a',4,78,.5,.3),color:15},
  {...stepNote('a',2,64,1),slide:true},{...stepNote('a',4,55,2),muted:true}]
const bytes=copyMidiNotes(notes,'Keys',120)

describe('Piano roll MIDI clipboard',()=>{
  it('copies sounding notes to MIDI with color channels and pastes on the destination at a new bar',()=>{
    const pasted=readMidiNotes(bytes,'b',12,2)
    expect(pasted).toMatchObject([{channel:'b',start:12,length:2,pitch:60,color:9},{start:13,length:.5,pitch:78,color:15}])
    expect(pasted[1]!.velocity).toBeCloseTo(.3)
    expect(notes[0]!.start).toEqual(3)
    expect(importMidi(bytes,'Song.mid').project.patterns[0]!.notes[0]!.color).toBeUndefined()
  })
  it('limits size, start and note count and rejects unrelated clipboard content',()=>{
    expect(()=>readMidiNotes(bytes,'b',0,1)).toThrow(/250,000/)
    expect(()=>readMidiNotes(bytes,'b',999999,2)).toThrow(/earlier/)
    expect(()=>readMidiNotes(Uint8Array.of(1,2,3),'b',0,2)).toThrow(/MIDI/)
    expect(()=>copyMidiNotes(notes.slice(2),'Keys',120)).toThrow(/sounding/)
    expect(()=>midiText(new Uint8Array(16*1024*1024+1))).toThrow(/16 MiB/)
    for(const text of ['unrelated','data:audio/midi;base64,%%%','https://example.org/sequence.mid'])
      expect(()=>fromMidiText(text)).toThrow(/MIDI/)
  })
  it('round-trips the plain text fallback, preferring binary MIDI if offered',async()=>{
    let stored=''
    const text={writeText:async(s:string)=>{stored=s},readText:async()=>stored} as Clipboard
    await writeMidiClipboard(bytes,text)
    expect(await readMidiClipboard(text)).toEqual(bytes)
    const getType=vi.fn(async()=>new Blob([new Uint8Array(bytes)]))
    const binary={read:async()=>[{types:['text/plain','web audio/midi'],getType}]} as unknown as Clipboard
    expect(await readMidiClipboard(binary)).toEqual(bytes)
    expect(getType).toHaveBeenCalledWith('web audio/midi')
  })
})
