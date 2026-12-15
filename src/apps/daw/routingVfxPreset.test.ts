// @vitest-environment node
import { describe,expect,it } from 'vitest'
import { parseProject } from './persistence'
import { change, newProject, startHistory, travel } from './project'
import { join } from './routingStacks'
import { planVfxImport, type VfxPreset } from './routingVfxPreset'

const data:VfxPreset={name:'VFX Keyboard Splitter',outputs:[
  {low:12,high:59,keyGain:Array(128).fill(.75),absoluteVelocity:true},
  {low:60,high:127,transpose:-12},
],warnings:[]}

describe('VFX Browser FST routing',()=>{
  it('updates a branch and creates another instrument as one undoable edit',()=>{
    const p=newProject()
    const source=p.channels[0]!.id,target=p.channels[1]!.id
    join(p,source,target)
    const b=p.layers![0]!.branches[0]!
    Object.assign(b,{gain:.5,trigger:24,transpose:4,velocityGain:Array(128).fill(.5)})
    const plan=planVfxImport(p,data,source,[
      {index:0,destination:{target}},
      {index:1,destination:{voice:'sine',name:'Upper'}},
    ],false)
    if(typeof plan==='string')throw Error(plan)
    expect(plan).toMatchObject({added:1,updated:1,created:1})
    const h=change(startHistory(p),plan.apply)
    const result=parseProject(JSON.parse(JSON.stringify(h.current)))
    const r=result.layers![0]!
    expect(r.thru).toBe(false)
    expect(r.branches).toHaveLength(2)
    expect(r.branches[0]).toMatchObject({target,low:12,high:59,transpose:0,gain:.5,trigger:24})
    expect(r.branches[0]!.velocityGain).toBeUndefined()
    expect(r.branches[1]).toMatchObject({target:result.channels.at(-1)!.id,low:60,transpose:-12})
    expect(result.channels.at(-1)!.voice).toBe('sine')
    expect(h.current.layers![0]!.branches[0]!.keyGain).not.toBe(data.outputs[0]!.keyGain)
    expect(b.transpose).toBe(4)
    expect(travel(h,false).current.channels).toHaveLength(4)
  })
  it('rejects cycles, invalid maps and duplicate destinations without changing the project',()=>{
    const p=newProject()
    const source=p.channels[0]!.id,target=p.channels[1]!.id
    const apply={index:0,destination:{target}}
    expect(planVfxImport(p,data,source,[apply,apply],true)).toMatch(/different/)
    expect(planVfxImport(p,{...data,outputs:[{keyGain:[.5]}]},source,[apply],true)).toMatch(/supported/)
    expect(p.layers).toBeUndefined()
    join(p,source,target)
    expect(planVfxImport(p,data,target,[{index:1,destination:{target:source}}],true)).toMatch(/loop/)
    expect(p.layers).toHaveLength(1)
  })
})
