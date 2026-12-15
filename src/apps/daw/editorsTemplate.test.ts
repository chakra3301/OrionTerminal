// @vitest-environment node
import { expect, it, describe } from 'vitest'
import { compose, settings, type Processor, type Settings } from './editorsCompose'
import { quantizeGroove } from './editorsGuide'
import { chopOverlaps, scoreChop, exampleScores } from './editorsTemplate'
import { recall } from './editorsPresets'
import { endOf } from './editorsTimeline'
import { makePattern, type Note } from './model'
import { stepNote } from './project'

const options=(tool:Processor,patch:Partial<Settings>={})=>({...settings(tool,1,0,'Major',false),seed:56,...patch})
const note=(start:number,pitch=60,length=1,props:Partial<Note>={})=>({...stepNote('lead',start,pitch,length),...props})
const guide=(...notes:Note[])=>({...makePattern(1,4),notes})

describe('Piano roll scores',()=>{
  it('finds nearest actual times in a sparse score and wraps its end into the next cycle',()=>{
    const score=guide(note(0,48,.8,{velocity:.95,pan:-1,modY:1,fine:320}),note(2,46,.25,{velocity:0}))
    const s=options('Quantize',{groove:'Reference',pan:25,modY:100,fine:50,accent:100,duration:100})
    const result=quantizeGroove([note(3.6,72,1),note(1.65),note(8.7,84)],s,score)
    expect(result.map(n=>n.start)).toEqual([4,8])
    expect(result[0]).toMatchObject({pitch:72,velocity:.95,pan:-.25,modY:1,fine:160,length:.8})
  })
  it('snaps the end independently of the start and preserves absolute ends when requested',()=>{
    const score=guide(note(0,40,.25),note(1.5,40,.5))
    const n=note(.2,60,1.6)
    const s=options('Quantize',{groove:'Reference',duration:100})
    for(const [timeMode,end] of [['Quantize duration',.25],['Quantize end time',2],['Leave end time',1.8],['Leave duration',1.6]] as const)
      expect(endOf(quantizeGroove([n],{...s,timeMode},score)[0]!)).toBeCloseTo(end)
  })
  it('intersects absolute or relative slices, transfers expressions and groups chops',()=>{
    const score=guide(note(0,60,.5,{release:.9}),note(1,65,1),note(0,60,2,{color:12}))
    const n=note(.25,55,3)
    const s=options('Chop',{template:'Score',release:100,groupChops:true})
    const relative=compose([n],s,'lead',4,score)!
    expect(relative.map(n=>[n.start,n.length,n.pitch])).toEqual([[.25,.5,55],[1.25,1,60],[2.25,.5,55]])
    expect(relative[0]!.release).toBe(.9)
    expect(relative.every(n=>n.group&&n.group===relative[0]!.group)).toBe(true)
    const absolute=scoreChop([n],{...s,clock:'Time'},score)!
    expect(absolute.map(n=>[n.start,n.length])).toEqual([[.25,.25],[1,1],[2,.5],[3,.25]])
    expect(scoreChop([note(0,60,1e6)],s,score)).toBeNull()
  })
  it('sustains blue notes and bypasses octave cycling for pink notes',()=>{
    const score=guide(note(0,60,.5),note(1,64,.5,{color:8}),note(2,60,.25,{color:4}))
    const s=options('Arpeggiate',{template:'Score',timeMult:.5,octaves:2,flipPattern:'Alternate'})
    const result=scoreChop([note(0,60,4)],s,score)!
    expect(result.filter(n=>n.length===4)).toHaveLength(1)
    expect(result.filter(n=>n.length<4).map(n=>n.pitch)).toEqual([60,64,76,60])
  })
  it('straddles onsets, retains group boundaries and shapes releases',()=>{
    const chord=[note(3,60,4),note(3,64,4),note(3,67,4)]
    const held=note(2,58,6,{color:2})
    const split=chopOverlaps([...chord,note(5),held])!
    expect(split.filter(n=>n.start===5)).toHaveLength(4)
    expect(split.find(n=>n.id===held.id)).toEqual(held)
    const s=options('Strum',{ahead:true,spread:.5,endSpread:.5,endCurve:50})
    const out=compose(chord,s,'lead',12)!
    expect(out.map(n=>n.start)).toEqual([2.5,3,3.5])
    expect(out.map(endOf)).toEqual([7,7.25,8])
  })
  it('rerolls levels without changing a generated rhythm and applies signed depth in unipolar mode',()=>{
    const s=options('Randomizer',{sequence:true,bipolar:false,modX:60,pan:-70,fine:10,portaChance:100})
    const a=compose([],s,'lead',24)!
    const b=compose([],{...s,levelSeed:1},'lead',24)!
    expect(a.every(n=>n.pan!<0&&n.modX!>.5&&n.fine!>0&&n.portamento)).toBe(true)
    expect(a.map(n=>n.start)).toEqual(b.map(n=>n.start))
    expect(a.map(n=>n.modX)).not.toEqual(b.map(n=>n.modX))
    expect(a.map(n=>n.pitch)).toEqual(b.map(n=>n.pitch))
  })
  it('recalls safe settings without overriding project values or the active tool',()=>{
    const s=options('Chop')
    const read=recall(s,{tool:'Randomizer',timeMult:0,bar:0,bpm:77,interval:0,color:6,progression:[1],clock:'Time',order:'?',seed:18})
    expect(read).toEqual({...s,clock:'Time',seed:18})
  })
})

it('scales built-in score presets to the meter and keeps the reference performance editable',()=>{
  const arp=exampleScores('Arpeggiate','lead',2)[0]!
  expect(arp.length).toBe(2)
  const notes=scoreChop([note(0,48,2)],options('Arpeggiate',{template:'Score',pan:100}),arp)!
  expect(notes.map(n=>n.pitch)).toEqual([48,55,60,55])
  expect(notes[1]!.pan).toBeCloseTo(-.28)
  const shuffle=exampleScores('Quantize','lead',4)[1]!
  expect(quantizeGroove([note(1)],options('Quantize',{groove:'Reference'}),shuffle)[0]!.start).toBeCloseTo(1.16)
})
