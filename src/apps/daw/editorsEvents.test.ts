// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { chTarget, projectedPoints } from './automation'
import { valueAt, type Curve } from './curve'
import { audioPlan, copyAudio } from './editorsAudio'
import {
  currentTarget, drawEvents, eventClipboard, pasteEvents, eraseEvents, eventClips, eventLane, eventLimits, eventPreview, eventRange, eventSlice, eventSnap, eventTargets, eventValue,
  interpolateEvents, pianoEvents, replaceEvents, scaleEvents, setEventData, shiftEvents, simplifyEvents, smoothEvents, usedTargets,
} from './editorsEvents'
import { mergePatterns } from './editorsMerge'
import { planTime } from './editorsTime'
import { placeAudio } from './media'
import { performanceProject } from './patternEvents'
import { parseProject } from './persistence'
import { change, newProject, startHistory, travel } from './project'
import { neutral } from './routingVfx'

const points:Curve=[{step:0,value:.2,shape:'curve',tension:.24},{step:8,value:.8,shape:'smooth'},{step:16,value:.1}]
const span={start:3,end:13}
function score(){
  const p=newProject(),a=p.patterns[0]!,c=p.channels[0]!
  a.length=16
  const spec=eventTargets(p,c.insert).find(t=>t.target===chTarget(c.id,'volume'))!
  return {p,a,c,spec}
}
const roundTrip=(p:unknown)=>parseProject(JSON.parse(JSON.stringify(p)))

describe('Pattern Event editor',()=>{
  it('projects controller-only clips with the exact start, held tail and short peaks',()=>{
    const {p,a,spec}=score()
    expect(eventPreview(a)).toBe('')
    setEventData(p,a.id,spec,[{step:4,value:0,shape:'hold'},{step:5.02,value:1},{step:5.03,value:0}])
    const preview=eventPreview(a)
    expect(preview).toMatch(/^M4 100V93/)
    expect(preview).toContain('L5 3')
    expect(preview).toMatch(/L16 93V100Z$/)
    setEventData(p,a.id,spec,Array.from({length:50000},(_,i)=>({step:i/50000*16,value:i%2})))
    expect(eventPreview(a).length).toBeLessThan(1800)
  })
  it('binds to current channel and globals, coalesces gestures and omits empty lanes',()=>{
    const {p,a,c,spec}=score()
    expect(currentTarget(a,c)).toEqual({insert:c.insert,target:spec.target})
    expect(eventTargets(p,0).map(t=>t.target)).toEqual(expect.arrayContaining(['tempo','masterPitch','swing']))
    const h=change(startHistory(p),d=>setEventData(d,a.id,spec,points),'drag')
    const next=change(h,d=>setEventData(d,a.id,spec,[...points,{step:18,value:.6}],18),'drag')
    const result=roundTrip(next.current),pat=result.patterns[0]!
    expect(usedTargets(result,pat)).toEqual([spec])
    expect(currentTarget(pat)).toMatchObject({target:spec.target,insert:c.insert})
    expect(pat.length).toBe(18)
    expect(eventLane(pat,spec)?.points).toHaveLength(4)
    expect(h.current.patterns[0]!.events![0]!.points).toHaveLength(3)
    expect(travel(next,false).current.patterns[0]!.events).toBeUndefined()
    expect(travel(travel(next,false),true).current).toEqual(next.current)
    const removed=change(next,d=>setEventData(d,a.id,spec,[]))
    expect(removed.current.patterns[0]!.events).toBeUndefined()
    expect(eventLimits(p,a,spec,Array(50001).fill(points[0]))).toMatch(/50,000/)
  })
  it('offers inactive Piano roll controls before the first event and matches the mixer defaults',()=>{
    const {p,a,c}=score()
    const quick=pianoEvents(p,c)
    const all=eventTargets(p,c.insert)
    for(const t of quick)expect(all.find(item=>item.target===t.target)).toMatchObject({
      insert:t.insert,initial:t.initial,center:t.center,
    })
    expect(quick.find(t=>t.target===chTarget(c.id,'bend'))?.initial).toBe(.5)
    expect(a.events).toBeUndefined()
    const first=quick[0]!
    setEventData(p,a.id,first,[{step:0,value:first.initial}])
    expect(usedTargets(p,a)).toEqual([first])
  })
  it('copies and replaces cropped curves without changing either side',()=>{
    const {p}=score()
    const cut=eventSlice(p,points,span,.5)
    expect(cut.length).toBe(10)
    const pasted=replaceEvents(p,points,span,cut.points.map(n=>({...n,step:n.step+span.start})),.5)
    const inverted=scaleEvents(p,points,{...neutral,invert:true},.5,span)
    for(let t=0;t<=16;t+=.25) {
      const level=valueAt(points,t)
      expect(valueAt(pasted,t)).toBeCloseTo(level,3)
      const flip=t>=3&&t<13
      if(flip)expect(valueAt(cut.points,t-3)).toBeCloseTo(level,3)
      expect(valueAt(inverted,t)).toBeCloseTo(flip?1-level:level,3)
    }
  })
  it('holds until the first gesture, coalesces dense linear events and restores erased levels',()=>{
    const stroke:Curve=[{step:4,value:.2},{step:6,value:.5},{step:8,value:.8}]
    const result=drawEvents([],stroke,.1)
    expect(eventValue(stroke,2,.1)).toBe(.1)
    expect(valueAt(result,3.99)).toBe(.1)
    expect(valueAt(result,5)).toBeCloseTo(.35)
    const clear=eraseEvents(result,{start:5,end:8},16,0)
    expect(valueAt(clear,7)).toBeCloseTo(.35)
    expect(valueAt(clear,8)).toBe(.8)
    expect(eraseEvents(result,{start:0,end:16},16,0)).toHaveLength(0)
    expect(simplifyEvents(stroke,.0001)).toHaveLength(2)
    expect(smoothEvents(stroke)[1]).toMatchObject({shape:'smooth',value:.5})
    const over=interpolateEvents(points,span,.1)
    expect(valueAt(over,8)).toBeCloseTo((valueAt(points,3)+valueAt(points,13))*.5)
    expect(eventRange(16,16,2,16)).toEqual({start:14,end:16})
  })
  it('shifts only channel-linked and deliberately active event targets with a Piano roll time edit',()=>{
    const {p,a,c,spec}=score()
    setEventData(p,a.id,spec,points)
    const tempo={insert:0,target:'tempo' as const}
    setEventData(p,a.id,tempo,points)
    setEventData(p,a.id,{insert:0,target:'volume'},points)
    const apply=planTime(p,{start:3,end:5},'insert',{channel:c.id,pattern:a.id,event:tempo})
    if(typeof apply==='string')throw new Error(apply)
    const pat=roundTrip(change(startHistory(p),apply).current).patterns[0]!
    expect(pat.events!.map(row=>row.points.at(-1)!.step)).toEqual([18,18,16])
    expect(pat.length).toBe(18)
    const delayed=[{step:15,value:.8}]
    expect(shiftEvents(delayed,span,false)[0]!.step).toBe(5)
    expect(shiftEvents(delayed,span,true)[0]!.step).toBe(25)
    expect(shiftEvents(delayed,{start:1,end:16},false)).toEqual([])
  })
  it('places every repeat of a cropped source, retaining mute, trim and channel automation',()=>{
    const {p,a,spec}=score()
    setEventData(p,a.id,spec,points)
    p.clips=[
      {id:'a',start:2,offset:6,length:21,pattern:a.id,track:0},
      {id:'b',start:24,length:16,pattern:a.id,track:1},
    ]
    p.mutedTracks=[1]
    const result=eventClips(p,a,spec,{anchor:'clips',span,tolerance:0,remove:false})
    if(typeof result==='string')throw new Error(result)
    const next=roundTrip(change(startHistory(p),result.apply).current)
    const lane=next.automation[0]!
    expect(lane.clips!.map(c=>[c.start,c.length,c.offset,!!c.muted])).toEqual([[2,7,3,false],[15,8,0,false],[27,10,0,true]])
    const song=projectedPoints(next,lane)
    expect(valueAt(song,2)).toBeCloseTo(valueAt(points,6),3)
    expect(valueAt(song,18)).toBeCloseTo(valueAt(points,6),3)
    const second=eventClips(next,next.patterns[0]!,spec,{anchor:40,tolerance:0,remove:true})
    if(typeof second==='string')throw new Error(second)
    const final=roundTrip(change(startHistory(next),second.apply).current)
    expect(final.patterns[0]!.events).toBeUndefined()
    expect(final.automation[0]!.clips!.at(-1)!.points).toHaveLength(3)
    expect(final.automation[0]!.points).toEqual(lane.points)
    expect(next.automation[0]!.clips).toHaveLength(3)
    delete lane.clips
    expect(eventClips(next,next.patterns[0]!,spec,{anchor:40,tolerance:0,remove:false})).toMatch(/continuous/)
  })
  it('prints trimmed, repeated and overlapping event data to a merged pattern matching playback',()=>{
    const {p,a,spec}=score()
    setEventData(p,a.id,spec,points)
    p.clips=[
      {id:'a',start:5,offset:3,length:31,pattern:a.id,track:0},
      {id:'b',start:15,length:6,pattern:a.id,track:1},
    ]
    const view=performanceProject(p,'song')
    const expected=projectedPoints(view,view.automation[0]!)
    const plan=mergePatterns(p,new Set(['a','b']))
    if(typeof plan==='string')throw new Error(plan)
    const result=roundTrip(change(startHistory(p),plan.apply).current)
    const merged=result.patterns.at(-1)!.events![0]!
    expect(merged.id).not.toBe(a.events![0]!.id)
    for(let t=0;t<31;t+=.125)expect(valueAt(merged.points,t)).toBeCloseTo(valueAt(expected,t+5),5)
  })
  it('keeps events on the correct audio channel and retimes them during stretching',()=>{
    const p=newProject()
    p.bpm=120
    const c=placeAudio(p,{duration:2,sample:'data:audio/wav;base64,AAA=',filename:'Voice.wav',peaks:[.1,.3,.7,.8]},{track:3,step:8})
    const a=p.patterns.at(-1)!
    setEventData(p,a.id,{insert:c.insert,target:chTarget(c.id,'volume')},points)
    const op=audioPlan(p,a,c,p.clips[0]).resize(8,false,'stretch')
    if(typeof op==='string')throw new Error(op)
    const changed=roundTrip(change(startHistory(p),op).current)
    const row=changed.patterns.at(-1)!
    expect(row.events![0]!.points.map(n=>n.step)).toEqual([0,4,8])
    copyAudio(changed,row,c,'copy')
    const clone=roundTrip(changed)
    expect(clone.patterns.at(-1)!.events![0]!.target).toBe(chTarget(clone.channels.at(-1)!.id,'volume'))
  })
})

it('follows global snap or adapts the cell and line grid to local zoom',()=>{
  expect(eventSnap('main',1/3,20,4,16)).toBe(1/3)
  expect(eventSnap('line',1,64,4,16)).toBe(.125)
  expect(eventSnap('cell',1,2,4,16)).toBe(4)
  expect(eventSnap('cell',1,.1,2,6)).toBe(96)
  expect(eventSnap(0,1,12,4,16)).toBe(0)
})

describe('shared event clipboard',()=>{
  it('copies a bounded curve between editors and leaves notes and source points untouched',()=>{
    const {p,a,spec,c}=score()
    const before=structuredClone(a.notes)
    const old=structuredClone(points)
    setEventData(p,a.id,spec,points)
    const pan=eventTargets(p,c.insert).find(t=>t.target===chTarget(c.id,'pan'))!
    eventClipboard.current=eventSlice(p,points,span,spec.initial)
    const result=pasteEvents(p,[],eventClipboard.current,12,pan.initial)
    if(typeof result==='string')throw Error(result)
    expect(result.length).toBe(22)
    expect(result.range).toEqual({start:12,end:22})
    setEventData(p,a.id,pan,result.points,result.length)
    expect(a.length).toBe(22)
    expect(a.notes).toEqual(before)
    expect(eventLane(a,spec)?.points).toEqual(old)
    const copied=eventLane(a,pan)!.points
    for(const t of [0,2,5,7])expect(valueAt(copied,12+t)).toBeCloseTo(valueAt(points,span.start+t),2)
    expect(typeof pasteEvents(p,points,eventClipboard.current,999999,pan.initial)).toBe('string')
    eventClipboard.current=undefined
  })
})
