// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { clipRef, fromPlaylist, lane, readLayout, sceneName } from './liveGrid'
import { performanceId, performancePlan } from './liveSelection'
import { demoProject } from './project'

describe('Playlist performance handoff',()=>{
  it('appends sustained layers without overwriting named empty scenes or existing pads',()=>{
    const p=demoProject()
    const a=p.clips[0]!,b=p.clips[1]!
    p.clips=[{...a,length:20,track:1},{...b,start:4,track:17},{...a,start:8,id:'ending',track:17,offset:1}]
    const ids=p.clips.map(c=>c.id)
    const grid=fromPlaylist({...p,clips:[],patterns:[]})
    grid.scenes[7]='Custom'
    grid.rows[1]!.cells[3]='p:older'
    const result=performancePlan(p,grid,{ids,together:false})
    if(typeof result==='string')throw Error(result)
    expect(result).toMatchObject({first:8,count:3,colBank:8,rowBank:0})
    expect(result.grid.rows[1]!.cells.slice(8,11)).toEqual(Array(3).fill(clipRef(a.id)))
    expect(result.grid.rows[8]!.cells.slice(9,11)).toEqual([clipRef(b.id),'c:ending'])
    expect(result.grid.rows[1]!.cells[3]).toBe('p:older')
    expect(grid.rows.length).toBe(8)
    expect(grid.scenes.length).toBe(8)
    const next=readLayout(JSON.stringify(result.grid))!
    const again=performancePlan(p,next,{ids,together:false})
    if(typeof again==='string')throw Error(again)
    expect(again.grid).toBe(next)
    expect(again.count).toBe(3)
  })
  it('layers staggered starts on request, rejects conflicts and protects assignments on overflow',()=>{
    const p=demoProject()
    const a=p.clips[0]!,b=p.clips[1]!
    p.clips=[{...a,track:1},{...b,start:8,track:17}]
    const ids=p.clips.map(c=>c.id)
    const grid={sync:16,rows:Array.from({length:8},(_,i)=>lane(i)),scenes:Array.from({length:8},(_,i)=>sceneName(i))}
    const result=performancePlan(p,grid,{ids,together:true})
    if(typeof result==='string')throw Error(result)
    expect(result).toMatchObject({first:0,count:1})
    expect(result.grid.rows[8]!.cells[0]).toBe(clipRef(b.id))
    p.clips[1]!.track=1
    expect(performancePlan(p,grid,{ids,together:true})).toMatch(/one clip per track/)
    p.clips[1]!.start=0
    expect(performancePlan(p,grid,{ids,together:false})).toMatch(/start together/)
    p.clips[1]!.track=17
    grid.scenes=Array(32).fill('Taken')
    expect(performancePlan(p,grid,{ids,together:true})).toMatch(/No room/)
    expect(grid.rows.map(r=>r.cells.length)).toEqual(Array(8).fill(0))
  })
  it('uses the active arrangement to find its own performance cells',()=>{
    const p=demoProject()
    expect(performanceId(p,'project')).toBe('project')
    p.arrangement={name:'Live mix',id:'performance'}
    expect(performanceId(p,'project')).toBe('project/performance')
  })
})
