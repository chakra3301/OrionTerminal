// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { extractArrangement } from './editorsArrangement'
import { loopMarkers, moveRegion } from './editorsRegions'
import { clearChange, markChange, markerText } from './editorsMarkerTools'
import { linkPattern } from './editorsMerge'
import { meterMap } from './editorsMeter'
import { repeatSource } from './editorsSources'
import { songEnd } from './model'
import { parseProject } from './persistence'
import { change, newProject, startHistory, travel } from './project'

function song(){
  const p=newProject()
  const pattern=p.patterns[0]!.id
  p.clips=[{id:'a',track:0,start:2,length:4,pattern},{id:'b',track:1,start:6,length:8,pattern}]
  p.automation=[{id:'vol',target:'volume',insert:1,points:[{step:0,value:.8}],
    clips:[{id:'c',track:2,start:2,length:4,points:[{step:0,value:.5}]}]}]
  p.markers=[{id:'short',step:2,color:'#aa4466',name:'Verse'},
    {id:'long',step:6,color:'#66aa88',name:'Chorus',songLoop:true},
    {id:'pat',step:1,color:'#aaaaaa',name:'Chop',pattern}]
  return p
}
const validate=(p:unknown)=>parseProject(JSON.parse(JSON.stringify(p)))

describe('Marker regions',()=>{
  it('places one song loop, keeping labels, and extends a render past the final clip',()=>{
    const p=song()
    p.markers=loopMarkers(p,24)
    expect(songEnd(p)).toBe(24)
    expect(p.markers?.filter(m=>m.songLoop).map(m=>m.step)).toEqual([24])
    p.markers=loopMarkers(p,2)
    expect(p.markers?.filter(m=>m.songLoop).map(m=>m.name)).toEqual(['Verse'])
    expect(validate(p).markers![1]!.name).toBe('Chorus')
    expect(songEnd(p)).toBe(14)
    expect(loopMarkers(p,2)?.some(m=>m.songLoop)).toBe(false)
    expect(loopMarkers(p,1,p.markers![2])).toBeUndefined()
  })
  it('swaps adjacent regions of unequal length with their automation and leaves Piano roll flags in place',()=>{
    const p=song()
    const plan=moveRegion(p,14,2,'right')
    if(typeof plan==='string')throw Error(plan)
    const h=change(startHistory(p),plan.apply)
    const out=validate(h.current)
    expect(out.markers?.map(m=>m.step)).toEqual([10,2,1])
    expect(out.automation[0]?.clips?.[0]?.start).toBe(10)
    expect(out.clips.find(c=>c.id==='b')?.start).toBe(2)
    expect(travel(h,false).current).toEqual(p)
    const undo=moveRegion(out,14,10,'left')
    if(typeof undo==='string')throw Error(undo)
    undo.apply(out)
    expect(validate(out)).toEqual(validate(p))
  })
  it('duplicates the marker and placements with fresh IDs, keeping one loop marker',()=>{
    const p=song()
    const plan=moveRegion(p,14,2,'duplicate')
    if(typeof plan==='string')throw Error(plan)
    plan.apply(p)
    const out=validate(p)
    expect(out.markers?.map(m=>m.step)).toEqual([2,6,10,1])
    expect(out.automation[0]?.clips?.map(c=>c.start)).toEqual([2,6])
    expect(out.clips.find(c=>c.id==='b')?.start).toBe(10)
    expect(plan.ids.size).toBe(2)
  })
  it('preserves pattern markers through Make unique, and the active song meter and key during extraction',()=>{
    const p=song(),a=p.patterns[0]!
    const clone=linkPattern(p,new Set(['a']),a,true)
    if(typeof clone==='string')throw Error(clone)
    clone.apply(p)
    expect(p.markers!.find(m=>m.pattern===clone.pattern)?.name).toBe('Chop')
    p.markers=markChange(p,{step:2,kind:'signature'},{signature:{numerator:6,denominator:8}})
    p.markers=markChange(p,{step:2,kind:'key'},{key:{root:1,minor:false}})
    const extract=extractArrangement(p,{start:4,end:11})
    if(typeof extract==='string')throw Error(extract)
    extract(p,'Excerpt')
    const meter=meterMap(validate(p))
    expect(meter.at(0).signature).toEqual({numerator:6,denominator:8})
    expect(meter.keyAt(0)).toEqual({root:1,minor:false})
    const marker=p.alternates![0]!.markers![0]!
    clearChange(marker,'signature')
    expect(markerText(marker)).toBe('C♯ major · Verse')
  })
  it('turns a long single-trigger clip into linked, offset-aware repetitions',()=>{
    const p=song(),a=p.patterns[0]!
    a.length=4
    p.triggerPatterns=true
    const clips=repeatSource(p,{...p.clips[0]!,offset:1,length:10},a)
    if(typeof clips==='string')throw Error(clips)
    expect(clips.map(c=>[c.start,c.offset,c.length])).toEqual([[2,1,3],[5,0,4],[9,0,3]])
    expect(new Set(clips.map(c=>c.id)).size).toBe(3)
    expect(clips.every(c=>c.pattern===a.id)).toBe(true)
  })
})
