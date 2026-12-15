// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { compileScore,cycleOffset,loopStep,retargetScore,visitBeats,visitWindow } from './audioPlan'
import { projectedPoints } from './automation'
import { valueAt } from './curve'
import { performanceProject } from './patternEvents'
import { parseProject } from './persistence'
import { change, newProject, startHistory, stepNote } from './project'
import type { Project, TimeMarker } from './model'

const marker=(step:number):TimeMarker=>({id:String(step),step,color:'#ff8800',name:'Marker '+step})
function make() {
  const p=newProject(),a=p.patterns[0]!,c=p.channels[0]!
  p.triggerPatterns=true
  p.chaseNotes=false
  p.bpm=120
  a.length=8
  a.notes=[stepNote(c.id,0,69,3),stepNote(c.id,4,81,4)]
  p.clips=[{id:'one',pattern:a.id,start:0,track:0,length:8},{id:'two',pattern:a.id,start:8,track:0,length:16,offset:1}]
  return p
}
function notes(p:Project) {
  const score=compileScore(p,'song',p.patterns[0]!.id)
  const hits:number[][]=[]
  for(let j=0;j<score.span.end;j+=.5)visitWindow(score,j,j+.5,j===0,
    (_c,n,step,elapsed,duration)=>hits.push([n.pitch,step,elapsed,duration]))
  return hits
}

describe('Playlist playback behavior',()=>{
  it('only launches notes present within a single trimmed block, and lets them release',()=>{
    const p=make()
    p.clips[0]!.length=1
    expect(notes(p)).toEqual([[69,0,0,.375],[81,11,0,.5]])
    p.clips[1]!.offset=9
    expect(notes(p)).toEqual([[69,0,0,.375]])
    p.clips[1]!.offset=3
    p.clips[1]!.length=1
    expect(notes(p)).toEqual([[69,0,0,.375]])
  })
  it('retains earlier repeating project behavior and reschedules when changing the option',()=>{
    const p=make(),old={...p,triggerPatterns:undefined}
    expect(notes(old).map(h=>h[1])).toEqual([0,4,11,15,19,23])
    expect(notes(p).map(h=>h[1])).toEqual([0,4,11])
    expect(retargetScore(compileScore(old,'song',''),old,p)).toBeUndefined()
    expect(notes({...p,chaseNotes:true})[2]).toEqual([69,8,.125,.25])
  })
  it('preserves fractional audio clip loops and crops the last one at its boundary',()=>{
    const p=make(),c=p.channels[0]!,a=p.patterns[0]!
    c.voice='sample'
    c.audioClip=true
    a.length=3
    a.notes=[stepNote(c.id,0,60,2.5,1)]
    p.clips=[{...p.clips[0]!,length:6,offset:.5}]
    expect(notes(p)).toEqual([[60,0,.0625,.25],[60,2,0,.3125],[60,4.5,0,.1875]])
  })
  it('ignores pattern events beyond the end of a one-shot source',()=>{
    const p=make()
    p.patterns[0]!.events=[{id:'gain',insert:0,target:'volume',points:[{step:0,value:.3},{step:4,value:.7}]}]
    const v=performanceProject(p,'song')
    const curve=projectedPoints(v,v.automation[0]!)
    expect(valueAt(curve,8)).toBeCloseTo(.4)
    expect(valueAt(curve,16)).toBeCloseTo(.7)
    expect(valueAt(curve,23)).toBeCloseTo(.7)
  })
  it('plays the intro once before looping through a tempo change, including across short lookahead windows',()=>{
    const p=make()
    p.markers=[{...marker(16),songLoop:true}]
    p.automation=[{insert:0,id:'bpm',target:'tempo',points:[{step:0,value:110/512,shape:'hold'},{step:20,value:50/512}]}]
    const {cycles,span}=compileScore(p,'song','')
    expect(span).toEqual({start:0,end:24,repeat:16})
    expect(cycles.duration).toBeCloseTo(1.5)
    expect(cycles.time(24)).toBeCloseTo(3.5)
    expect(cycles.time(28)).toBeCloseTo(4)
    expect(cycles.step(5.25)).toBeCloseTo(34)
    expect(loopStep(1,span,true)).toBe(1)
    expect(loopStep(24,span,true)).toBe(16)
    expect(loopStep(32,span,true)).toBe(16)
    expect(loopStep(32,span,false)).toBe(24)
    expect([0,1,8,16,23.99,24,25,31,32,34].map(s=>cycleOffset(s,span))).toEqual([0,0,0,0,0,8,8,8,16,16])
    const selected=compileScore(p,'song','',{start:0,end:8})
    expect(selected.span.repeat).toBeUndefined()
    expect(loopStep(8,selected.span,true)).toBe(0)
  })
  it('reserves render time after the last clip when the song loop is past it',()=>{
    const p=make()
    p.markers=[{...marker(36),songLoop:true}]
    const {span,clock}=compileScore(p,'song','')
    expect(span).toEqual({start:0,end:36})
    expect(clock.time(span.end)).toBe(4.5)
  })
  it('accents the new bar at a time signature marker and maintains independent pattern meters',()=>{
    const p=make()
    const pat=p.patterns[0]!.id
    p.markers=[{...marker(6),signature:{numerator:3,denominator:8},key:{root:5,minor:true}},
      {...marker(2),pattern:pat,signature:{numerator:5,denominator:16}}]
    const song=compileScore(p,'song',pat),pattern=compileScore(p,'pattern',pat)
    const beats:number[]=[]
    for(const [s,t] of [[0,3],[3,6],[6,8.2],[8.2,14]] as const)
      visitBeats(song.meter,s,t,(at,accent)=>beats.push(at*(accent?-1:1)))
    expect(beats).toEqual([-0,4,-6,8,10,-12])
    expect(pattern.meter.at(4).beat).toBe(1)
    const next=change(startHistory(p),d=>{
      d.markers![0]!.signature!.numerator=7
      d.markers![0]!.key!.root=11
    }).current
    expect(p.markers[0]!.signature!.numerator).toBe(3)
    expect(p.markers[0]!.key!.root).toBe(5)
    parseProject(next)
    for(const invalid of [{key:{root:15,minor:true}},{songLoop:true,pattern:pat},{signature:{numerator:4,denominator:6}}])
      expect(()=>parseProject({...p,markers:[{...marker(0),...invalid}]})).toThrow()
  })
})
