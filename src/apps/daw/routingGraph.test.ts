// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { canRoute, isValidRouting, routingPlan, sidechainSources } from './audioRouting'
import { demoProject, newProject } from './project'
import { createDrumKit } from './drumKit'
import { fxTarget, updateTargets } from './automation'
import { makeInsert, type Effect } from './model'
import {
  adjustSend, auditionNote, blockedBuses, busId, channelId, connect, downstreamBuses, emptySlot, fxId, moveSlot,
  patchGraph, routingIssue, traceModule,
} from './routingGraph'
import { fit, miniMap, positioned, resolveRoute, viewportGraph, worldPosition, zoomAt } from './routingLayout'

const send=(insert:number)=>({insert,send:true})
const main=(insert:number)=>({insert,send:false})
const effect=(type:Effect['type']):Effect=>({type,enabled:true,amount:.45,mix:.32})
const graph=(p=demoProject())=>patchGraph(p,false,new Set())

describe('Patch bay signal flow',()=>{
  it('keeps detector cables when main is disconnected and restores output with a patch gesture',()=>{
    const p=demoProject()
    const t=p.inserts[1]!
    t.noOutput=true
    t.sends=[{insert:3,amount:0}]
    expect(isValidRouting(p.inserts)).toBe(true)
    expect(routingPlan(p.inserts,[1]).edges[1]).toEqual([{insert:3,amount:0}])
    expect(sidechainSources(p.inserts)[3]).toContain(1)
    expect(sidechainSources(p.inserts)[0]).not.toContain(1)
    const cables=graph(p).wires.filter(w=>w.from===busId(1))
    expect(cables).toMatchObject([{output:'send',target:3,level:0,dim:true}])
    expect(connect(p,main(1),0)).toBe(true)
    expect(t.noOutput).toBeUndefined()
    expect(routingPlan(p.inserts,[1]).edges[1]).toEqual([{insert:0,amount:1},{insert:3,amount:0}])
    t.noOutput=true
    expect(isValidRouting(p.inserts)).toBe(false)
    delete t.route
    p.inserts[0]!.noOutput=true
    expect(isValidRouting(p.inserts)).toBe(false)
  })
  it('auditions sampler roots, playable velocity layers and soloed drum pads',()=>{
    const c=demoProject().channels[0]!
    expect(auditionNote({...c,sampler:{root:42}}).pitch).toBe(42)
    const kit=createDrumKit()
    kit.pads[1]!.solo=true
    kit.pads[1]!.layers[0]!.max=62
    expect(auditionNote({...c,drum:kit})).toEqual({pitch:38,velocity:62/127})
    c.font={preset:'Bass',bank:1,program:1,samples:[],zones:[{source:0,low:24,high:48,velMin:120,
      velMax:127,volume:1,pan:0,attack:0,decay:0,sustain:1,release:0,tune:0}]}
    expect(auditionNote(c)).toEqual({pitch:48,velocity:120/127})
  })
  it('resolves sources into slots before the fader and retains a fixed output',()=>{
    const p=demoProject()
    p.inserts[6]!.effects[4]=effect('drive')
    const scene=graph(p)
    expect(scene.first.get(6)).toBe(fxId(6,0))
    expect(scene.wires.filter(w=>w.from===channelId(p.channels[5]!.id))[0]!.to).toBe(fxId(6,0))
    expect(scene.wires.some(w=>w.serial && w.from===fxId(6,0)&&w.to===fxId(6,4))).toBe(true)
    expect(scene.wires.some(w=>w.serial && w.from===fxId(6,4)&&w.to===busId(6))).toBe(true)
    expect(scene.wires.some(w=>w.from===busId(0)&&w.to==='output'&&w.serial)).toBe(true)
    expect(scene.nodes.has(busId(15))).toBe(false)
    expect(patchGraph(p,true,new Set()).nodes.has(busId(15))).toBe(true)
  })
  it('supports forward and reverse socket gestures, including the first effect slot',()=>{
    const p=demoProject()
    const scene=graph(p)
    const source={id:channelId(p.channels[0]!.id),port:'main' as const}
    const insert={id:fxId(6,0),port:'input' as const}
    const result={source:{channel:p.channels[0]!.id},target:6}
    expect(resolveRoute(scene,source,insert)).toEqual(result)
    expect(resolveRoute(scene,insert,source)).toEqual(result)
    expect(resolveRoute(scene,insert,insert)).toBeUndefined()
    expect(resolveRoute(scene,{id:busId(0),port:'main'},insert)).toBeUndefined()
    expect(connect(p,result.source,result.target)).toBe(true)
    expect(p.channels[0]!.insert).toBe(6)
  })
  it('rejects fan-out duplicates, self-routing, and cycles even for muted or zero-level paths',()=>{
    const p=newProject()
    expect(connect(p,send(1),2)).toBe(true)
    expect(connect(p,send(1),2)).toBe(false)
    expect(connect(p,send(1),0)).toBe(false)
    expect(connect(p,main(2),3)).toBe(true)
    adjustSend(p,1,2,0)
    p.inserts[2]!.muted=true
    expect(routingIssue(p,main(3),1)).toMatch(/feedback/)
    for(const [from,to] of [[3,1],[1,1],[0,1],[1,77],[-1,1]] as const)expect(connect(p,main(from),to)).toBe(false)
    expect(isValidRouting(p.inserts)).toBe(true)
  })
  it('highlights exactly the ports that canRoute permits',()=>{
    const p=newProject()
    connect(p,send(1),3)
    connect(p,main(3),5)
    connect(p,send(4),1)
    for(let i=1;i<p.inserts.length;i++) {
      const parents=blockedBuses(p.inserts,i)
      p.inserts.forEach((_,j)=>{
        expect(parents.has(j)).toBe(!canRoute(p.inserts,i,j))
        expect(downstreamBuses(p.inserts,j).has(i)).toBe(!canRoute(p.inserts,i,j))
      })
    }
  })
  it('promotes a send without duplicate paths, clamps amounts, and removes only the selected output',()=>{
    const p=newProject()
    connect(p,send(1),2)
    connect(p,send(1),3)
    adjustSend(p,1,3,1.4)
    connect(p,main(1),2)
    expect(p.inserts[1]!.sends).toEqual([{insert:3,amount:1.25}])
    expect(p.inserts[1]!.route).toBe(2)
    adjustSend(p,1,3)
    expect(p.inserts[1]!.sends).toEqual([])
    expect(p.inserts[1]!.route).toBe(2)
  })
  it('keeps unrelated branches out of a traced source and reflects solo routing',()=>{
    const p=newProject()
    connect(p,send(1),3)
    p.inserts[3]!.solo=true
    const scene=graph(p)
    const trace=traceModule(scene,channelId(p.channels[0]!.id))
    expect(trace.has(busId(3))).toBe(true)
    expect(trace.has(busId(0))).toBe(true)
    expect(trace.has(busId(2))).toBe(false)
    expect(scene.wires.find(w=>w.from===busId(1)&&w.target===0)?.dim).toBe(true)
    expect(scene.wires.find(w=>w.from===busId(1)&&w.target===3)?.dim).toBe(false)
  })
  it('swaps within a stack and transfers between inserts without overwriting an occupied slot',()=>{
    const p=demoProject()
    const src=p.inserts[6]!.effects[0]
    expect(moveSlot(p,6,0,7,0)).toBe(false)
    const slot=emptySlot(p.inserts[7]!)
    expect(moveSlot(p,6,0,7,slot)).toBe(true)
    expect(moveSlot(p,7,slot,7,0)).toBe(true)
    expect(p.inserts[6]!.effects[0]).toBeNull()
    expect(p.inserts[7]!.effects[0]).toBe(src)
    expect(p.inserts[7]!.effects[slot]?.type).toBe('delay')
    expect(moveSlot(p,7,0,2,-1)).toBe(false)
  })
  it('follows transferred and reordered FX with their automation and controller bindings',()=>{
    const p=demoProject()
    const t={insert:6,target:fxTarget(0,'reverb','mix')}
    p.automation=[{...t,id:'amount',points:[{step:0,value:.8}]}]
    p.alternates=[{id:'other',name:'Other',clips:[],mutedTracks:[],automation:[
      {...t,id:'alternate',points:[{step:0,value:.35}]},
    ]}]
    p.links=[{...t,channel:1,cc:11}]
    moveSlot(p,6,0,7,2)
    moveSlot(p,7,2,7,0)
    updateTargets(p)
    const expected={insert:7,target:fxTarget(0,'reverb','mix')}
    expect(p.automation[0]).toMatchObject(expected)
    expect(p.alternates[0]!.automation[0]).toMatchObject({...expected,points:[{step:0,value:.35}]})
    expect(p.links[0]).toMatchObject(expected)
  })
})

describe('Routing map viewport',()=>{
  it('keeps the cursor anchored when zooming and applies positions without changing the graph',()=>{
    const scene=graph()
    const camera=fit(scene.nodes,{width:900,height:400})
    const point={x:113,y:267}
    const before=worldPosition(camera,point)
    const after=worldPosition(zoomAt(camera,point,1.75),point)
    expect(before.x).toBeCloseTo(after.x)
    expect(before.y).toBeCloseTo(after.y)
    const next=positioned(scene,new Map([[busId(0),{x:14,y:-70}]]))
    expect(next.nodes.get(busId(0))!.y).toBe(-70)
    expect(scene.nodes.get(busId(0))!.y).not.toBe(-70)
  })
  it('lays out deep routing without overlap and culls offscreen modules',()=>{
    const p=newProject()
    while(p.inserts.length<501)p.inserts.push(makeInsert(p.inserts.length))
    for(let i=1;i<500;i++)p.inserts[i]!.route=i+1
    const scene=graph(p)
    expect(scene.nodes.size).toBe(506)
    for (const wire of scene.wires)expect(scene.nodes.get(wire.to)!.x).toBeGreaterThan(scene.nodes.get(wire.from)!.x)
    const box={width:740,height:300}
    const camera=fit(scene.nodes,box,true)
    expect(viewportGraph(scene,camera,box).nodes.length).toBeLessThan(25)
    expect(miniMap(scene.nodes,camera,box)?.path).toBeTruthy()
  })
})
