// @vitest-environment node
import { describe,expect,it } from 'vitest'
import { valueAt } from './audioPlan'
import { projectedPoints } from './automation'
import { blendPlan, defaultBlend, type Blend } from './editorsBlend'
import { emptyProject, type Arrangement } from './model'
import { addChannel, change, startHistory } from './project'
import { parseProject } from './persistence'

function project() {
  const p=emptyProject()
  addChannel(p,'kick','Test')
  const pattern=p.patterns[0]!.id
  p.clips=[{id:'c1',track:0,start:0,length:16,pattern,group:'one'}]
  p.tracks={0:{name:'Lead',color:'#555555'}}
  p.automation=[{id:'v',insert:0,target:'volume',points:[{step:0,value:.4},{step:16,value:.4}]}]
  p.markers=[{id:'m',step:10,name:'Loop',songLoop:true,color:'#555555'},
    {id:'shared',step:1,name:'Pattern',pattern,color:'#555555'}]
  const source:Arrangement={
    id:'alt',name:'Fill',mutedTracks:[0],
    clips:[{...p.clips[0]!,id:'c2',length:4,group:'one'}],
    tracks:{0:{name:'Fill',color:'#888888'}},
    markers:[{id:'m2',step:2,name:'Mid',color:'#998877',songLoop:true}],
    automation:[{id:'v2',insert:0,target:'volume',points:[{step:0,value:.9}]}],
  }
  p.alternates=[source]
  const apply=(s:Partial<Blend>,at=8)=>{
    const plan=blendPlan(p,source,{...defaultBlend,...s},at)
    if(typeof plan==='string')throw new Error(plan)
    const h=change(startHistory(p),plan.apply)
    if(h.error)throw new Error(h.error)
    const d=parseProject(JSON.parse(JSON.stringify(h.current)))
    expect(d.alternates).toEqual(p.alternates)
    return d
  }
  return {p,source,apply}
}

describe('Merge arrangements',()=>{
  it('inserts a section inside a pattern without moving rack notes, splices lanes and restores the old value afterwards',()=>{
    const {apply,p}=project()
    const d=apply({position:'current',mode:'insert'})
    const clips=d.clips.slice().sort((a,b)=>a.start-b.start)
    expect(clips.map(c=>[c.start,c.length])).toEqual([[0,8],[8,4],[12,8]])
    expect(clips[1]?.muted).toBe(true)
    expect(clips[1]?.group).not.toBe('one')
    expect(clips[2]?.offset).toBe(8)
    expect(d.patterns).toEqual(p.patterns)
    const points=projectedPoints(d,d.automation[0]!)
    expect([7,9,13].map(n=>valueAt(points,n))).toEqual([.4,.9,.4])
    expect(d.markers?.filter(m=>m.songLoop).map(m=>m.step)).toEqual([14])
    expect(d.markers?.find(m=>m.id==='shared')?.step).toBe(1)
    expect(d.markers?.find(m=>m.name==='Mid')?.step).toBe(10)
    expect(p.clips).toHaveLength(1)
    expect(p.automation[0]!.clips).toBeUndefined()
  })
  it('appends below the existing rows and restores the incoming muted track and header',()=>{
    const {apply,p}=project()
    const d=apply({below:true,markers:false,automation:false})
    expect(d.clips[1]).toMatchObject({start:16,track:1})
    expect(d.mutedTracks).toEqual([1])
    expect(d.tracks?.[1]?.name).toBe('Fill')
    expect(d.automation).toEqual(p.automation)
    expect(d.markers).toEqual(p.markers)
  })
  it('replaces only the destination arrangement, preserving shared markers',()=>{
    const {apply,p}=project()
    const d=apply({mode:'replace',position:'start'})
    expect(d.clips).toHaveLength(1)
    expect(d.clips[0]?.length).toBe(4)
    expect(d.markers?.map(m=>m.name)).toEqual(['Pattern','Mid'])
    expect(d.automation[0]?.points).toEqual([{step:0,value:.9}])
    expect(d.patterns).toEqual(p.patterns)
  })
  it('remaps placed automation overrides and groups while refusing to exceed track limits',()=>{
    const {p,apply,source}=project()
    source.automation[0]!.clips=[{id:'a',track:1,start:0,length:4,group:'one',points:[{step:0,value:.2}]}]
    const d=apply({position:'start'})
    expect(d.automation[0]?.clips?.at(-1)?.points?.[0]?.value).toBe(.2)
    expect(d.automation[0]?.clips?.at(-1)?.group).toBe(d.clips[1]?.group)
    p.clips[0]!.track=499
    expect(blendPlan(p,source,{...defaultBlend,below:true})).toMatch(/not enough room/)
  })
})
