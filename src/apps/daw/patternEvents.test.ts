// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { changeMixer, chTarget, projectedPoints, normalized, swapTargets, fxTarget } from './automation'
import { valueAt } from './curve'
import { compileScore } from './audioPlan'
import { performanceProject, usesAutomation } from './patternEvents'
import { change, cloneProject, copyPattern, newProject, resizePattern, splitChannels, startHistory, stepNote, travel } from './project'
import { parseProject } from './persistence'
import { songEnd, type Project, type Automation } from './model'
import { tempoMap } from './tempo'

const lane=():Automation=>({id:'event',insert:1,target:'volume',points:[{step:0,value:0},{step:8,value:1}]})
function setup() {
  const p=newProject(),a=p.patterns[0]!
  a.length=8
  a.events=[lane()]
  p.clips=[{id:'sample',pattern:a.id,track:1,start:4,length:16,offset:2}]
  return p
}
function sample(p:Project,mode:'song'|'pattern'='song'){
  const view=performanceProject(p,mode,p.patterns[0]!.id)
  const curve=projectedPoints(view,view.automation[0]!)
  return (step:number)=>valueAt(curve,step)
}

describe('pattern events',()=>{
  it('uses the source offset, loops and holds in gaps without mutating the source',()=>{
    const p=setup(),original=JSON.stringify(p)
    const at=sample(p)
    expect(at(0)).toBe(normalized('volume',p.inserts[1]!.volume))
    expect(at(4)).toBe(.25)
    expect(at(9.9)).toBeCloseTo(.9875)
    expect(at(10)).toBe(0)
    expect(at(13)).toBe(.375)
    expect(at(20)).toBe(.25)
    expect(at(21)).toBe(.25)
    expect(songEnd(performanceProject(p,'song'))).toBe(20)
    expect(JSON.stringify(p)).toBe(original)
  })
  it('lets active automation clips override, with the current pattern phase on resume',()=>{
    const p=setup()
    p.automation=[{...lane(),id:'playlist',points:[{step:0,value:.51}],clips:[
      {id:'one',start:3,length:4,track:3},{id:'two',start:12,length:3,track:4,muted:true}]}]
    const at=sample(p)
    expect(at(6)).toBe(.51)
    expect(at(7)).toBe(.625)
    expect(at(12)).toBe(.25)
    expect(sample({...p,mutedTracks:[3]})(6)).toBe(.5)
    expect(sample({...p,mutedTracks:[1]})(13)).toBe(.51)
    expect(sample({...p,mutedTracks:[1]},'pattern')(6)).toBe(.75)
    expect(sample({...p,automation:[{...lane(),points:[{step:0,value:.8}]}]})(9)).toBe(.8)
  })
  it('switches between overlapping patterns before a repeated clip wraps',()=>{
    const p=setup()
    const b=copyPattern(p,p.patterns[0]!)
    b.events![0]!.points=[{step:0,value:.11}]
    p.clips.push({id:'foreground',pattern:b.id,track:2,start:8,length:6})
    const at=sample(p)
    expect(at(12)).toBe(.11)
    expect(at(14)).toBe(.5)
    expect(p.patterns[0]!.events![0]!.points).toHaveLength(2)
  })
  it('respects delayed first events, the pattern clock, beats and swing in both modes',()=>{
    const p=setup(),a=p.patterns[0]!
    p.bpm=120
    a.events=[{...lane(),insert:0,target:'tempo',points:[{step:4,value:(60-10)/512}]},
      {...lane(),id:'swing',insert:0,target:'swing'}]
    const pat=compileScore(p,'pattern',a.id)
    expect(pat.clock.time(8)).toBeCloseTo(1.5)
    expect(valueAt(pat.swing!,7)).toBeCloseTo(.875)
    expect(tempoMap(p,'song').time(10)).toBeCloseTo(1.75)
    expect(tempoMap(p,'pattern').time(8)).toBe(1)
    const view=performanceProject(p,'pattern',a.id)
    expect(usesAutomation({...view},'pattern')).toBe(true)
    expect(usesAutomation(p,'pattern')).toBe(false)
  })
  it('records one point per tick into the selected pattern and keeps undo isolated',()=>{
    const p=setup(),a=p.patterns[0]!
    const target={insert:1,target:'volume'} as const
    let h=startHistory(p)
    for(const v of [.2,.4,.6])h=change(h,d=>changeMixer(d,target,v,3.012,a.id),'wheel')
    expect(h.current.automation).toHaveLength(0)
    expect(h.current.patterns[0]!.events![0]!.points).toHaveLength(3)
    expect(sample(h.current,'pattern')(3)).toBeCloseTo(normalized('volume',.6))
    expect(travel(h,false).current).toEqual(p)
    const clone=cloneProject(h.current)
    resizePattern(clone,a.id,2)
    expect(clone.patterns[0]!.events![0]!.points).toHaveLength(1)
    expect(h.current.patterns[0]!.events![0]!.points).toHaveLength(3)
  })
  it('follows channel reroutes and effect slots, then safely drops invalid controls',()=>{
    const p=setup(),c=p.channels[0]!
    p.inserts[1]!.effects[0]={type:'delay',mix:.2,amount:.5,enabled:true}
    const fx=fxTarget(0,'delay','mix')
    p.patterns[0]!.events=[{...lane(),target:chTarget(c.id,'volume'),insert:c.insert},
      {...lane(),id:'fx',target:fx}]
    const h=change(startHistory(p),d=>{
      d.channels[0]!.insert=4
      const effects=d.inserts[1]!.effects
      effects[2]=effects[0]!
      effects[0]=null
      swapTargets(d,1,0,2)
    })
    const pat=h.current.patterns[0]!
    expect(pat.events![0]!.insert).toBe(4)
    expect(pat.events![1]!.target).toBe(fxTarget(2,'delay','mix'))
    expect(p.patterns[0]!.events![1]!.target).toBe(fx)
    const removed=change(h,d=>{d.inserts[1]!.effects[2]=null})
    expect(removed.current.patterns[0]!.events).toHaveLength(1)
    parseProject(removed.current)
  })
  it('splits channel events with their notes and leaves global events in one pattern',()=>{
    const p=setup(),a=p.patterns[0]!
    const c=p.channels[1]!
    a.notes=p.channels.slice(0,2).map(c=>stepNote(c.id,0))
    a.events!.push({...lane(),id:'second',target:chTarget(c.id,'pan'),insert:c.insert})
    splitChannels(p,a.id)
    expect(p.patterns.map(a=>a.events?.map(t=>t.target))).toEqual([['volume'],[chTarget(c.id,'pan')]])
    parseProject(p)
  })
  it('rejects malformed nested data, duplicates and an unreasonable repeated span',()=>{
    for(const invalid of [{insert:-1},{clips:[]},{points:[{step:9,value:.2}]},{points:[{step:0,value:Infinity}]}]) {
      const p=setup()
      Object.assign(p.patterns[0]!.events![0]!,invalid)
      expect(()=>parseProject(p)).toThrow()
    }
    const p=setup()
    p.patterns[0]!.events!.push({...lane(),id:'duplicate'})
    expect(()=>parseProject(p)).toThrow()
    p.patterns[0]!.events!.pop()
    p.clips[0]!.length=1_000_000
    expect(()=>sample(p)).toThrow(/Shorten/)
  })
})
