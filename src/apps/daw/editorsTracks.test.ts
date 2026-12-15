// @vitest-environment node
import {describe,expect,it} from 'vitest'
import { emptyProject, makeChannel } from './model'
import { parseProject } from './persistence'
import { fixedHeight, groupTrack, planMute, resetTrackSize, resizeTrack, rowLayout, setTrack, trackHeight } from './editorsTracks'

describe('Playlist mixer shortcuts',()=>{
  it('retains locked mute states and restores the original balance across successive solos',()=>{
    const p=emptyProject()
    p.mutedTracks=[1,3,6]
    setTrack(p,1,{muteLock:true})
    setTrack(p,2,{muteLock:true})
    const first=planMute(p,4,true)!
    first.apply(p)
    expect(p.mutedTracks).toHaveLength(498)
    expect(p.mutedTracks).not.toContain(4)
    expect(p.mutedTracks).not.toContain(2)
    expect(p.mutedTracks).toContain(1)
    const second=planMute(p,6,true,false,undefined,first.memory)!
    second.apply(p)
    expect(p.mutedTracks).not.toContain(6)
    const third=planMute(p,6,true,false,undefined,second.memory)!
    third.apply(p)
    expect(p.mutedTracks).toEqual([1,3,6])
    expect(planMute(p,1,false)).toBeUndefined()
  })
  it('mutes a whole selection or group and leaves locks alone',()=>{
    const p=emptyProject()
    setTrack(p,1,{muteLock:true})
    setTrack(p,2,{grouped:true})
    setTrack(p,3,{grouped:true})
    planMute(p,2,false,true)!.apply(p)
    expect(p.mutedTracks).toEqual([2,3])
    planMute(p,2,false,false,new Set([1,2,4]))!.apply(p)
    expect(p.mutedTracks).toEqual([3])
    planMute(p,2,false,false,new Set([1,2,6]))!.apply(p)
    expect(p.mutedTracks).toEqual([3,2,6])
  })
  it('matches linked group colors and preserves independent heights on drag grouping',()=>{
    const p=emptyProject()
    setTrack(p,8,{mode:'audio',insert:1,color:'#bcd712'})
    setTrack(p,9,{height:77})
    groupTrack(p,9)
    groupTrack(p,10)
    expect(p.tracks![9]).toMatchObject({height:77,grouped:true,color:'#bcd712'})
    expect(p.tracks![10]).toMatchObject({grouped:true,color:'#bcd712'})
    groupTrack(p,9)
    expect(p.tracks![9]?.grouped).toBe(false)
    groupTrack(p,0)
    expect(p.tracks![0]).toBeUndefined()
  })
  it('scales unlocked tracks while retaining old pixel heights and fixed 16 px lanes',()=>{
    const p=emptyProject()
    p.channels.push(makeChannel('hat','Tick',1))
    setTrack(p,0,{height:40})
    resizeTrack(p,1,16,53,true)
    resizeTrack(p,2,88,44,false)
    const a=rowLayout(p.tracks,44,false),b=rowLayout(p.tracks,60,false)
    expect([a.size(0),a.size(1),a.size(2)]).toEqual([40,16,88])
    expect([b.size(0),b.size(1),b.size(2)]).toEqual([40,16,120])
    expect(fixedHeight(p.tracks![1])).toBe(true)
    expect(trackHeight(p.tracks![2],140)).toBe(180)
    expect(parseProject(p)).toBe(p)
    resetTrackSize(p,1)
    expect(trackHeight(p.tracks![1],53)).toBe(53)
    expect(fixedHeight(p.tracks![1])).toBe(false)
    expect(()=>parseProject({...p,tracks:{2:{...p.tracks![2],muteLock:42}}})).toThrow()
  })
})
