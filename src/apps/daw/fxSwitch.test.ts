// @vitest-environment node
import { describe,expect,it } from 'vitest'
import { emptyProject,makeChannel, type Automation, type Effect } from './model'
import { performanceProject } from './patternEvents'
import { slotProject,sourceSlot,switchWriter } from './fxSwitch'
import { automatable } from './fx'
import { holdController } from './controllerAudio'
import { exportFlp,importSequence } from './formats'

const slot:Effect={type:'delay',enabled:false,mix:.54,amount:.6}
const lane:Automation={id:'bypass',insert:1,target:'fx:0:delay:enabled',points:[{step:0,value:1}]}

describe('effect bypass automation',()=>{
  it('retains bipolar and unipolar controller pattern events including the switch',()=>{
    const p=emptyProject()
    p.channels.push(makeChannel('saw','Synth',1))
    p.inserts[1]!.effects=[{...slot,enabled:true,type:'peak'},{...slot,type:'formula',formula:'a+b+c'}]
    p.patterns[0]!.events=['fx:0:peak:lfoAmount','fx:0:peak:peakBase','fx:1:formula:c','fx:1:formula:enabled'].map((target,i)=>({
      ...lane,id:String(i),target:target as Automation['target'],
      points:[0,.25,1].map((v,j)=>({step:j*4,value:i===3?j%2:v,shape:'hold' as const})),
    }))
    const q=importSequence(exportFlp(p),'controllers.flp').project.patterns[0]!
    for(const row of p.patterns[0]!.events){
      const found=q.events?.find(e=>e.target===row.target)
      for(const point of row.points)expect(found?.points.find(v=>v.step===point.step)?.value).toBe(point.value)
    }
  })
  it('prepares only applicable slots, leaving the saved and manual states alone',()=>{
    const p=emptyProject()
    const bus=p.inserts[1]!
    bus.effects=[slot,{...slot}]
    p.automation=[lane]
    expect(automatable(slot.type,'enabled')).toBe(true)
    expect(slotProject(p,'pattern')).toBe(p)
    const q=slotProject(p,'song')
    const ready=q.inserts[1]!.effects[0]!
    expect(ready.enabled).toBe(true)
    expect(sourceSlot(ready)).toBe(slot)
    expect(bus.effects[0]!.enabled).toBe(false)
    expect(q.inserts[1]!.effects[1]!.enabled).toBe(false)
    expect(q.inserts[0]).toBe(p.inserts[0])
    expect(slotProject(q,'song')).toBe(q)
    bus.bypass=true
    expect(slotProject(p,'song')).toBe(p)
    bus.bypass=false
    p.automation=[{...lane,target:'fx:0:limiter:enabled'}]
    expect(slotProject(p,'song')).toBe(p)
    p.automation=[{...lane,clips:[{id:'clip',track:0,start:0,length:1}]}]
    p.mutedTracks=[0]
    expect(slotProject(p,'song')).toBe(p)
    p.controllers=[{source:1,slot:1,insert:1,output:'peak',target:lane.target}]
    expect(slotProject(p,'pattern').inserts[1]!.effects[0]!.enabled).toBe(true)
  })
  it('arms a bypassed effect in the last extended slot for automation',()=>{
    const p=emptyProject()
    p.inserts[1]!.effects[24]=slot
    p.automation=[{...lane,target:'fx:24:delay:enabled'}]
    expect(slotProject(p,'song').inserts[1]!.effects[24]?.enabled).toBe(true)
    expect(p.inserts[1]!.effects[24]?.enabled).toBe(false)
  })
  it('takes the enabled lane from the playing pattern',()=>{
    const p=emptyProject()
    p.inserts[1]!.effects=[slot]
    p.patterns[0]!.events=[lane]
    const q=performanceProject(p,'pattern',p.patterns[0]!.id)
    expect(slotProject(q,'pattern').inserts[1]!.effects[0]!.enabled).toBe(true)
    expect(slotProject(p,'song')).toBe(p)
  })
  it('thresholds linear sweeps at the crossing and hold edits at the exact knot',()=>{
    const points:number[][]=[]
    const send=switchWriter((v,t)=>points.push([v,t]),48000)
    send(0,0,true)
    send(.25,.25,false)
    send(1,1,false)
    send(0,2,false)
    send(.5,4,true)
    send(.49999,5,true)
    expect(points).toEqual([[0,0],[1,.5],[0,1.5+1/48000],[1,4],[0,5]])
  })
  it('retains a live controller on manual bypass without starting a disabled slot',()=>{
    const p=emptyProject()
    const fx:Effect={type:'peak',enabled:false,amount:.5,mix:1}
    p.inserts[1]!.effects=[fx]
    p.controllers=[{source:1,slot:0,insert:2,output:'peak',target:'volume'}]
    expect(slotProject(p,'song',()=>false)).toBe(p)
    const next=slotProject(p,'song',(insert,slot)=>insert===1&&slot===0)
    expect(next.inserts[1]!.effects[0]!.enabled).toBe(true)
    expect(sourceSlot(next.inserts[1]!.effects[0]!)).toBe(fx)
    p.controllers=[]
    expect(slotProject(p,'song',()=>true)).toBe(p)
  })
  it('holds each controller output across partial blocks, preserving the initial target until first activation',()=>{
    const last=new Float32Array(2).fill(-1)
    const a=new Float32Array([0,.25,.5,.75]),b=new Float32Array([1,.5,.75,0])
    holdController([[a],[b]],new Float32Array([0,.5,.49,1]),last)
    expect([...a]).toEqual([-1,.25,.25,.75])
    expect([...b]).toEqual([-1,.5,.5,0])
    holdController([[a],[b]],new Float32Array([0]),last)
    expect([...a]).toEqual([.75,.75,.75,.75])
    expect([...b]).toEqual([0,0,0,0])
    holdController([[a],[b.fill(.5)]],new Float32Array([1]),last)
    expect([...last]).toEqual([.75,.5])
  })
})
