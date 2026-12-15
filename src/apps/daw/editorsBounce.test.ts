// @vitest-environment node
import { encodePcm } from './bounce'
import { describe,it,expect } from 'vitest'
import { bounceDefaults, hasSignal, placePrints, planBounce, planPatternPrint, printProject, unityPrintVelocity } from './editorsBounce'
import { newProject, stepNote, startHistory, change } from './project'
import { parseProject } from './persistence'
import { velocityGain } from './levels'
import { chTarget } from './automation'
import { type Project } from './model'
import { type TimeRange, compileScore } from './audioPlan'

function project() {
  const p=newProject()
  p.bpm=120
  const a=p.patterns[0]!
  a.notes=[stepNote(p.channels[0]!.id,0)]
  p.clips=[{id:'one',pattern:a.id,start:2,track:0,length:20,offset:14},
    {id:'two',pattern:a.id,start:3,track:2,length:4},{id:'three',pattern:a.id,start:1,track:3,length:6,muted:true}]
  return p
}
const sample={sample:'data:audio/wav;base64,AAAA',filename:'print.wav',duration:1,peaks:[.1]}
function plan(p:Project,area?:TimeRange,separate=true) {
  const result=planBounce(p,new Set(p.clips.map(c=>c.id)),{...bounceDefaults(),from:area?'range':'track',separate},area)
  if(typeof result==='string')throw new Error(result)
  return result
}
describe('Playlist consolidation',()=>{
  it('excludes muted placements, gives each track an unused row and keeps the full selected duration',()=>{
    const p=project()
    p.mutedTracks=[1]
    const area={start:4,end:16}
    const result=plan(p,area)
    expect(result.jobs.map(j=>j.track)).toEqual([4,5])
    const isolated=printProject(p,result.jobs[1]!)
    const score=compileScore(isolated,'song',p.patterns[0]!.id,area)
    expect(score.clips.map(c=>c.id)).toEqual(['two'])
    expect(score.cycles.duration).toBe(1.5)
  })
  it('retains channel and tempo automation, bypasses master processing and returns a unity signal',()=>{
    const p=project()
    p.inserts[0]!.pan=.4
    p.automation=['volume','tempo',chTarget(p.channels[0]!.id,'pan')].map((target,id)=>({
      id:String(id),insert:0,target,points:[{step:0,value:.5}],
    })) as Project['automation']
    const copy=printProject(p,plan(p).jobs[0]!)
    expect(copy.inserts[0]).toMatchObject({volume:1,pan:0})
    expect(copy.automation).toEqual(p.automation.slice(1))
    expect(velocityGain(unityPrintVelocity)*Math.SQRT1_2*1.25).toBeCloseTo(1,10)
  })
  it('splits and mutes only the selected region and restores all sources in one undo',()=>{
    const p=project()
    const history=startHistory(p)
    const planned=plan(p,{start:4,end:12},false)
    const h=change(history,d=>placePrints(d,planned,[sample]))
    const next=parseProject(JSON.parse(JSON.stringify(h.current)))
    expect(next.clips.filter(c=>c.track===0).map(c=>[c.start,c.length,c.offset,!!c.muted]))
      .toEqual([[2,2,14,false],[4,8,0,true],[12,10,8,false]])
    expect(next.clips.at(-1)).toMatchObject({start:4,length:8,track:1})
    expect(next.channels.at(-1)).toMatchObject({insert:0,volume:1,ignoreMasterPitch:true,audioClip:true})
    expect(h.past).toEqual([p])
    expect(p.clips).toHaveLength(3)
  })
  it('leaves a project untouched when the render is incomplete and rejects impossible destination rows',()=>{
    const p=project()
    const original=structuredClone(p)
    placePrints(p,plan(p),[sample])
    expect(p).toEqual(original)
    p.mutedTracks=Array.from({length:499},(_,i)=>i+1)
    expect(planBounce(p,new Set(['one']),bounceDefaults())).toMatch(/free Playlist/)
    p.mutedTracks=[]
    p.clips[0]!.length=24000
    expect(planBounce(p,new Set(['one']),bounceDefaults())).toMatch(/shorter/)
  })
})

it('renders a picker source as a new audio pattern without altering timeline contents',()=>{
  const p=project()
  const id=p.patterns[0]!.id
  const plan=planPatternPrint(p,new Set([id]),bounceDefaults().format)
  if(typeof plan==='string')throw new Error(plan)
  const result=change(startHistory(p),d=>placePrints(d,plan,[sample]))
  const out=parseProject(JSON.parse(JSON.stringify(result.current)))
  expect(out.clips).toEqual(p.clips)
  expect(out.patterns[1]!.notes).toHaveLength(1)
  expect(out.patterns[1]!.notes[0]!.channel).toBe(out.channels.at(-1)!.id)
  expect(out.channels.at(-1)!.audioClip).toBe(true)
  expect(out.patterns[1]!.length).toBe(p.patterns[0]!.length)
})

it('checks both channels before accepting a render and respects cancellation',async()=>{
  const controller=new AbortController()
  const silence=new Float32Array(12),right=new Float32Array(12)
  right[10]=.4
  for(const bits of [16,24,32] as const) {
    const blob=(data:Float32Array)=>new Blob([encodePcm(silence,data,{...bounceDefaults().format,bits})])
    expect(await hasSignal(blob(silence),bits,controller.signal)).toBe(false)
    expect(await hasSignal(blob(right),bits,controller.signal)).toBe(true)
  }
  controller.abort()
  await expect(hasSignal(new Blob([new Uint8Array(80)]),16,controller.signal)).rejects.toThrow()
})
