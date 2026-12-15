// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { compileScore } from './audioPlan'
import { layerGuide } from './editorsGuide'
import { keyNames, mappedKeys } from './editorsKeyNames'
import { flattenLayers } from './formatsFlChannel'
import { makePattern } from './model'
import { parseProject } from './persistence'
import { change, newProject, startHistory, stepNote } from './project'
import { cloneLayers, layerPreview, layerRouter, previewSwitch, validateLayers } from './routingLayers'
import { divide, join, recall } from './routingStacks'
import { hasVfx, mapAll, mapChord, mapKey, mapScale, neutral, validVfx, vfxOff } from './routingVfx'

function fixture() {
  const p=newProject()
  const [source,a,b]=p.channels
  join(p,source!.id,a!.id)
  join(p,source!.id,b!.id)
  const rack=p.layers![0]!
  rack.thru=false
  const pattern=p.patterns[0]!
  const event=(at:number,n:number,color=0)=>({...stepNote(source!.id,at,n,2,.75),color})
  const render=()=>compileScore(p,'pattern',pattern.id).patterns.get(pattern.id)!.entries.map(e=>e.note)
  return {p,source:source!,a:a!,b:b!,rack,pattern,event,render,first:rack.branches[0]!,second:rack.branches[1]!}
}

describe('Layer note processing',()=>{
  it('shows VFX mappings at Piano roll draw velocity and identifies only exact output scales',()=>{
    const {p,source,a,first,second}=fixture()
    second.enabled=false
    first.keys=mapScale(0,[0,2,4,5,7,9,11],3)
    first.colors=1<<3
    const map=mappedKeys(p,source,3)!
    expect(map.labels.get(60)).toBe('C5 E5 G5 · '+a.name)
    expect(map.modes).toContainEqual({root:0,scale:'Major'})
    expect(map.modes).toContainEqual({root:9,scale:'Natural minor'})
    expect(mappedKeys(p,source,0)!.modes).toEqual([])
    first.trigger=24
    expect(mappedKeys(p,source,3)!.labels.has(24)).toBe(false)
    second.enabled=true
    expect(mappedKeys(p,source,3)!.modes).toEqual([])
  })
  it('resolves switches in musical order including a same-time switch and a muted control',()=>{
    const {p,source,a,b,rack,pattern,event,render}=fixture()
    divide(rack,'switches')
    expect(keyNames(p,source).get(25)).toBe(b.name)
    pattern.notes.push(event(8,64),event(0,60),event(4,62),event(4,25),{...event(6,24),muted:true})
    expect(render().map(n=>[n.channel,n.pitch])).toEqual([[a.id,60],[b.id,62],[b.id,64]])
    const order=pattern.notes.map(n=>n.id)
    const guide=layerGuide(p,pattern,source.id)!
    const printed=flattenLayers(p)
    expect(guide.notes.map(n=>n.channel)).toEqual([b.id,a.id,b.id])
    expect(printed.patterns[0]!.notes.map(n=>n.channel)).toEqual([b.id,a.id,b.id])
    expect(pattern.notes.map(n=>n.id)).toEqual(order)
    const other=makePattern(2,16)
    other.notes.push(event(9,65))
    p.patterns.push(other)
    const route=layerRouter(p)
    expect(route(other.notes[0]!)[0]?.channel).toBe(a.id)
    rack.thru=true
    expect(route(pattern.notes[3]!)).toEqual([])
    expect(route(pattern.notes[0]!).map(n=>n.channel)).toEqual([source.id,b.id])
  })
  it('keeps the live latch independent of project playback and applies each color mask to previews',()=>{
    const {p,a,b,source,rack,pattern,event,render}=fixture()
    divide(rack,'switches')
    pattern.notes.push(event(1,60))
    expect(layerPreview(p,source,25,.8)).toEqual([])
    expect(previewSwitch(rack,source)).toBe(25)
    expect(layerPreview(p,source,60,.8)[0]?.channel).toBe(b)
    expect(render()[0]?.channel).toBe(a.id)
    divide(rack,'colors')
    expect(layerPreview(p,source,60,.8,0)[0]?.channel).toBe(a)
    expect(layerPreview(p,source,60,.8,1)[0]?.channel).toBe(b)
    expect(layerPreview(p,source,60,.8,15)).toEqual([])
    pattern.notes[0]!.color=1
    expect(render()[0]?.channel).toBe(b.id)
    divide(rack,'stack')
    expect(render()).toHaveLength(2)
  })
  it('maps chords before transpose, preserves slide intervals and sends one slide per branch',()=>{
    const {p,first,second,pattern,event,render,source}=fixture()
    second.enabled=false
    first.transpose=-12
    first.keys=mapChord([0,4,7])
    const root=event(0,60)
    pattern.notes.push(root,{...event(1,64),slide:true})
    const result=render()
    expect(result.map(n=>n.pitch)).toEqual([48,52,55])
    expect(new Set(result.map(n=>n.id)).size).toBe(3)
    const score=compileScore(p,'pattern',pattern.id)
    expect([...score.motion.values()].map(m=>m.points.at(-1)?.cents)).toEqual([400,400,400])
    expect(layerPreview(p,source,60,.75).map(e=>e.pitch)).toEqual(result.map(n=>n.pitch))
    first.keys=mapKey(first.keys,60,[])
    expect(render()).toEqual([])
    expect(layerPreview(p,source,60,.75)).toEqual([])
  })
  it('applies velocity, pan, tuning, release and mod shapes to previews, score and FL export',()=>{
    const {p,source,first,second,pattern,event,render}=fixture()
    second.enabled=false
    first.levels={velocity:{...neutral,invert:true},pan:{...neutral,amount:-25},
      fine:{...neutral,amount:10},release:{...neutral,amount:20},modX:{...neutral,amount:80},modY:{...neutral,amount:-80}}
    first.gain=1.5
    pattern.notes.push(event(0,60))
    const scaled={velocity:.375,pan:-.5,fine:240,release:.7,modX:1,modY:0}
    expect(render()[0]).toMatchObject(scaled)
    expect(layerPreview(p,source,60,.75)[0]?.note).toMatchObject(scaled)
    expect(layerPreview(p,source,60,0)).toHaveLength(0)
    expect(flattenLayers(p).patterns[0]!.notes[0]).toMatchObject(scaled)
    expect(pattern.notes[0]!.velocity).toBe(.75)
  })
  it('persists maps and curves independently of undo and recalled presets',()=>{
    const {p,first,rack,source}=fixture()
    first.keys=mapScale(0,[0,2,4,5,7,9,11],3)
    first.levels={pan:{...neutral,invert:true}}
    const preset=cloneLayers([rack])![0]!
    const h=change(startHistory(p),d=>{
      const row=d.layers![0]!.branches[0]!
      row.keys![60]![2]=72
      row.levels!.pan!.invert=false
    })
    const clone=parseProject(JSON.parse(JSON.stringify(h.current)))
    expect(clone.layers![0]!.branches[0]!.keys![60]).toEqual([60,64,72])
    expect(first.keys![60]).toEqual([60,64,67])
    expect(first.levels.pan?.invert).toBe(true)
    expect(recall(clone,preset,source.id)).toBe(true)
    expect(clone.layers![0]!.branches[0]!.keys![60]).toEqual([60,64,67])
    expect(clone.layers![0]!.branches[0]!.levels!.pan!.invert).toBe(true)
  })
  it('applies keyboard and velocity fades before mapping, preserving switches, preview, print and edit isolation',()=>{
    const {p,source,first,second,pattern,event,render}=fixture()
    second.enabled=false
    first.keyGain=Array(128).fill(0)
    first.keyGain![60]=.5
    first.velocityGain=Array(128).fill(0)
    first.velocityGain![96]=.8
    first.trigger=24
    first.keys=mapKey(undefined,60,[62,67])
    first.gain=1.5
    pattern.notes.push(event(0,24),event(1,60),event(2,61),{...event(4,60),velocity:.5})
    expect(render().map(n=>n.pitch)).toEqual([62,67])
    expect(render()[0]!.velocity).toBeCloseTo(.45)
    expect(layerPreview(p,source,60,.75)[0]!.velocity).toBeCloseTo(.45)
    expect(layerPreview(p,source,61,.75)).toHaveLength(0)
    first.absoluteVelocity=true
    expect(layerPreview(p,source,60,0)).toHaveLength(0)
    expect(layerPreview(p,source,60,.75)[0]!.velocity).toBeCloseTo(.6)
    first.levels={velocity:{...neutral,amount:10}}
    expect(render()[0]!.velocity).toBeCloseTo(.7)
    expect(flattenLayers(p).patterns[0]!.notes[0]!.velocity).toBeCloseTo(.7)
    const copy=parseProject(JSON.parse(JSON.stringify(p)))
    const updated=change(startHistory(copy),d=>{
      const row=d.layers![0]!.branches[0]!
      row.keyGain![60]=0
      row.velocityGain![96]=0
    })
    expect(layerPreview(updated.current,source,60,.75)).toHaveLength(0)
    expect(layerPreview(copy,source,60,.75)[0]!.velocity).toBeCloseTo(.7)
    Object.assign(first,vfxOff)
    expect(hasVfx(first)).toBe(false)
  })
  it('rejects partial or malformed splitter curves',()=>{
    for(const invalid of [null,Array(127).fill(.5),Array(129).fill(0),Array(128).fill(-1),
      Array(128).fill(1.01),Array(128).fill(NaN),new Array(128)]) {
      expect(validVfx({keyGain:invalid as number[]})).toBe(false)
      expect(validVfx({velocityGain:invalid as number[]})).toBe(false)
    }
    expect(validVfx({absoluteVelocity:1 as unknown as boolean})).toBe(false)
  })
  it('guards malformed VFX maps, scalers, switch keys and masks',()=>{
    const {p,first}=fixture()
    expect(validVfx({keys:mapAll(n=>[n])})).toBe(true)
    expect(mapAll(n=>[n])).toBeUndefined()
    expect(mapKey(undefined,11,[127,-2,1,1,129])).toEqual({11:[1,127]})
    for(const invalid of [{colors:65536},{colors:-1},{trigger:128},{trigger:.5},{trigger:null},{keys:null},
      {keys:{128:[60]}},{keys:{'01':[60]}},{keys:{4:['4']}},{keys:{0:[1,1]}},{keys:{0:[1,2,3,4,5,6,7,8,9]}},
      {levels:{velocity:{...neutral,gain:NaN}}},{levels:{custom:neutral}},{levels:[]}]) {
      const prior={...first}
      Object.assign(first,invalid)
      expect(validateLayers(p)).toBe(false)
      Object.assign(first,{colors:undefined,trigger:undefined,keys:undefined,levels:undefined},prior)
    }
  })
})
