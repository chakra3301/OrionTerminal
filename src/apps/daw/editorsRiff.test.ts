// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { compose, settings, type Processor, type Settings } from './editorsCompose'
import { burnGuide, playlistGuide, quantizeGroove } from './editorsGuide'
import { inScale } from './editorsTools'
import { endOf } from './editorsTimeline'
import { makePattern, type Note } from './model'
import { newProject, stepNote } from './project'

function options(tool:Processor,patch:Partial<Settings>={}):Settings {
  return {...settings(tool,1,0,'Major',false),seed:12170,...patch}
}
const notes:Note[]=[60,64,67].map(pitch=>({...stepNote('keys',0,pitch,8),color:5,group:'triad'}))
const guide={...makePattern(2,4),notes:[
  stepNote('bass',.1,45,.7,.6),stepNote('bass',1.24,48,.45,.94),
  {...stepNote('bass',2,50),muted:true}, {...stepNote('bass',3,51),slide:true},
]}

describe('Piano roll pattern generation',()=>{
  it('generates the same seeded pitches and rhythm when the gate and levels change',()=>{
    const s=options('Riff machine',{root:3,scale:'Dorian',color:4})
    const generate=(patch:Partial<Settings>)=>compose([],{...s,...patch},'lead',64)!
    const melody=(a:Note[])=>a.map(n=>[n.pitch,n.start])
    const a=generate({})
    expect(a.every(n=>n.color===4&&n.channel==='lead'&&inScale(n.pitch,s.root,s.scale))).toBe(true)
    expect(melody(generate({gate:77,pan:60,levels:75}))).toEqual(melody(a))
    expect(melody(generate({seed:246}))).not.toEqual(melody(a))
    expect(generate({pitchVariation:100}).map(n=>n.start)).toEqual(a.map(n=>n.start))
    expect(generate({rhythmVariation:0}).map(n=>n.start)).not.toEqual(generate({rhythmVariation:100}).map(n=>n.start))
  })
  it('fits each generator inside fractional time ranges, even with timing jitter and swing',()=>{
    const span={start:5.5,end:24.125}
    for(const tool of ['Riff machine','Chord progression','Randomizer'] as const) {
      const s=options(tool,{sequence:true,timing:.3,swing:55,interval:1/3,octave:8,root:11,range:34})
      const a=compose([],s,'lead',64,undefined,span)!
      expect(a.length).toBeGreaterThan(0)
      expect(a.every(n=>n.start>=span.start&&endOf(n)<=span.end+1e-8&&n.pitch<=127)).toBe(true)
      expect(compose([],{...s,chordTime:.25},'lead',1_000_000)).toBeNull()
    }
  })
  it('voices an editable progression with inversions and a shortened final chord',()=>{
    const s=options('Chord progression',{progression:[0,3,4,0],inversion:1,chordTime:4})
    const chords=compose([],s,'keys',13)!
    expect(chords.map(n=>n.pitch)).toEqual([64,67,72,69,72,77,71,74,79,64,67,72])
    expect(chords.slice(-3).map(n=>[n.start,n.length])).toEqual([[12,1],[12,1],[12,1]])
  })
})

describe('Groove controls and expressive notes',()=>{
  it('derives timing, duration and accent from a repeating reference while respecting sensitivity',()=>{
    const s=options('Quantize',{groove:'Reference',accent:100,duration:100,strength:50,sensitivity:40})
    const a=stepNote('lead',4.9,72,2,.5),b=stepNote('lead',5.35,75,1,.5)
    const result=quantizeGroove([a,b],s,guide)
    expect(result[0]!.start).toBeCloseTo(5.07)
    expect(result[0]!.length).toBeCloseTo(.45)
    expect(result[0]!.velocity).toBeCloseTo(.94)
    expect(result[1]).toEqual(b)
    expect(endOf(quantizeGroove([a],{...s,keepEnd:true},guide)[0]!)).toBeCloseTo(endOf(a))
  })
  it('rotates and repeats arpeggio notes using reference accents without repeating muted or slide notes',()=>{
    const a=notes.map(n=>({...n,portamento:true}))
    const slide={...stepNote('keys',2,72,2),slide:true,color:5}
    const mute={...stepNote('keys',0,65,2),muted:true,color:5}
    const s=options('Arpeggiate',{pulse:'Reference',rotation:1,repeats:2,accent:100})
    const result=compose([...a,slide,mute],s,'keys',8,guide)!
    const arp=result.filter(n=>n.portamento)
    expect(result).toHaveLength(6)
    expect(result).toEqual(expect.arrayContaining([slide,mute]))
    expect(arp.map(n=>n.pitch)).toEqual([64,64,67,67])
    expect(arp.map(n=>+n.start.toFixed(2))).toEqual([.1,1.24,4.1,5.24])
    expect(arp.every(n=>n.color===5&&n.group==='triad')).toBe(true)
    expect(arp[0]!.velocity).toBeCloseTo(.6)
  })
  it('shapes strum onset, release and velocity independently by channel and color group',()=>{
    const other=[{...notes[0]!,id:'red',color:2},{...notes[1]!,id:'pad',channel:'pad'}]
    const s=options('Strum',{spread:.5,timeCurve:50,velocityCurve:-50,amount:-50,endSpread:.1})
    const a=compose([...notes,...other],s,'keys',8)!
    const middle=a.find(n=>n.id===notes[1]!.id)!
    expect(middle.start).toBeCloseTo(.25)
    expect(endOf(middle)).toBeCloseTo(8.1)
    expect(middle.velocity).toBeCloseTo(notes[1]!.velocity-.5*Math.sqrt(.5))
    expect(a).toEqual(expect.arrayContaining(other))
  })
})

describe('Piano roll references',()=>{
  it('burns the reference into fresh note groups, preserves expression and scales its time',()=>{
    const source={...makePattern(2,8),notes:[notes[1]!,{...notes[2]!,start:3,length:1,slide:true,fine:40}]}
    const output=burnGuide(source,'lead',{start:4,end:8},true,12,true)
    expect(output[0]).toMatchObject({channel:'lead',start:4,length:4,color:5,pitch:76})
    expect(output[1]).toMatchObject({start:5.5,length:.5,slide:true,fine:40,pitch:79})
    expect(output[0]!.group).toBe(output[1]!.group)
    expect(output[0]!.group).not.toBe('triad')
    expect(output[0]!.id).not.toBe(source.notes[0]!.id)
    expect(source.notes[1]).toMatchObject({start:3,pitch:67,channel:'keys'})
  })
  it('aligns sliced overlapping clips with the edited repetition, ignoring muted tracks and clips',()=>{
    const p=newProject(),main=p.patterns[0]!
    const pulses=makePattern(2,4)
    pulses.notes.push(stepNote(p.channels[0]!.id,0,53,3))
    p.patterns.push(pulses)
    p.clips=[
      {id:'a',track:0,pattern:main.id,start:4,length:30,offset:4},
      {id:'b',track:1,pattern:pulses.id,start:16,length:8,offset:2},
      {id:'c',track:2,pattern:pulses.id,start:16,length:8},
      {id:'d',track:3,pattern:pulses.id,start:16,length:8,muted:true},
    ]
    p.mutedTracks.push(2)
    const result=playlistGuide(p,main,18)
    if(typeof result==='string')throw new Error(result)
    expect(result.notes.map(n=>[n.start,Math.round(n.length)])).toEqual([[0,1],[2,3],[6,2]])
    expect(playlistGuide(p,main,7)).toMatch('No other patterns')
    p.automation=[{id:'t',insert:0,target:'tempo',points:[{step:0,value:0},{step:32,value:.5}]}]
    const ramp=playlistGuide(p,main,18)
    if(typeof ramp==='string')throw new Error(ramp)
    expect(ramp.notes.map(n=>[n.start,+n.length.toFixed(8)])).toEqual([[0,1],[2,3],[6,2]])
  })
})
