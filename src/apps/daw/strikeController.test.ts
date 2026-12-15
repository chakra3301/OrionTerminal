import { describe, expect, it } from 'vitest'
import { chTarget, fxTarget, setController } from './automation'
import { needsMemory, transfer } from './controllerBus'
import { exportFlp, importSequence } from './formats'
import { makeChannel, type Effect, type InternalLink } from './model'
import { parseProject } from './persistence'
import { newProject } from './project'
import { controllerTap, strikePlan, StrikeControllers } from './strikeController'
import { newSurface, insertWidget } from './surface'

const formula:Effect={type:'formula',enabled:true,mix:1,amount:.5,formula:'1-a'}
const panel=()=>{
  const p=newProject()
  const c=makeChannel('drumsynth','Kit',1)
  p.channels=[c]
  const surface=newSurface()
  insertWidget(surface,'knob',20,20,'Velocity').ports=[220]
  p.inserts[2]!.effects[4]={type:'surface',enabled:true,mix:1,amount:.5,surface,params:{s220:.6}}
  p.inserts[2]!.effects[0]={...formula,params:{a:.35}}
  setController(p,{insert:2,target:fxTarget(0,'formula','a')},{source:2,slot:4,output:'s220'})
  const target=chTarget(c.id,'perc4609')
  const link:InternalLink={insert:1,target,source:2,slot:0,output:'formula'}
  setController(p,link,{source:2,slot:0,output:'formula'})
  return {p,c,link}
}

describe('Controller links at note-on',()=>{
  it('evaluates surface to formula to pad, using one value per onset and sampling a timeline',()=>{
    const {p,c,link}=panel()
    p.automation.push({id:'curve',insert:2,target:fxTarget(4,'surface','s220'),points:[{step:0,value:.75},{step:4,value:.25}]})
    const values:number[]=[]
    const b=new StrikeControllers(p,true)
    b.register(c.id,link,x=>values.push(x))
    b.strike(c.id,0,0,120)
    b.strike(c.id,0,0,120)
    b.strike(c.id,.25,2,120)
    b.strike(c.id,.5,4,120)
    expect(values).toEqual([.25,.5,.75])
    expect(needsMemory(p,p.controllers![0]!)).toBe(false)
    const pat=new StrikeControllers(p,false)
    pat.register(c.id,link,x=>values.push(x))
    pat.strike(c.id,1,0,120)
    expect(values.at(-1)).toBeCloseTo(.4)
  })
  it('retains untouched values and applies envelope or keyboard controls at a shared onset',()=>{
    const {p,c,link}=panel()
    p.inserts[2]!.effects[4]!.surface!.waiting=[220]
    const keys=makeChannel('keyctrl','Keyboard',4)
    p.channels.push(keys)
    const values:number[]=[]
    const b=new StrikeControllers(p,true)
    b.register(c.id,link,v=>values.push(v))
    b.register(c.id,{...link,output:'velocity',source:0,slot:0,channel:keys.id},v=>values.push(v))
    b.strike(c.id,0,0,120)
    b.note(keys.id,60,.78,.125,1,0,120)
    b.strike(c.id,.125,1,120)
    expect(values).toEqual([.65,.65,.78])
  })
  it('restores banked DrumSynth targets beyond the first 256 addresses',()=>{
    const {p,c}=panel()
    const targets=['perc1','perc3073','perc4609','perc7653'] as const
    for(const target of targets)p.automation.push({id:target,insert:1,target:chTarget(c.id,target),
      points:[{step:0,value:.25},{step:4,value:.75}]})
    const q=parseProject(importSequence(exportFlp(p),'Kit.flp').project)
    expect(q.controllers?.map(t=>t.output).sort()).toEqual(['formula','s220'])
    expect(q.automation.map(t=>t.target.split(':').at(-1))).toEqual(targets)
  })
  it('omits dedicated hit processors until their output is also needed by a continuous control',()=>{
    const {p}=panel()
    const {skipped,project}=strikePlan(p)
    expect(skipped).toEqual(new Set([controllerTap(2,0),controllerTap(2,4)]))
    expect(project.inserts[2]!.effects[4]).toBeNull()
    expect(p.inserts[2]!.effects[4]?.type).toBe('surface')
    setController(p,{insert:3,target:'pan'},{source:2,slot:4,output:'s220'})
    expect(strikePlan(p).skipped).toEqual(new Set([controllerTap(2,0)]))
    setController(p,{insert:3,target:'volume'},{source:2,slot:0,output:'formula'})
    expect(strikePlan(p).project).toBe(p)
  })
  it('detects feedback between controls while allowing feedforward links against the slot order',()=>{
    const {p}=panel()
    const a=p.controllers![0]!
    expect(needsMemory(p,a)).toBe(false)
    const back={insert:2,target:fxTarget(4,'surface','s220')}
    expect(setController(p,back,{source:2,slot:0,output:'formula'})).toBe(true)
    expect(needsMemory(p,a)).toBe(true)
    expect(needsMemory(p,p.controllers!.at(-1)!)).toBe(true)
  })
  it('applies the native stereo and threshold curves in control space',()=>{
    expect(transfer({target:fxTarget(2,'stereo','width')})(1)).toBe(.125)
    expect(transfer({target:fxTarget(2,'limiter','compThreshold')})(.5)).toBeCloseTo((80+20*Math.log10((Math.sqrt(7)-1)/6))/80)
  })
})
