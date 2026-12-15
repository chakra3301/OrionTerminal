// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { compileScore, visitWindow } from './audioPlan'
import { burnGuide, layerGuide } from './editorsGuide'
import { baseScore, windowScore } from './liveSequence'
import { parseProject } from './persistence'
import { newProject, change, removeChannel, startHistory, stepNote } from './project'
import { branch, cloneLayers, layerPreview, layerRouter, layerSolo, setLayerMacro, validateLayers } from './routingLayers'
import { canJoin, divide, installStack, join, recall, stacks, unplug } from './routingStacks'

function fixture() {
  const p=newProject()
  const source=p.channels[0]!,a=p.channels[1]!,b=p.channels[2]!
  join(p,source.id,a.id)
  join(p,source.id,b.id)
  const rack=p.layers![0]!
  rack.thru=false
  const pattern=p.patterns[0]!
  const note=stepNote(source.id,0,55,8,.7)
  pattern.notes.push(note)
  return {p,source,a,b,rack,pattern,note}
}
describe('MIDI layers',()=>{
  it('uses the same inclusive ranges and velocity multipliers for preview and scheduled notes',()=>{
    const {p,source,a,b,rack,note}=fixture()
    divide(rack,'keys')
    Object.assign(rack.branches[0]!,{transpose:-12,gain:.4})
    const route=layerRouter(p)
    expect(route(note)[0]).toMatchObject({channel:a.id,pitch:43,start:0,length:8})
    expect(route(note)[0]!.velocity).toBeCloseTo(.28)
    expect(layerPreview(p,source,55,.7)[0]!.velocity).toBeCloseTo(.28)
    expect(layerPreview(p,source,55,.7)[0]!.pitch).toBe(43)
    expect(layerPreview(p,source,60,.7)[0]!.channel).toBe(b)
    expect(layerPreview(p,source,0,.7)).toEqual([])
    divide(rack,'levels')
    expect(route({...note,velocity:63/127})[0]!.channel).toBe(a.id)
    expect(route({...note,velocity:64/127})[0]!.channel).toBe(b.id)
    rack.thru=true
    expect(route(note)[0]).toBe(note)
    rack.enabled=false
    expect(layerRouter(p)(note)).toEqual([note])
  })
  it('keeps slides attached across split points without bending unrelated channel notes',()=>{
    const {p,a,rack,pattern,note}=fixture()
    divide(rack,'keys')
    rack.branches[0]!.transpose=12
    const direct=stepNote(a.id,1,72,5)
    pattern.notes.push(direct,{...stepNote(note.channel,2,64,1),slide:true})
    const score=compileScore(p,'pattern',pattern.id)
    const routed=score.patterns.get(pattern.id)!.entries.map(e=>e.note)
    expect(routed.map(n=>n.pitch)).toEqual([67,72])
    expect(score.motion.get(routed[0]!)?.points.at(-1)?.cents).toBe(900)
    expect(score.motion.has(direct)).toBe(false)
    const guide=layerGuide(p,pattern,note.channel)!
    const burn=burnGuide(guide,'destination',{start:0,end:16},false,0,true)
    expect(burn.map(n=>n.channel)).toEqual([a.id,a.id])
    expect(burn[1]).toMatchObject({pitch:76,slide:true})
  })
  it('preserves source solos while suppressing independent notes on borrowed child buses',()=>{
    const {p,source,a,b,rack,pattern,note}=fixture()
    source.solo=true
    pattern.notes.push(stepNote(a.id,1,78))
    expect(layerSolo(p)).toEqual(new Set([source.id,a.id,b.id]))
    const score=windowScore(baseScore(p),[{id:'c',pattern:pattern.id,track:0,start:0,length:16}],new Set())
    const heard:string[]=[]
    visitWindow(score,0,16,false,c=>heard.push(c.id))
    expect(heard).toEqual([a.id,b.id])
    source.muted=true
    expect(layerRouter(p)(note)).toEqual([])
    expect(layerPreview(p,source,60,.7)).toEqual([])
    rack.thru=true
    expect(layerRouter(p)(note)).toEqual([note])
  })
  it('rejects feedback, chaining, missing or duplicate destinations and malformed presets',()=>{
    const {p,a,source,rack}=fixture()
    expect(validateLayers(p)).toBe(true)
    expect(canJoin(p,a.id,source.id)).toBe(false)
    expect(canJoin(p,source.id,a.id)).toBe(false)
    const check=()=>parseProject(JSON.parse(JSON.stringify(p)))
    for(const target of [source.id,a.id,'unknown']) {
      rack.branches.push(branch(target))
      expect(check).toThrow('instrument layers')
      rack.branches.pop()
    }
    expect(recall(p,rack,a.id)).toBe(false)
    rack.branches[0]!.gain=Infinity
    expect(validateLayers(p)).toBe(false)
  })
  it('applies controller links in a single undo transaction and cleans up deleted channels',()=>{
    const {p,a,b,rack,source}=fixture()
    rack.macros.push({name:'Blend',value:.5,links:[
      {target:a.id,field:'gain',from:1,to:0},{target:b.id,field:'pan',from:0,to:1},
    ]})
    const next=change(startHistory(p),d=>setLayerMacro(d,d.layers![0]!,0,.75))
    expect(next.current.layers![0]!.branches[0]!.gain).toBe(.5)
    expect(next.current.channels[2]!.pan).toBe(.5)
    expect(next.past[0]!.layers![0]!.macros[0]!.value).toBe(.5)
    expect(rack.branches[0]!.gain).toBe(1)
    expect(b.pan).toBe(0)
    removeChannel(p,a.id)
    expect(p.layers![0]!.macros[0]!.links).toHaveLength(1)
    expect(validateLayers(p)).toBe(true)
    unplug(p,source.id,b.id)
    expect(p.layers).toEqual([])
  })
  it('persists every factory stack, recalls custom links and leaves prior FX untouched',()=>{
    for(const stack of stacks) {
      const {p,source}=fixture()
      const before=JSON.stringify(p.inserts)
      const size=p.inserts.length
      installStack(p,source.id,stack)
      expect(JSON.stringify(p.inserts.slice(0,size))).toBe(before)
      expect(validateLayers(p)).toBe(true)
      const copy=parseProject(JSON.parse(JSON.stringify(p)))
      expect(copy.layers![0]!.branches).toHaveLength(stack.parts.length)
      const saved=cloneLayers(copy.layers)![0]!
      copy.layers=[]
      expect(recall(copy,saved,source.id)).toBe(true)
      expect(compileScore(copy,'pattern',copy.patterns[0]!.id).patterns.values().next().value?.entries.length).toBeGreaterThan(0)
    }
  })
})
