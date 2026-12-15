// @vitest-environment node
import {expect,it} from 'vitest'
import { cutEdit,cutRows,routeCut } from './editorsCut'
import { change,newProject,startHistory,travel } from './project'
import { parseProject } from './persistence'

it('reuses the active cut group and preserves other channel settings and undo history',()=>{
  const p=newProject()
  const [one,two,three]=p.channels
  one!.sampler={cutBy:1,polyphony:4}
  const first=routeCut(cutRows(p.channels),one!.id,two!.id)!
  const next=routeCut(first,one!.id,three!.id)!
  expect(next.map(c=>[c.cut,c.cutBy])).toEqual([[2,1],[0,2],[0,2],[0,0]])
  const h=change(startHistory(p),d=>cutEdit(next,d.channels))
  const result=parseProject(JSON.parse(JSON.stringify(h.current)))
  expect(result.channels[0]!.sampler).toMatchObject({cut:2,cutBy:1,polyphony:4})
  expect(travel(h,false).current.channels[0]!.sampler?.cut).toBeUndefined()
})
it('cannot silently co-opt a group after all available slots are allocated',()=>{
  const rows=Array.from({length:100},(_,i)=>({id:String(i),cut:i,cutBy:0}))
  expect(routeCut(rows,'0','2')).toBeUndefined()
})
