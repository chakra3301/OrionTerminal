// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { emptyProject, makeChannel, stepsPerBeat, uid } from './model'
import { parseProject } from './persistence'
import { exportAutomationPreset, importAutomationPreset, prepareAutomationPreset } from './formatsAutomationPreset'
import { FLWriter, exportFst } from './formatsFlWriter'
import { flEvents } from './formatsFlReader'
import { Reader } from './formatsBinary'
import { importSequence } from './formats'
import { setSample } from './media'
import { preparePresets } from './presets'
import { valueAt } from './curve'

const target={insert:1,target:'volume'} as const
const setup=()=>{
  const p=emptyProject()
  p.channels.push(makeChannel('sample','Synth',1))
  return p
}
const legacy=(bad=false)=>{
  const out=new FLWriter()
  out.numeric(64,2)
  out.numeric(21,5)
  const levels=new Uint8Array(24)
  const d=new DataView(levels.buffer)
  d.setInt32(0,16,true)
  d.setInt32(4,112,true)
  out.blob(219,levels)
  const data=new Uint8Array(21+16*5+36)
  const view=new DataView(data.buffer)
  view.setUint32(9,4,true)
  view.setUint32(13,1,true)
  view.setUint32(17,bad?60000:5,true)
  const rows=[[0,0,0],[.25,1,.2],[.25,1,0],[0,0,0],[1,0,0]]
  for(const [i,row] of rows.entries())row.forEach((v,n)=>view.setFloat32(21+16*i+n*4,v,true))
  out.blob(234,data)
  const raw=out.finish(32,3)
  raw.set(new TextEncoder().encode('4.6.1\0'),24)
  return raw
}

describe('Automation Clip FST',()=>{
  it('decodes float beat deltas, legacy gain scale, tension and same-step jumps',()=>{
    const preset=importAutomationPreset(legacy(),'Gate.fst')!
    expect(preset.name).toBe('Gate')
    expect(preset.points.map(q=>[q.step,q.value])).toEqual([[0,.125],[.25,.875],[.5,.875],[.5,.125],[1.5,.125]])
    expect(preset.points[0]!.shape).toBe('curve')
    expect(preset.points[0]!.tension).toBeCloseTo(.2)
    expect(valueAt(preset.points,.5)).toBe(.125)
    const p=setup()
    p.signature={numerator:7,denominator:8}
    const plan=prepareAutomationPreset(p,preset,target,{kind:'new',track:6,step:3})
    expect(plan.length).toBe(1.5*stepsPerBeat(p))
    plan.apply(p)
    parseProject(p)
    const points=p.automation[0]!.points
    const bytes=exportAutomationPreset(p,target,points,'Gate')
    expect(importAutomationPreset(bytes,'Gate.fst')!.points).toEqual(preset.points)
  })
  it('targets a single trimmed placement or the shared curve with distinct undo edits',()=>{
    const p=setup()
    const input=importAutomationPreset(legacy(),'Level.fst')!
    const clips=[0,8,16].map(start=>({id:uid(),track:4,start,length:8,offset:1}))
    const old=[{step:0,value:.25}]
    p.automation.push({...target,id:uid(),points:old,clips})
    const one=prepareAutomationPreset(p,input,target,{kind:'clip',id:clips[1]!.id},8,true)
    expect(one.points[0]!.value).toBe(.875)
    expect(one.points.at(-1)!.step).toBe(8)
    expect(clips[1]!.offset).toBe(1)
    one.apply(p)
    expect(p.automation[0]!.points).toBe(old)
    expect(clips[1]!.offset).toBeUndefined()
    expect(clips[0]!.offset).toBe(1)
    const shared=prepareAutomationPreset(p,input,target,{kind:'source'})
    shared.apply(p)
    expect(p.automation[0]!.points).toBe(shared.points)
    expect(p.automation[0]!.clips![1]!.points).toBe(one.points)
    const more=prepareAutomationPreset(p,input,target,{kind:'new',step:24,track:2},12)
    more.apply(p)
    expect(p.automation[0]!.clips!.at(-1)).toMatchObject({start:24,length:12,track:2,points:more.points})
    parseProject(p)
  })
  it('rejects bad envelopes, wrong channel types and out-of-range additions without mutations',()=>{
    expect(()=>importAutomationPreset(legacy(true),'broken.fst')).toThrow(/envelope/)
    const p=setup(),preset=importAutomationPreset(legacy(),'Gate.fst')!
    expect(importAutomationPreset(exportFst(p,p.channels[0]!.id),'Sampler.fst')).toBeUndefined()
    expect(()=>prepareAutomationPreset(p,preset,target,{kind:'new',track:500,step:6})).toThrow(/track/)
    expect(()=>prepareAutomationPreset(p,preset,target,{kind:'new',track:2,step:1e6})).toThrow(/range/)
    expect(()=>prepareAutomationPreset(p,preset,target,{kind:'clip',id:'unknown'})).toThrow(/existing/)
    expect(p.automation).toEqual([])
  })
})

describe('channel settings FST',()=>{
  it('writes sample controls and a leaf-only reference, without source audio or mixer assignment',()=>{
    const p=setup()
    const ch=p.channels[0]!
    Object.assign(ch,{source:'old/path/İz.wav',sample:'data:audio/wav;base64,SENTINEL',volume:.375,pan:-.25,
      normalize:true,reverse:true,sampleStart:.125,sampleEnd:.875,tune:-3,
      sampler:{root:45,cut:4,prePogo:15,preTrim:235,preLoop:true,time:2}})
    const raw=exportFst(p,ch.id)
    expect(raw[8]).toBe(32)
    const r=new Reader(raw)
    r.take(14)
    const rows=[...flEvents(r)]
    expect(rows.some(r=>[22,104,213].includes(r.id))).toBe(false)
    expect(new TextDecoder('utf-16le').decode(rows.find(r=>r.id===196)!.payload)).toBe('İz.wav\0')
    expect(new TextDecoder().decode(raw)).not.toContain('SENTINEL')
    const loaded=importSequence(raw,'sample.fst')
    const c=parseProject(loaded.project).channels[0]!
    expect(c).toMatchObject({voice:'sample',source:'İz.wav',insert:0,tune:-3,volume:.375,pan:-.25,
      sampler:ch.sampler,normalize:true,reverse:true,sampleStart:.125,sampleEnd:.875})
  })
  it('retains the source when replacing a sample with a settings-only preset, and retains settings on first attachment',async()=>{
    const p=setup(),ch=p.channels[0]!
    ch.sampler={preFadeOut:160,preInvert:true}
    ch.reverse=true
    const bytes=exportFst(p,ch.id)
    const file=new File([bytes],'Fade.fst')
    const sample={filename:'tone.wav',duration:1,sample:'data:audio/wav;base64,QkFC',peaks:[1]}
    const first=importSequence(bytes,'Fade.fst').project.channels[0]!
    setSample(first,sample,true)
    expect(first).toMatchObject({source:'tone.wav',reverse:true,sampler:ch.sampler})
    setSample(ch,sample,true)
    const prepared=await preparePresets([file],p,1,new AbortController().signal,ch.id)
    prepared.apply(p)
    expect(p.channels[0]).toMatchObject({id:ch.id,insert:1,name:'Fade',source:'tone.wav',sample:sample.sample,
      reverse:true,sampler:{preFadeOut:160,preInvert:true}})
  })
})
