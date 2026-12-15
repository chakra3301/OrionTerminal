// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { chTarget, projectedPoints } from './automation'
import { valueAt } from './audioPlan'
import { assignPoints, clipSpan, freeTrack, placementCount, placeAutomation, playlistItems, updatePlaylist } from './editorsPlacement'
import { uniqueClips } from './editorsSelection'
import { moveTrack } from './editorsTools'
import { planTime } from './editorsTime'
import { split, transform, updateItems } from './editorsTimeline'
import { emptyProject, makeChannel, songLength, type Project } from './model'
import { change, startHistory, travel } from './project'

const mixer={insert:1,target:'volume'} as const
const clips=(p:Project)=>p.automation[0]!.clips!
const curve=(p:Project)=>projectedPoints(p,p.automation[0]!)

describe('Playlist automation placements',()=>{
  it('preserves legacy global lanes and converts them only when placed',()=>{
    const p=emptyProject()
    const points=[{step:0,value:.1},{step:32,value:.9}]
    p.automation=[{...mixer,id:'a',points}]
    expect(playlistItems(p)).toEqual([])
    expect(curve(p)).toEqual(points)
    const placement=placeAutomation(p,mixer)!
    expect(placement.length).toBe(32)
    expect(clipSpan(p.automation[0]!)).toBe(32)
    expect(placeAutomation(p,mixer)).toBe(placement)
    expect(placementCount(p)).toBe(1)
    expect(valueAt(curve(p),8)).toBeCloseTo(.3)
    updateItems(p,null,[],new Set([placement.id]))
    expect(clips(p)).toEqual([])
    expect(curve(p)).toEqual([])
    expect(p.automation[0]!.points).toEqual(points)
  })
  it('starts channel automation on the first empty audible track and follows the selection',()=>{
    const p=emptyProject()
    const channel=makeChannel('kick','Kick',1)
    p.channels.push(channel)
    p.clips=[{id:'test',track:0,start:0,length:16,pattern:p.patterns[0]!.id}]
    p.tracks={1:{name:'Bus',color:'#123456',collapsed:true},2:{name:'Sub',color:'#345678',grouped:true}}
    p.mutedTracks=[3]
    expect(freeTrack(p)).toBe(4)
    const target={insert:1,target:chTarget(channel.id,'volume')}
    const clip=placeAutomation(p,target,{start:10,end:28})!
    expect(clip).toMatchObject({start:10,length:18,track:4})
    expect(p.automation[0]!.points).toEqual([{step:0,value:channel.volume/1.25},{step:18,value:channel.volume/1.25}])
    expect(songLength(p)).toBe(32)
    moveTrack(p,4,3)
    expect(clips(p)[0]!.track).toBe(3)
    expect(p.mutedTracks).toEqual([4])
    p.mutedTracks=Array.from({length:500},(_,n)=>n)
    expect(freeTrack(p)).toBeUndefined()
    expect(curve(p)).toEqual([])
  })
  it('shares curve edits across repetitions and forks an independent source on Make unique',()=>{
    const p=emptyProject()
    const original=placeAutomation(p,mixer)!
    const lane=p.automation[0]!
    updateItems(p,null,[{...original,id:'copy',source:lane.id,start:24}])
    assignPoints(p,lane.id,original.id,[{step:0,value:.25},{step:16,value:.75}])
    expect(valueAt(curve(p),8)).toBeCloseTo(.5)
    expect(valueAt(curve(p),32)).toBeCloseTo(.5)
    const plan=uniqueClips(p,new Set(['copy']))
    if(!plan||typeof plan==='string')throw Error('Missing placement')
    const unique=change(startHistory(p),plan.apply)
    const next=change(unique,d=>assignPoints(d,lane.id,'copy',[{step:0,value:1}]))
    expect(valueAt(curve(next.current),32)).toBe(1)
    expect(valueAt(curve(next.current),8)).toBeCloseTo(.5)
    expect(valueAt(curve(travel(next,false).current),32)).toBeCloseTo(.5)
    expect(clips(p)[1]!.points).toBeUndefined()
  })
  it('trims and slips in local time without wrapping and keeps editor-only identifiers out of storage',()=>{
    const p=emptyProject()
    placeAutomation(p,mixer,{start:8,end:40})
    const c=playlistItems(p)[0]!
    const left=transform(c,5,'left',1,1/24)
    expect(left).toMatchObject({start:13,length:27,offset:5})
    expect(transform(left,9,'slip',1,1/24)).toMatchObject({offset:0})
    updateItems(p,null,split(left,20,1))
    expect(clips(p)).toMatchObject([{start:13,length:7,offset:5},{start:20,length:20,offset:12}])
    expect(clips(p).every(c=>!('source'in c))).toBe(true)
    expect(p.clips).toEqual([])
    updatePlaylist(p,[],()=>false)
    expect(playlistItems(p)).toEqual([])
  })
  it('splits placements without also cutting their source during a time edit',()=>{
    const p=emptyProject()
    placeAutomation(p,mixer)
    const plan=planTime(p,{start:4,end:8},'slice')
    if(typeof plan==='string')throw Error(plan)
    const h=change(startHistory(p),plan)
    expect(clips(h.current)).toMatchObject([{start:0,length:4},{start:8,length:12,offset:4}])
    expect(h.current.automation[0]!.points).toEqual(p.automation[0]!.points)
    expect(p.automation[0]!.clips).toHaveLength(1)
  })
})
