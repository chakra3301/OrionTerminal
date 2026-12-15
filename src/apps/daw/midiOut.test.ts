import { describe, expect, it, vi } from 'vitest'
import { compileScore } from './audioPlan'
import { emptyProject, makeChannel } from './model'
import { stepNote } from './project'
import { cloneMidiOut, isMidiOut, type MidiOutPatch } from './midiOutSettings'
import { readMidiOut, writeMidiOut } from './formatsMidiOut'
import { controlWords, MidiQueue, patchWords } from './midiOutQueue'
import { listMidiDevices, openMidiDevice, packVoice, type TimedMidi } from './midiOutDevices'
import {
  connectMidiOut, midiOutClose, midiOutDevice, midiOutStop, midiOutUpdate,
  midiOutWindow, previewMidiOut,
} from './midiOut'

const patch:MidiOutPatch={port:4,channel:2,program:41,bank:261,cc:[{cc:1,value:91},{cc:9,value:32,disabled:true}]}
function capture(){
  const messages:TimedMidi[]=[]
  const sink={send:(events:TimedMidi[])=>messages.push(...events),panic:vi.fn(),close:vi.fn()}
  return {messages,sink,q:new MidiQueue(sink)}
}

describe('external MIDI mapping',()=>{
  it('maps root and fine to MIDI notes, respecting the external control opt-in',()=>{
    const c=makeChannel('midiout','Keys',1)
    c.sampler={root:64,fine:75}
    c.tune=2
    c.midiOut={port:0,channel:3,sendControls:true}
    const {q,messages}=capture()
    q.note(c,60,1,20,10,0)
    q.drain(10)
    expect(messages.map(m=>m.bytes)).toContainEqual([0xe3,0,56])
    expect(messages.map(m=>m.bytes).slice(-2)).toEqual([[0x93,59,127],[0x83,59,0]])
    c.midiOut.sendControls=false
    expect(patchWords(c,3)).toEqual([])
  })
  it('can ignore global pitch without losing its local bend and reissues programs on bank changes',()=>{
    const c=makeChannel('midiout','Keys',1)
    c.midiOut={...patch,sendControls:true}
    c.ignoreMasterPitch=true
    c.bend=1
    expect(patchWords(c,2,-1)).toContainEqual([0xe2,0,96])
    c.ignoreMasterPitch=false
    expect(patchWords(c,2,-1)).toContainEqual([0xe2,0,64])
    const {q,messages}=capture()
    q.sendPatch(c,0,10)
    messages.length=0
    c.midiOut.bank=262
    q.update(new Map([[c.id,c]]),0,new Set(),20)
    expect(messages.map(v=>v.bytes)).toEqual([[0xb2,32,6],[0xc2,41]])
  })
  it('validates persisted numerical settings, rejects resets and round trips all eight pages',()=>{
    const chequered={...patch,cc:[{cc:1,value:97,slot:71,name:'Tone A 🎶',short:'Mod',channel:3}],
      page:7,pages:Array.from({length:8},(_,i)=>'Page '+i)}
    expect(isMidiOut(chequered)).toBe(true)
    const copied=cloneMidiOut(chequered)
    copied.cc![0]!.value=100
    copied.pages![2]='changed'
    expect(chequered.cc[0]!.value).toBe(97)
    expect(chequered.pages[2]).toBe('Page 2')
    const payload=writeMidiOut(chequered)
    const read=readMidiOut(payload)!
    expect(read).toMatchObject(chequered)
    expect(writeMidiOut(read)).toEqual(payload)
    for(const size of [0,27,318,payload.length-1])expect(readMidiOut(payload.subarray(0,size))).toBeUndefined()
    for(const invalid of [{channel:16},{port:-1},{cc:[{cc:120,value:0}]},{bank:16384},{program:1.25},
      {cc:[{cc:1,value:128}]},{cc:Array(73).fill({cc:4,value:1})},{page:8}])
      expect(isMidiOut({...patch,...invalid})).toBe(false)
  })
  it('uses ordinary channel voice UMP, bank MSB before LSB before program, and deselects RPN',()=>{
    const ch=makeChannel('midiout','Out',1)
    ch.midiOut=patch
    expect(patchWords(ch,2)).toEqual([[178,0,2],[178,32,5],[194,41],[178,1,91]])
    expect(controlWords({kind:'rpn',cc:0,value:258},3)).toEqual([
      [179,101,0],[179,100,0],[179,6,2],[179,38,2],[179,101,127],[179,100,127],
    ])
    expect(controlWords({kind:'pressure',cc:0,value:56,channel:9},1)).toEqual([[217,56]])
    expect(packVoice([0xc3,40])).toBe(0x20c32800)
    expect(packVoice([0x93,60,127])).toBe(0x20933c7f)
    for(const bad of [[0xff,1,2],[0x80,33,256],[0xf0,0,0],[0xb1,123,0],[0xe0,0],[0,1,2]])
      expect(()=>packVoice(bad)).toThrow()
  })
  it('orders scheduled notes and holds releases until they enter the timestamp window',()=>{
    const c=makeChannel('midiout','Out',1)
    c.midiOut={...patch,colorChannels:true}
    const {q,messages,sink}=capture()
    q.note(c,69,.5,152,800,0,3,'x')
    q.note(c,69,1,120,110,0,3,'x')
    expect(q.drain(85)).toBe(true)
    expect(messages.map(m=>m.bytes)).toEqual([[179,0,2],[179,32,5],[195,41],[179,1,91],[147,69,127]])
    expect(messages.every(e=>e.at===120)).toBe(true)
    q.drain(120)
    expect(messages.slice(-2)).toEqual([{bytes:[131,69,0],at:152},{bytes:[147,69,64],at:152}])
    q.drain(230)
    expect(messages).toHaveLength(7)
    q.cut('x',300)
    expect(q.drain(280)).toBe(false)
    expect(messages.at(-1)).toEqual({bytes:[131,69,0],at:300})
    q.panic()
    expect(sink.panic).toHaveBeenCalledOnce()
  })
  it('handles channel cuts and disconnects without replaying stale queued notes',()=>{
    const c=makeChannel('midiout','Out',1)
    const {q,messages}=capture()
    q.note(c,60,.8,100,1000,0)
    q.note(c,62,.8,600,1000,0)
    q.drain(100)
    q.update(new Map(),0,new Set(),125)
    q.drain(125)
    expect(messages.map(m=>m.bytes[0])).toEqual([144,128])
    expect(q.drain(611)).toBe(false)
    q.note(c,62,.8,700,1000,0)
    q.panic()
    expect(q.drain(702)).toBe(false)
  })
  it('sends gated volume, pan and pitch-wheel automation once per changed value',()=>{
    const c=makeChannel('midiout','Out',1)
    c.midiOut={channel:3,port:1,sendControls:true}
    const {q,messages}=capture()
    q.note(c,60,1,100,1200,0)
    q.drain(100)
    messages.length=0
    const next={...c,bend:1,volume:.5,pan:-1}
    q.automate(next,0,142)
    q.automate(next,0,152)
    q.drain(120)
    expect(messages.map(m=>m.bytes)).toEqual([[179,7,64],[179,10,0],[227,0,96]])
    expect(messages.every(m=>m.at===142)).toBe(true)
    q.panic()
    q.automate(next,0,200)
    q.drain(200)
    expect(messages.length).toBe(3)
  })
  it('requires device opt-in, timestamps against audio output, releases on key-up and revokes on blur',async()=>{
    // The only accessible device is this ephemeral test double.
    const port=Object.assign(new EventTarget(),{id:'test',name:'Test',state:'connected',connection:'open',
      open:vi.fn(async()=>{}),close:vi.fn(async()=>{}),send:vi.fn(),clear:vi.fn()})
    const requestMIDIAccess=vi.fn(async()=>({outputs:new Map([[port.id,port]])}))
    vi.stubGlobal('navigator',{platform:'Vitest',requestMIDIAccess})
    vi.useFakeTimers()
    try{
      const p=emptyProject()
      const c=makeChannel('midiout','Out',1)
      c.midiOut={port:3,channel:5}
      p.channels.push(c)
      p.patterns[0]!.notes.push(stepNote(c.id,0))
      const score=compileScore(p,'pattern',p.patterns[0]!.id)
      const ctx={getOutputTimestamp:()=>({contextTime:1,performanceTime:500})} as AudioContext
      midiOutUpdate(p)
      await previewMidiOut(c,60,1,1)
      midiOutWindow(ctx,score,0,1,1.01,true,p)
      expect(requestMIDIAccess).not.toHaveBeenCalled()
      await listMidiDevices()
      expect(requestMIDIAccess).toHaveBeenCalledWith({sysex:false})
      expect(port.open).not.toHaveBeenCalled()
      await connectMidiOut(3,'test')
      await expect(openMidiDevice('test',vi.fn())).rejects.toThrow(/already in use/)
      expect(port.open).toHaveBeenCalledOnce()
      expect(port.send).not.toHaveBeenCalled()
      midiOutWindow(ctx,score,0,1,1.01,true,p)
      vi.advanceTimersByTime(480)
      expect(port.send).toHaveBeenCalledWith([149,60,104],510)
      midiOutStop()
      expect(port.clear).toHaveBeenCalledOnce()
      const ctrl=new AbortController()
      await previewMidiOut(c,57,.8,12,ctrl.signal)
      ctrl.abort()
      vi.advanceTimersByTime(15)
      expect(port.send.mock.calls.some(([a])=>a[0]===133&&a[1]===57)).toBe(true)
      window.dispatchEvent(new Event('blur'))
      expect(port.close).toHaveBeenCalledOnce()
      expect(midiOutDevice(3)).toBeUndefined()
      const total=port.send.mock.calls.length
      await previewMidiOut(c,60,.9,1)
      vi.advanceTimersByTime(5000)
      expect(port.send).toHaveBeenCalledTimes(total)
      const feedback=await openMidiDevice('test',vi.fn())
      expect(port.open).toHaveBeenCalledTimes(2)
      feedback.close()
      const clock=await openMidiDevice('test',vi.fn(),true)
      expect(()=>clock.send([{at:0,bytes:[0x90,60,127]}])).toThrow()
      expect(()=>clock.send([{at:0,bytes:[0xff]}])).toThrow()
      const before=port.send.mock.calls.length
      clock.send([{at:450,bytes:[0xfa]},{at:450,bytes:[0xf8]}])
      clock.panic()
      clock.close()
      expect(port.send.mock.calls.slice(before).map(([bytes])=>bytes)).toEqual([[0xfa],[0xf8],[0xfc]])
    }finally{
      midiOutClose()
      vi.useRealTimers()
      vi.unstubAllGlobals()
    }
  })
})
