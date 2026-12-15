import { describe, it, expect } from 'vitest'
import { compileScore } from './audioPlan'
import { exportFlEdits, exportFlp, exportFsc, exportMidi, importSequence, inspectFlEdits, openFlSource } from './formats'
import { faderGain, velocityGain } from './levels'
import { emptyProject, makeChannel, type Project } from './model'
import { parseProject } from './persistence'
import { stepNote } from './project'
import { branch, emptyRack, layerMix, layerPreview, layerRouter } from './routingLayers'

function fixture() {
  const p=emptyProject()
  const c=makeChannel('sample','Layer',1)
  const left=makeChannel('osc3','Low',2),right=makeChannel('osc3','High',3)
  const spare=makeChannel('osc3','Extra',4)
  p.channels=[c,left,right,spare]
  c.volume=.5;c.pan=.25;c.sampler={root:48}
  const layer=emptyRack(c.id)
  layer.native=true;layer.thru=false
  layer.branches=[branch(left.id),branch(right.id)]
  p.layers=[layer]
  const pat=p.patterns[0]!
  pat.notes=[48,59,60,72].map((pitch,i)=>stepNote(c.id,i*4,pitch,2,.5))
  p.clips.push({id:'clip',pattern:pat.id,track:0,start:0,length:16})
  return {c,p,left,right,layer,pat}
}
const read=(bytes:Uint8Array)=>parseProject(importSequence(bytes,'layers.flp').project)
const names=(p:Project)=>p.layers?.[0]?.branches.map(b=>p.channels.find(c=>c.id===b.target)?.name)
describe('FL Layer channels',()=>{
  it('preserves parent notes and computes child key filters before pitch, gain and pan',()=>{
    const {p,c,left,right}=fixture()
    c.misc={low:58,high:62};left.misc={high:59};right.misc={low:60}
    const back=read(exportFlp(p))
    expect(names(back)).toEqual(['Low','High'])
    const source=back.channels[0]!,pat=back.patterns[0]!
    expect(pat.notes.map(n=>n.channel)).toEqual(Array(4).fill(source.id))
    const hits=compileScore(back,'pattern',pat.id).patterns.get(pat.id)!.entries.map(e=>e.note)
    expect(hits.map(n=>n.pitch)).toEqual([59,60])
    expect(hits.map(n=>n.channel)).toEqual([back.channels[1]!.id,back.channels[2]!.id])
    const low=hits[0]!
    expect(low.velocity).toBeCloseTo(.5)
    expect(layerMix(low)).toEqual({gain:faderGain(.5),pan:.25,tune:12})
    expect(layerPreview(back,source,57,.5)).toEqual([])
    const preview=layerPreview(back,source,59,.5)
    expect(preview.map(hit=>hit.channel.name)).toEqual(['Low'])
    expect(layerMix(preview[0]!.note!)).toEqual(layerMix(low))
    expect(layerMix(pat.notes[1]!)).toBeUndefined()
    const printed=read(exportFsc(back,pat.id,back.channels[1]!.id)).patterns[0]!.notes
    expect(printed.map(n=>n.pitch)).toEqual([71])
    expect(velocityGain(printed[0]!.velocity)).toBeCloseTo(velocityGain(.5)*faderGain(.5),2)
    const midi=importSequence(exportMidi(back,'pattern',pat.id),'part.mid').project
    expect(midi.patterns.flatMap(a=>a.notes.map(n=>n.pitch)).sort()).toEqual([71,72])
    source.muted=true
    expect(layerRouter(back)(pat.notes[1]!)).toEqual([])
  })
  it('chooses just one enabled branch per random note and retains crossfade flags',()=>{
    const {p,layer,pat}=fixture()
    layer.random=true
    const hits=Array.from({length:40},(_,start)=>({...pat.notes[0]!,start}))
    const route=layerRouter(p)
    const sequence=hits.map(n=>route(n)[0]!.channel)
    expect(new Set(sequence).size).toBe(2)
    expect(hits.map(n=>route(n)[0]!.channel)).toEqual(sequence)
    expect(hits.every(n=>route(n).length===1)).toBe(true)
    layer.branches[1]!.enabled=false
    expect(hits.every(n=>route(n)[0]!.channel===p.channels[1]!.id)).toBe(true)
    layer.branches[1]!.enabled=true
    layer.crossfade=true
    const mixed=importSequence(exportFlp(p),'layer.flp')
    expect(mixed.project.layers?.[0]).toMatchObject({native:true,random:true,crossfade:true})
    expect(mixed.warnings.join(' ')).toMatch(/Layer crossfade/)
    expect(()=>parseProject({...p,layers:[{...layer,random:1}]})).toThrow()
  })
  it('edits source addresses, parent triggers and mode while retaining original bytes on undo',()=>{
    const original=exportFlp(fixture().p)
    const {project:p,source}=openFlSource(original,'Layer.flp')
    const old=structuredClone(p)
    const row=p.layers![0]!,first=p.patterns[0]!.notes[0]!
    first.pitch=51
    row.random=true
    row.branches.reverse()
    row.branches.push(branch(p.channels[3]!.id))
    const next=read(exportFlEdits(source,p))
    expect(names(next)).toEqual(['High','Low','Extra'])
    expect(next.patterns[0]!.notes[0]).toMatchObject({channel:next.layers![0]!.source,pitch:51})
    expect(next.layers![0]!.random).toBe(true)
    row.branches.splice(0,2)
    expect(names(read(exportFlEdits(source,p)))).toEqual(['Extra'])
    row.branches[0]!.gain=.5
    expect(inspectFlEdits(source,p).blocked.join(' ')).toMatch(/Layer/)
    expect(()=>exportFlEdits(source,p)).toThrow(/Layer/)
    expect(read(exportFlp(p)).layers?.length??0).toBe(0)
    delete p.layers
    expect(read(exportFlEdits(source,p)).layers?.length??0).toBe(0)
    expect(exportFlEdits(source,old)).toEqual(original)
  })
})
