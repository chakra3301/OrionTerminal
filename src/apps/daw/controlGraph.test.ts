// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { fxTarget, setController, updateTargets } from './automation'
import { inputList, moduleList, parameterGraph, parameterY, traceControl } from './controlGraph'
import { controlViewportBounds } from './controlViewport'
import { change, newProject, startHistory, travel } from './project'
import { moveSlot } from './routingGraph'
import { insertWidget, newSurface } from './surface'

const source={source:2,slot:3,output:'s233'} as const
const a={insert:1,target:fxTarget(1,'formula','a')}
const b={insert:1,target:fxTarget(1,'formula','b')}
const formula={source:1,slot:1,output:'formula'} as const

function fixture(){
  const p=newProject()
  const surface=newSurface()
  insertWidget(surface,'knob',20,20,'Cutoff').ports=[233]
  p.inserts[2]!.effects=[null,null,null,{type:'surface',surface,enabled:true,amount:.5,mix:1}]
  p.inserts[1]!.effects=[null,{type:'formula',formula:'a+b',enabled:true,amount:.5,mix:1}]
  expect(setController(p,a,source)).toBe(true)
  expect(setController(p,{insert:0,target:'volume'},{...formula,mapping:'1-Input'})).toBe(true)
  return p
}

describe('Patcher control map',()=>{
  it('orders controllers before tracks even if their slot is later and traces both directions',()=>{
    const p=fixture()
    const modules=moduleList(p)
    const {nodes,edges}=parameterGraph(p,modules,new Set(['bus:3']),[b],new Set())
    const surface=nodes.get('fx:2:3')!,formula=nodes.get('fx:1:1')!
    expect(surface.x).toBeLessThan(formula.x)
    expect(formula.x).toBeLessThan(nodes.get('bus:0')!.x)
    expect(surface.outputs[0]).toMatchObject({name:'Cutoff',origin:source})
    expect(formula.inputs.map(v=>v.target)).toEqual([b,a])
    expect(edges[0]).toMatchObject({from:'fx:2:3',to:'fx:1:1',out:0,input:1})
    expect(traceControl(edges,formula.id)).toEqual(new Set(['fx:2:3','fx:1:1','bus:0']))
    expect(inputList(p,modules.get('fx:1:1')!).map(v=>v.target)).toContainEqual(a)
    expect(inputList(p,modules.get('bus:0')!).map(v=>v.target.target)).not.toContain('tempo')
    expect(parameterY(formula,1)).toBeGreaterThan(parameterY(formula,0))
    const cam=controlViewportBounds(nodes,740,440)
    expect(cam.scale).toBeGreaterThan(.8)
    for(const n of nodes.values())expect(cam.y+cam.scale*(n.y+n.height)).toBeLessThan(440)
  })
  it('handles feedback, disabled sources, removed widgets and hidden default inputs',()=>{
    const p=fixture()
    p.inserts[1]!.effects[1]!.enabled=false
    expect(setController(p,b,formula)).toBe(true)
    const hidden=new Set(['bus:3'])
    const graph=()=>parameterGraph(p,moduleList(p),hidden,[],new Set(),hidden)
    expect(graph().nodes.get('bus:3')!.inputs).toEqual([])
    expect(graph().nodes.get('fx:1:1')!.on).toBe(false)
    expect(traceControl(graph().edges,'bus:0').size).toBe(3)
    p.inserts[2]!.effects[3]!.surface!.items=[]
    updateTargets(p)
    expect(graph().edges).toHaveLength(2)
    expect(traceControl(graph().edges,'bus:0').size).toBe(2)
  })
  it('moves inputs, outputs, feedback, events and automation together, with undo',()=>{
    const p=fixture()
    expect(setController(p,b,formula)).toBe(true)
    p.patterns[0]!.events=[{...a,id:'evt',points:[]}]
    p.automation=[{...b,id:'song',points:[]}]
    const moved=change(startHistory(p),d=>{expect(moveSlot(d,1,1,3,5)).toBe(true)})
    const targetA={insert:3,target:fxTarget(5,'formula','a')}
    const targetB={insert:3,target:fxTarget(5,'formula','b')}
    expect(moved.current.controllers).toMatchObject([
      {...targetA,...source},{source:3,slot:5,mapping:'1-Input'},{...targetB,source:3,slot:5}])
    expect(moved.current.patterns[0]!.events).toMatchObject([targetA])
    expect(moved.current.automation).toMatchObject([targetB])
    expect(travel(moved,false).current).toEqual(p)
  })
})
