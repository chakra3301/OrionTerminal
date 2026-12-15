// @vitest-environment node
import { afterEach, describe, expect, it } from 'vitest'
import { addChannel, stepNote } from './project'
import { emptyProject } from './model'
import { compileScore } from './audioPlan'
import { patchGraph } from './routingGraph'
import { mixerTracks } from './stems'
import { NativeTimeline } from './unitStream'
import { NativeFxTime } from './unitEffects'
import { UnitAutomation } from './unitAutomation'
import { changeMixer, chTarget, fxTarget } from './automation'
import { clearReplacedNative, cloneNative, enableNative, enableNativeFx, isNativePatch,
  nativeTarget, nativeValue, resetNative, sameNativeSession, setNativeValue, type NativePatch } from './unitNative'

const gain={id:77,name:'Gain',min:0,max:100,initial:50,integer:false,log:false}
const patch=():NativePatch=>({id:'v3:'+'ff'.repeat(32),name:'Fixture',params:[[77,50]],controls:[{...gain}]})
function fixture(){
  const p=emptyProject()
  p.bpm=120
  const c=addChannel(p,'native','Source')
  c.native=patch()
  const a=p.patterns[0]!
  a.notes=[stepNote(c.id,0,67,4)]
  p.clips=[{id:'clip',pattern:a.id,track:1,start:0,length:16}]
  return {p,c,a}
}

afterEach(resetNative)
describe('hosted plugin parameters and routing',()=>{
  it('pins a floating wrapper across channel selection and rejects replaced or moved targets',()=>{
    const {p,c}=fixture()
    const id=nativeTarget(p,c.id)
    addChannel(p,'sine','New')
    p.channels.reverse()
    c.native!.params[0]![1]=85
    expect(nativeTarget(p,c.id)).toBe(id)
    c.native!.classIndex=3
    expect(nativeTarget(p,c.id)).not.toBe(id)
    const slot={insert:1,slot:0},fx={...patch(),instance:'instance-a'}
    const empty=nativeTarget(p,c.id,slot)
    p.inserts[1]!.effects[0]={type:'native',native:fx,mix:1,amount:.5,enabled:true}
    const first=nativeTarget(p,c.id,slot)
    expect(first).not.toBe(empty)
    fx.instance='instance-b'
    expect(nativeTarget(p,c.id,slot)).not.toBe(first)
    p.channels=p.channels.filter(x=>x!==c)
    expect(nativeTarget(p,c.id)).toBeUndefined()
  })
  it('maps logarithmic and integer values while keeping a parameter-only change in the same worker',()=>{
    const base=patch()
    base.controls!.push({...gain,id:4294967295,min:20,max:20000,log:true},{...gain,id:3,integer:true})
    const next=cloneNative(base)
    setNativeValue(next,'native4294967295',.5)
    setNativeValue(next,'native3',.759)
    expect(isNativePatch(next)).toBe(true)
    expect(nativeValue(next,'native4294967295')).toBeCloseTo(.5)
    expect(nativeValue(next,'native3')).toBe(.76)
    expect(sameNativeSession(next,base)).toBe(true)
    next.params.push([39,.2])
    expect(sameNativeSession(next,base)).toBe(false)
    for(const invalid of [[gain,gain],[{...gain,id:4294967296}],[{...gain,log:true}],[{...gain,initial:120}],
      [{...gain,max:Infinity}],[{...gain,label:'unknown'}]])
      expect(isNativePatch({...base,controls:invalid})).toBe(false)
  })
  it('schedules held points at exact sample offsets through both plugin paths',()=>{
    const {p,c,a}=fixture()
    const points=[{step:0,value:.25,shape:'hold' as const},{step:509/6000,value:.9}]
    p.automation=[{id:'curve',insert:c.insert,target:chTarget(c.id,'native77'),points}]
    const plan=new NativeTimeline(c,48000,compileScore(p,'song',a.id),false,0,p)
    const fx=new NativeFxTime(p.bpm)
    fx.controls.update(c.native!)
    fx.controls.lane(77,points)
    fx.schedule(0,0)
    const expected=[[0,77,25],[509,77,90]]
    expect(plan.changes(1024)).toEqual(expected)
    expect(fx.changes(0,1024,48000)).toEqual(expected)
    fx.controls.clear()
    expect(fx.changes(.1,128,48000)).toEqual([[0,77,50]])
    expect(fx.changes(.2,128,48000)).toBeUndefined()
  })
  it('caps dense automation in the largest bridge packet',()=>{
    const lane=new UnitAutomation()
    const controls=Array.from({length:128},(_,id)=>({...gain,id}))
    lane.update({...patch(),controls})
    for(const c of controls)lane.lane(c.id,[{step:0,value:.3},{step:40000,value:1}])
    const values=lane.changes(32768,i=>i)!
    expect(values.length).toBeGreaterThan(3000)
    expect(values.length).toBeLessThanOrEqual(4096)
    expect(values.at(-1)![0]).toBeLessThan(32768)
  })
  it('keeps manual and recorded controls local to their original channel or plugin class',()=>{
    const {p,c}=fixture()
    const target=chTarget(c.id,'native77')
    const fx=fxTarget(0,'native','native77')
    const effect={...patch(),instance:'instance-11'}
    p.inserts[1]!.effects[0]={type:'native',native:effect,mix:1,amount:.5,enabled:true}
    changeMixer(p,{insert:1,target},.65,2)
    changeMixer(p,{insert:1,target:fx},.7,3)
    p.links=[{insert:1,target,channel:3,cc:7},{insert:1,target:fx,channel:3,cc:8}]
    expect(p.automation.map(a=>a.points.at(-1)?.value)).toEqual([.65,.7])
    clearReplacedNative(p,c.native,patch(),{channel:c.id})
    expect(p.links.length).toBe(2)
    clearReplacedNative(p,c.native,{...patch(),classIndex:2},{channel:c.id})
    expect(p.links.map(t=>t.target)).toEqual([fx])
    expect(p.automation.map(t=>t.target)).toEqual([fx])
    clearReplacedNative(p,effect,{...patch(),classIndex:1},{insert:1,slot:0})
    expect(p.automation).toEqual([])
  })
  it('reserves multi-output tracks and adds only connected returns to split exports',()=>{
    const {p,c,a}=fixture()
    const source=c.native!
    source.outputs=[{bus:1,insert:2}]
    const effect={...patch(),instance:'instance-01',outputs:[{bus:1,insert:3}]}
    p.inserts[2]!.sends=[{insert:3,amount:0}]
    p.inserts[2]!.effects[0]={type:'native',native:effect,mix:1,amount:.5,enabled:true}
    p.inserts[4]!.effects[0]={type:'reverb',mix:.3,amount:.5,enabled:true}
    expect(addChannel(p,'sine','Fresh').insert).toBe(5)
    enableNative(source)
    expect(mixerTracks(p,'song',a.id)).toEqual([0,1,2])
    enableNativeFx(effect)
    expect(mixerTracks(p,'song',a.id)).toEqual([0,1,2,3])
    const graph=patchGraph(p,false,new Set())
    expect(graph.wires.filter(w=>w.id.startsWith('aux:'))).toHaveLength(2)
    p.inserts[2]!.sends=[]
    expect(mixerTracks(p,'song',a.id)).toEqual([0,1,2])
  })
})
