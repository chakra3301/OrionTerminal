// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { blankProfile, type Profile } from './midiSurface'
import { parseScoreText } from './editorsPyParse'
import { readLayout, writeLayout } from './midiSurfaceLayout'
import { translateController } from './midiSurfaceScript'

const original:Profile={
  name:'Studio controller',pickup:true,pads:{channel:9,first:24,flip:true,feedback:true},
  links:[
    {action:'toggle',source:'Device name',kind:'note',number:60,channel:1,behavior:'press',feedback:true},
    {action:'chPan',source:'Device name',kind:'cc',number:32,channel:0,behavior:'twos'},
  ],
}
const source=writeLayout(original)
describe('portable MIDI layouts',()=>{
  it('strips device identity and all output flags even in pad mappings',()=>{
    expect(source).not.toMatch(/feedback|source|Device name/)
    const result=readLayout(source)
    expect(result.links.map(l=>[l.action,l.behavior,l.source,l.feedback])).toEqual([['toggle','press','',false],['chPan','twos','',false]])
    expect(result.pads).toEqual({...original.pads,feedback:false})
    expect(writeLayout(result)).toBe(source)
    expect(readLayout(writeLayout({...original,links:[]})).pads?.flip).toBe(true)
  })
  it('rejects ambiguous mappings across physical controllers',()=>{
    const second={...original.links[0]!,source:'Other input',action:'arm'}
    expect(()=>writeLayout({...original,links:[...original.links,second]})).toThrow(/unique/)
    expect(()=>writeLayout(blankProfile(1))).toThrow(/at least/)
  })
  it.each([
    source.replace('"orionmidi"','"other"'),source.replace('32','64'),source.replace('32','120'),
    source.replace('32','32.5'),source.replace('24','57'),source.replace('true','"yes"'),
    source.replace('"first"','"feedback":true,"first"'),source.replace('toggle','bogus'),
    source.replace('"twos"','["twos"]'),source.replace('press','jump'),source.replace('twos','press'),
    source.replace('chPan','toggle'),source.replace('chPan','__proto__'),source.replace('1,','-1,'),
    source.slice(0,-2),source+' '.repeat(65536),
  ])('rejects malformed or unsafe input %#',input=>{expect(()=>readLayout(input)).toThrow()})
})

const translate=(source:string)=>translateController(source,'device_My surface.py',7)
const head='import midi, transport, mixer, channels, ui\ndef OnControlChange(e):\n    if e.data1 == 23:\n        '
describe('device script static translation',()=>{
  it('reads constants, hex status, multiple handlers, defaults and explicit channels',()=>{
    const data=translate(`# name = Shuttle
import midi, transport as t, mixer
PLAY = 0x17
def OnMidiMsg(event):
    number = event.data1
    if event.status == 0xB1 and number == PLAY and event.data2 == 127:
        t.globalTransport(midi.FPT_Play, 1)
        event.handled = True
    elif event.midiId == midi.MIDI_NOTEON and event.midiChan == 3:
        if number == 44:
            t.stop()
    elif event.controlNum == 7:
        mixer.setTrackVolume(mixer.trackNumber(), event.controlVal / 127.0)
def OnNoteOn(e):
    if e.note == 12 and e.velocity > 0:
        t.markerJumpJog(-1)`)
    expect(data.profile.name).toBe('Shuttle')
    expect(data.fallbackChannel).toBe(true)
    expect(data.fallbackKind).toBe(false)
    expect(data.fullPress).toBe(true)
    expect(data.profile.links.map(b=>[b.action,b.kind,b.channel,b.number,b.behavior])).toEqual([
      ['toggle','cc',1,23,'press'],['stop','note',3,44,'press'],['volume','cc',7,7,'jump'],['previousMarker','note',7,12,'press'],
    ])
    expect(readLayout(writeLayout(data.profile))).toEqual(data.profile)
  })
  it('translates reviewed mixer bank, channel controls and windows',()=>{
    const data=translate(`import mixer, channels, ui, midi
def OnControlChange(e):
    if e.data1 == 4:
        mixer.setTrackPan(2, e.data2 / 63.5 - 1)
    elif e.data1 == 5:
        channels.setChannelVolume(channels.selectedChannel(), e.data2/127)
    elif e.data1 == 6:
        mixer.soloTrack(mixer.trackNumber())
    elif e.data1 == 7:
        ui.showWindow(midi.widPianoRoll)
    elif e.data1 == 8:
        mixer.setTrackVolume(0,e.data2/127)
    elif e.data1 == 9:
        channels.setChannelPan(channels.selectedChannel(), e.data2/127*2 - 1)`)
    expect(data.bank).toBe(true)
    expect(data.profile.name).toBe('My surface')
    expect(data.profile.links.map(b=>b.action)).toEqual(['pan1','chVolume','solo','piano','master','chPan'])
  })
  it('converts a play/stop toggle and supports a default note type',()=>{
    const code=head.replace('OnControlChange','OnMidiIn')+'if transport.isPlaying():\n            transport.stop()\n        else:\n            transport.start()'
    const data=translateController(code,'device_Transport.py',2,'note')
    expect(data.fallbackKind).toBe(true)
    expect(data.profile.links[0]).toMatchObject({action:'toggle',channel:2,kind:'note'})
  })
  it('retains the score module allowlist',()=>{
    expect(()=>parseScoreText('import transport')).toThrow(/Only flpianoroll/)
    expect(()=>translate('from flpianoroll import *')).toThrow(/module/)
  })
  it.each([
    'import os','def OnInit():\n    pass','import device\n'+head+'device.midiOutMsg(1)',
    head+'transport.__dict__.get("start")()',head+'transport.start()\n        custom()',
    head+'transport.record()\n        transport.stop()',head+'eval("transport.stop()")',
    head+'while True:\n            transport.record()',head+'mixer.setTrackVolume(1, e.data2/999)',
    head+'transport.globalTransport(midi.FPT_Cut,1)',head+'e.data2 = 127',
    head.replace('23','64')+'transport.start()',head.replace('23','128')+'transport.start()',
    head+'pass',head+'if e.data2 > 0:\n            mixer.setTrackVolume(1,e.data2/127)',
    head.replace('e.data1 == 23','e.midiChan == 8')+'transport.stop()',
  ])('rejects unsupported Python without a partial profile %#',code=>{expect(()=>translate(code)).toThrow()})
})
