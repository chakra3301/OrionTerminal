// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { valueAt } from './curve'
import { compose, settings } from './editorsCompose'
import { lfo, lfoPoints, localWindow, oscillator, replaceWindow } from './editorsLfo'
import { newProject, stepNote } from './project'
import { parseProject } from './persistence'
import type { Automation } from './model'

describe('Shared LFO for Piano roll and Playlist',()=>{
  it('integrates changing speed, with exact cycle inversion for accelerating and slowing shapes',()=>{
    for(const periodB of [2,4,16]) {
      const s={...oscillator(),ramp:true,phase:90,periodB}
      const osc=lfo(s,16)
      expect(osc.cycles).toBeCloseTo(2+8/periodB)
      expect(osc.time(osc.origin+osc.cycles)).toBeCloseTo(1)
      expect(osc.value(0)).toBeCloseTo(.75)
      expect(osc.value(1)).toBeCloseTo(.5)
      const points=lfoPoints(s,{start:0,end:16})!
      for(let i=0;i<160;i++)expect(valueAt(points,i/10)).toBeCloseTo(osc.value(i/160),2)
    }
  })
  it('uses exact coincident transitions on saw and pulse waves and bounds pathological lengths',()=>{
    const saw={...oscillator(),wave:'Saw down' as const}
    const area={start:6,end:14}
    expect(lfoPoints(saw,area)).toEqual([{step:6,value:.75},{step:10,value:.25},{step:10,value:.75},{step:14,value:.25}])
    const square=lfoPoints({...saw,wave:'Square'},area)!
    expect(valueAt(square,7.99999)).toBe(.75)
    expect(valueAt(square,8)).toBe(.25)
    expect(valueAt(square,10)).toBe(.75)
    expect(lfoPoints(saw,{start:0,end:1e6})).toBeUndefined()
  })
  it('samples property values at note starts, respecting range, blend and original note data',()=>{
    const notes=[0,1,2,3,4,5].map(t=>stepNote('s',t))
    const s={...settings('LFO',1,0,'Chromatic',false),control:'pan' as const,strength:50}
    const next=compose(notes,s,'s',16,undefined,{start:1,end:5})!
    expect(next[0]).toBe(notes[0])
    expect(next[2]!.pan).toBeCloseTo(.25)
    expect(next[4]!.pan).toBeCloseTo(-.25)
    expect(next[5]).toBe(notes[5])
    expect(notes[2]).not.toHaveProperty('pan')
  })
  it('maps trimmed clips back into their sources and preserves the surrounding curve and project validation',()=>{
    const project=newProject()
    const clip={id:'c',start:8,track:0,length:12,offset:1}
    const lane:Automation={id:'v',target:'volume',insert:0,clips:[clip],
      points:[{step:0,value:.2,shape:'curve',tension:.25},{step:16,value:.9}]}
    expect(localWindow(clip,{start:0,end:1})).toBeUndefined()
    const span=localWindow(clip,{start:10,end:14})!
    expect(span).toEqual({start:3,end:7})
    const next=replaceWindow(project,lane,span,lfoPoints(oscillator(),span)!,0)
    for(const time of [0,1,2.9,7,10,14,16])expect(valueAt(next,time)).toBeCloseTo(valueAt(lane.points,time),6)
    expect(valueAt(next,4)).toBeCloseTo(.75)
    project.automation.push({...lane,points:next})
    expect(parseProject(JSON.parse(JSON.stringify(project))).automation[0]!.points.length).toBe(next.length)
  })
})
