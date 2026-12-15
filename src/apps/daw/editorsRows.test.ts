// @vitest-environment node
import { describe,expect,it } from 'vitest'
import { emptyProject, type Project } from './model'
import { addChannel, change, startHistory } from './project'
import { parseProject } from './persistence'
import { planRows, type RowAction } from './editorsRows'

function arrangement() {
  const p=emptyProject()
  addChannel(p,'kick','Test')
  p.tracks={
    1:{name:'Vocal',color:'#998234',mode:'audio',insert:1,linkedMute:true},
    2:{name:'Control',color:'#889921',height:42,grouped:true},
    3:{name:'Bus',color:'#abbb99'},
  }
  p.mutedTracks=[2,3]
  p.clips=[{id:'comp',track:1,start:2,length:16,pattern:p.patterns[0]!.id,take:'group',takeLane:0,group:'pair'},
    {id:'pass',track:2,start:2,length:16,pattern:p.patterns[0]!.id,take:'group',takeLane:1,muted:true},
    {id:'other',track:3,start:2,length:16,pattern:p.patterns[0]!.id}]
  p.automation=[{id:'volume',insert:0,target:'volume',points:[{step:0,value:.4}],clips:[
    {id:'ac',track:2,start:0,length:12,points:[{step:1,value:.7}],group:'pair'},
  ]}]
  return p
}
function apply(p:Project,action:RowAction,rows:number[]) {
  const plan=planRows(p,new Set(rows),action)
  if(typeof plan==='string')throw new Error(plan)
  const h=change(startHistory(p),plan.apply)
  if(h.error)throw new Error(h.error)
  const state=parseProject(JSON.parse(JSON.stringify(h.current)))
  return {state,plan}
}

describe('Playlist rows',()=>{
  it('clones selected rows as a new block, with fresh groups, placements and take ownership',()=>{
    const p=arrangement()
    const {state:d,plan}=apply(p,'clone',[2,1])
    expect([...plan.rows]).toEqual([3,4])
    expect(plan.clips.size).toBe(3)
    expect(d.tracks?.[3]?.mode).toBeUndefined()
    expect(d.tracks?.[1]?.insert).toBe(1)
    expect(d.tracks?.[4]).toMatchObject({grouped:true,height:42})
    expect(d.tracks?.[5]?.name).toBe('Bus')
    expect(d.mutedTracks).toEqual([2,4,5])
    const first=d.clips.find(c=>c.track===3)!,next=d.clips.find(c=>c.track===4)!
    expect(first.take).toBeTruthy()
    expect(first.take).not.toBe('group')
    expect(next.take).toBe(first.take)
    expect(first.group).not.toBe('pair')
    expect(d.automation[0]!.clips![1]).toMatchObject({track:4,group:first.group,points:[{step:1,value:.7}]})
    expect(p.clips).toHaveLength(3)
    expect(p.automation[0]!.clips).toHaveLength(1)
  })
  it('inserts space above a group, shifts every clip and moves non-contiguous selections together',()=>{
    const p=arrangement()
    const {state:d}=apply(p,'insert',[1,2])
    expect(d.clips.map(c=>c.track)).toEqual([3,4,5])
    expect(d.mutedTracks).toEqual([4,5])
    expect(d.tracks?.[3]?.mode).toBe('audio')
    const {state:up,plan}=apply(d,'up',[3,5])
    expect([...plan.rows]).toEqual([2,4])
    expect(up.clips.map(c=>c.track)).toEqual([2,5,4])
    expect(up.automation[0]!.clips![0]!.track).toBe(5)
    expect(apply(up,'down',[2,4]).state.clips).toEqual(d.clips)
  })
  it('deletes exactly selected rows while releasing orphaned take groups',()=>{
    const p=arrangement()
    const {state:d}=apply(p,'delete',[1])
    expect(d.clips.map(c=>c.track)).toEqual([1,2])
    expect(d.clips[0]?.take).toBeUndefined()
    expect(d.tracks?.[1]?.grouped).toBeUndefined()
    expect(d.automation[0]!.clips![0]!.track).toBe(1)
    expect(d.mutedTracks).toEqual([1,2])
    expect(d.patterns).toHaveLength(1)
  })
  it('refuses to displace a populated bottom track',()=>{
    const p=arrangement()
    p.automation[0]!.clips![0]!.track=499
    expect(planRows(p,new Set([1]),'insert')).toMatch(/500/)
    expect(planRows(p,new Set([1]),'clone')).toMatch(/500/)
  })
})
