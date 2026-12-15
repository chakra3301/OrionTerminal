// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { keyContext, highlights } from './editorsGrid'
import { addFlags, markerText, markChange } from './editorsMarkerTools'
import { barFlags, meterMap } from './editorsMeter'
import { parseProject } from './persistence'
import { newProject } from './project'

describe('Playlist and Piano roll signatures',()=>{
  it('supports independent meter changes with partial bars and bounded selection restore',()=>{
    const p=newProject()
    const pattern=p.patterns[0]!.id
    p.markers=markChange(p,{kind:'signature',step:5,pattern,end:17},{signature:{numerator:3,denominator:8}})
    const map=meterMap(parseProject(JSON.parse(JSON.stringify(p))),pattern)
    expect(map.at(4)).toMatchObject({start:0,index:0,bar:16,next:5})
    expect(map.at(11)).toMatchObject({start:11,index:2,bar:6,next:17,beat:2})
    expect(map.at(21)).toMatchObject({start:17,index:3,bar:16,next:33})
    expect(map.label(13)).toBe('3:02:00')
    expect(map.labels(0,34,20).map(n=>n.step)).toEqual([0,5,11,17,33])
    expect(map.quantize(12.6,4)).toBe(13)
    expect(map.quantize(12.6,4,true)).toBe(11)
    expect(map.quantize(10.6,16)).toBe(11)
    expect(meterMap(p).label(16)).toBe('2:01:00')
    expect(map.labels(0,1e6,.001).length).toBeLessThan(50)
    expect(barFlags(map,1,34,2)).toEqual([1,11,33])
    expect(barFlags(map,1,33,4)).toEqual([1])
    expect(barFlags(map,0,1e6,8)).toHaveLength(1025)
  })
  it('uses the imported project timebase for unsnapped edits and labels',()=>{
    expect(meterMap({}).ticksPerStep).toBe(240)
    expect(meterMap({ppq:96}).ticksPerStep).toBe(24)
    const map=meterMap({ppq:960})
    expect(map.quantize(4.125,0)).toBe(4.125)
    expect(map.quantize(1/240,0)).toBeCloseTo(1/240)
    expect(map.label(4.125)).toBe('1:02:30')
    expect(map.label(7.999)).toBe('1:02:959')
  })
  it.each([1,24,96,192,960,65535])('keeps one tick and the last editable step finite at %i PPQ',ppq=>{
    const map=meterMap({ppq})
    const tick=4/ppq
    expect(map.quantize(.49*tick,0)).toBe(0)
    expect(map.quantize(.51*tick,0)).toBeCloseTo(tick,10)
    expect(map.quantize(1e6-.51*tick,0)).toBeCloseTo(1e6-tick,8)
    expect(map.label(1e6)).toBe('62501:01:00')
  })
  it('keeps simultaneous meter and key changes on one flag, enabling key guides and local snap',()=>{
    const p=newProject()
    const pattern=p.patterns[0]!.id
    p.markers=markChange(p,{kind:'signature',pattern,step:4},{signature:{numerator:7,denominator:8}})
    p.markers=markChange(p,{kind:'key',pattern,step:4},{key:{root:4,minor:true}})
    expect(p.markers).toHaveLength(1)
    expect(markerText(p.markers![0]!)).toBe('7/8 · E minor')
    const map=meterMap(p,pattern)
    expect(keyContext(map,3,0,'Major',true)).toEqual({root:0,scale:'Major'})
    expect(keyContext(map,4,0,'Major',true)).toEqual({root:4,scale:'Natural minor'})
    expect(keyContext(map,5,0,'Major',false)).toEqual({root:0,scale:'Major'})
    expect(highlights(map,0,16,10,0,'Chromatic')[5]).toContain('#304b56 40px 160px')
  })
  it('avoids duplicate markers and respects shared markers in every arrangement',()=>{
    const p=newProject()
    const pattern=p.patterns[0]!.id
    p.markers=addFlags(p,pattern,[1,1,4])
    expect(addFlags(p,pattern,[1,2,3,4])!.map(m=>m.step)).toEqual([2,3])
    p.alternates=[{id:'alt',name:'Another',markers:Array(1022).fill(p.markers![0]),clips:[],automation:[],mutedTracks:[]}]
    expect(addFlags(p,pattern,[8])).toBeUndefined()
    expect(addFlags(p,undefined,[8])).toHaveLength(1)
  })
})
