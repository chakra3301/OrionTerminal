// @vitest-environment node
import { describe,it,expect } from 'vitest'
import { emptyProject, makeChannel } from './model'
import { change, newProject, startHistory, stepNote, travel } from './project'
import { keyChord, defaultTyping, readLayout } from './typing'
import { extendStep, recall, ScoreLog, writeScore, writeStep } from './scoreLog'
import { parseProject } from './persistence'
import { midiReceiver } from './midiInput'

describe('typing layouts',()=>{
  it('supports sharps, transposition, scale degrees, triads, restricted keys and percussion',()=>{
    const t=defaultTyping
    expect(keyChord('KeyZ',t)).toEqual([48])
    expect(keyChord('Digit1',t)).toEqual([])
    expect(keyChord('Space',t)).toBeUndefined()
    expect(keyChord('KeyS',t)).toEqual([49])
    expect(keyChord('KeyQ',t)).toEqual([60])
    expect(keyChord('BracketRight',t)).toEqual([79])
    expect(keyChord('Equal',t)).toEqual([78])
    expect(keyChord('KeyS',{...t,snap:true})).toEqual([48])
    expect(keyChord('KeyZ',{...t,octave:6,root:9})).toEqual([81])
    expect(keyChord('KeyX',{...t,name:'Triads',root:1})).toEqual([51,54,58])
    expect(keyChord('Digit1',{...t,name:'Scale + chords'})).toEqual([60,64,67])
    expect(keyChord('KeyZ',{...t,name:'Sevenths',scale:'Natural minor'})).toEqual([48,51,55,58])
    expect(keyChord('KeyM',{...t,name:'Jankó'})).toEqual([72])
    expect(keyChord('KeyQ',{...t,name:'Slices'})).toEqual([76])
    expect(keyChord('Equal',{...t,name:'Triads',octave:8})).toEqual([])
  })
  it('parses only 52-line numeric or named-note layouts, including chord lists',()=>{
    const lines=Array(52).fill('FREE')
    lines[42]='48, C#4, Gb4, 48'
    lines[43]='LOCK'
    const t={...defaultTyping,name:'Custom' as const,custom:{layout:readLayout(lines.join('\r\n')+'\n'),title:'Piano'}}
    expect(keyChord('KeyZ',t)).toEqual([48,49,54])
    expect(keyChord('KeyX',t)).toEqual([])
    expect(keyChord('KeyC',t)).toBeUndefined()
    expect(()=>readLayout('MZ')).toThrow(/52/)
    for(const bad of ['-1','128','C23','FREE,1','alert(42)','4,','3.2']) {
      lines[0]=bad
      expect(()=>readLayout(lines.join('\n'))).toThrow(/line 1/)
    }
  })
})

describe('retrospective note capture',()=>{
  it('honors rolling times, real chord durations and clearing without persisting played events',()=>{
    const p=emptyProject()
    p.bpm=120
    const a=makeChannel('sine','Flute',0),b=makeChannel('fm','Bass',2)
    p.channels.push(a,b)
    const log=new ScoreLog()
    log.play(a.id,[65],1,0)
    log.play(a.id,[40],.55,4000)
    const chord=log.play(b.id,[64,67],.78,1800000)
    for(const n of chord)n.end=1800500
    log.play('missing',[77],1,1800900)
    log.play(a.id,[69],.67,1801000)
    const events=log.snapshot(1801250)
    expect(events.length).toBe(5)
    expect(recall(events,p,30,1801250).notes.length).toBe(4)
    const r=recall(events,p,2,1801250)
    expect(r.notes.map(n=>[n.channel,n.pitch,n.start,n.length,n.velocity])).toEqual([
      [b.id,64,0,4,.78],[b.id,67,0,4,.78],[a.id,69,8,2,.67],
    ])
    expect(p.patterns[0]!.notes).toEqual([])
    log.clear()
    expect(log.snapshot(1801500)).toEqual([])
    writeScore(p,p.patterns[0]!.id,r.notes,16)
    expect(p.patterns[0]!.length).toBe(32)
    expect(p.patterns[0]!.notes[2]!.start).toBe(24)
    expect(parseProject(p)).toEqual(p)
  })
  it('preserves unrelated notes, advances chords together, extends held notes and undoes one group',()=>{
    const p=newProject()
    const ch=p.channels[0]!.id,id=p.patterns[0]!.id
    p.patterns[0]!.notes=[stepNote(ch,15),stepNote(p.channels[1]!.id,15,72)]
    let h=startHistory(p)
    const edit=(changeProject:(p:typeof h.current)=>void,key?:string)=>{h=change(h,changeProject,key)}
    const first=writeStep(edit,id,ch,[66],1,15,1)
    const chord=writeStep(edit,id,ch,[69,72],.4,first.end,1,first)
    expect(chord.end).toBe(16)
    expect(chord.start).toBe(15)
    extendStep(edit,chord,18)
    expect(h.current.patterns[0]!.notes.map(n=>[n.pitch,n.start,n.length]))
      .toEqual([[72,15,1],[66,15,3],[69,15,3],[72,15,3]])
    expect(h.current.patterns[0]!.length).toBe(32)
    expect(travel(h,false).current).toBe(p)
  })
  it('uses pedal down for skipping only while stopped in step mode',()=>{
    let skips=0
    const released:string[]=[]
    const midi=midiReceiver(()=>({focused:true,t:{keyDown:()=>{},keyUp:id=>released.push(id),stepAdvance:()=>{skips++;return true}}}))
    midi.receive('pad',144,67,108)
    midi.receive('pad',176,64,127)
    midi.receive('pad',128,67,0)
    expect(skips).toBe(1)
    expect(released).toHaveLength(1)
  })
})

it('routes simultaneous MIDI channels to independent note colors in step edits and the recall log',()=>{
  const p=newProject()
  const ch=p.channels[0]!,id=p.patterns[0]!.id
  ch.midiThrough=true
  const log=new ScoreLog()
  let h=startHistory(p),group:ReturnType<typeof writeStep>|undefined
  const edit=(f:(d:typeof p)=>void,id?:string)=>{h=change(h,f,id)}
  const midi=midiReceiver(()=>({focused:true,t:{
    keyDown(_key,pitch,velocity=1,color){
      const pitches=[pitch].flat()
      log.play(ch.id,pitches,velocity,300,color)
      group=writeStep(edit,id,ch.id,pitches,velocity,group?.end??0,1,group,color)
    },keyUp(){},
  }}))
  midi.receive('controller',0x91,65,105)
  midi.receive('controller',0x99,65,110)
  expect(h.current.patterns[0]!.notes.map(n=>[n.pitch,n.color,n.start])).toEqual([[65,1,0],[65,9,0]])
  expect(recall(log.snapshot(700),p,5,700).notes.map(n=>n.color)).toEqual([1,9])
  expect(parseProject(h.current)).toBe(h.current)
  expect(()=>parseProject({...p,channels:[{...ch,midiThrough:'yes'},...p.channels.slice(1)]})).toThrow(/MIDI channel/)
})
