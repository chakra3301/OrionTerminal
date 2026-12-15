// @vitest-environment node
import { describe, it, expect } from 'vitest'
import { projectedPoints } from './automation'
import { valueAt } from './curve'
import { writeCurve } from './audioAutomation'
import { performanceProject } from './patternEvents'
import { LiveEvents } from './liveEvents'
import { baseScore } from './liveSequence'
import { makePattern, type Automation, type Clip } from './model'
import { newProject } from './project'

const lane=(value=.8,start=0):Automation=>({id:'ev',target:'pan',insert:0,
  points:[{step:start,value},{step:8,value:.2}]})
const clip=(pattern:string,start=0,track=0):Clip=>({id:pattern+':'+start,pattern,start,track,length:8})
function setup() {
  const p=newProject()
  p.patterns=[makePattern(1,8),makePattern(2,8)]
  const [a,b]=p.patterns as [typeof p.patterns[number],typeof p.patterns[number]]
  a.events=[lane()]
  b.events=[{...lane(.4,1),id:'delayed'}]
  return {p,a,b}
}
describe('Live pattern events',()=>{
  it('binds once and writes the launched pad to the same mixer buffer, without editing source data',()=>{
    const {p,a}=setup()
    const copy=JSON.stringify(p)
    const live=new LiveEvents(p)
    const points=projectedPoints(live.project,live.project.automation[0]!)
    const c=clip(a.id,2)
    live.window([c],1.9)
    const sent:number[][]=[]
    writeCurve({points,set:(v,t)=>sent.push([+v.toFixed(5),+t.toFixed(5)])},2,4,9,.125)
    expect(sent[0]).toEqual([.8,9])
    expect(sent.at(-1)).toEqual([.65,9.25])
    const knot=points.at(-1)
    live.window([c],4)
    expect(points.at(-1)).toBe(knot)
    expect(JSON.stringify(p)).toBe(copy)
  })
  it('cuts in place, holds between pads and restores an exposed lower event',()=>{
    const {p,a,b}=setup()
    const live=new LiveEvents(p)
    const read=(step:number)=>valueAt(live.project.automation[0]!.points,step)
    const first=clip(a.id)
    live.window([first],0)
    first.length=2
    live.window([first],1.8)
    expect(read(4)).toBeCloseTo(.65)
    live.window([],2.1)
    expect(read(4)).toBeCloseTo(.65)
    const second=clip(b.id,4)
    live.window([second],3.9)
    expect(read(4.9)).toBeCloseTo(.65)
    expect(read(5)).toBeCloseTo(.4)
    const overlay={...clip(a.id,6,1),length:.5}
    live.window([second,overlay],5.9)
    expect(read(6)).toBeCloseTo(.8)
    expect(read(7)).toBeCloseTo(.4-.2*2/7)
  })
  it('matches the captured song with offsets, mute, loops and placed automation priority',()=>{
    const {p,a,b}=setup()
    p.mutedTracks=[2]
    p.automation=[{...lane(.9),id:'overlay',clips:[{id:'priority',start:5,track:3,length:2}]}]
    const parts=[{...clip(a.id),offset:3,length:16},clip(b.id,4,2),clip(b.id,11,1)]
    const live=new LiveEvents(p)
    const saved=performanceProject({...p,clips:parts},'song')
    const expected=projectedPoints(saved,saved.automation[0]!)
    for(let step=0;step<22;step+=.125){
      live.window(parts.filter(c=>c.start<=step&&c.start+c.length>step),step)
      const real=valueAt(live.project.automation[0]!.points,step)
      expect(real,'step '+step).toBeCloseTo(valueAt(expected,step))
    }
    expect(p.automation[0]!.clips).toHaveLength(1)
  })
  it('keeps continuous Playlist control and an independent launch clock, while applying pad swing',()=>{
    const {p,a}=setup()
    p.automation=[{...lane(.4),id:'playlist'}]
    a.events!.push({...lane(.9),id:'tempo',target:'tempo'},{...lane(.8),id:'swing',target:'swing'})
    p.clips=[clip(a.id)]
    const live=new LiveEvents(p)
    const score=baseScore(live.project)
    live.window(p.clips,0)
    expect(score.clock.bpm(0)).toBe(p.bpm)
    expect(live.project.automation[0]).toBe(p.automation[0])
    expect(valueAt(score.swing!,0)).toBe(.8)
  })
})
