// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { chTarget, fxTarget, link, setController, swapTargets, updateTargets } from './automation'
import { needsMemory, transfer } from './controllerBus'
import { controllerDecay, controllerPeriod, controllerVolume, controlShape, lfoWave } from './controllerMath'
import { exportFlp, importSequence } from './formats'
import { readController, writeController } from './formatsController'
import { compileFormula, evaluateFormula } from './formula'
import type { Effect, InternalLink } from './model'
import { parseProject } from './persistence'
import { cloneProject, newProject } from './project'

const value=(s:string,a=0,b=0,c=0)=>evaluateFormula(compileFormula(s),new Float64Array(196),0,a,b,c,2,135)
const peak:Effect={type:'peak',amount:.5,mix:1,enabled:true,params:{peakAmount:-.5,mute:1,speed:12345}}
const formula:Effect={type:'formula',amount:.5,mix:1,enabled:true,formula:'a+b+c',params:{a:.25,b:.5,c:.125}}
const volume={insert:2,target:'volume'} as const
const source={source:1,slot:2,output:'peak',mapping:'1-Input'} as const
function song(){
  const p=newProject()
  p.inserts[1]!.effects[2]={...peak}
  p.inserts[1]!.effects[5]={...formula}
  setController(p,volume,source)
  return p
}
const binary=(a:Uint8Array)=>new DataView(a.buffer,a.byteOffset,a.length)

describe('Formula Controller',()=>{
  it('handles nested calls and the standard controls without interpreting application code',()=>{
    expect(value('1-A*b+C-.25',.5,.75,.125)).toBe(.5)
    expect(value('case(IfG(b,0), 1/2^2, ln(1))',0,.5)).toBe(.25)
    expect(value('sum(1e-1, .2, .3, cos(pi) * -0.1)')).toBeCloseTo(.7)
    expect(value('sin(songtime*pi/4)*gettempo/270')).toBeCloseTo(.5)
    expect(value('2^3^2/1024')).toBe(.5)
    expect(value('1/0+sqrt(-1)')).toBe(0)
    expect(value('a+b+c',1,1,1)).toBe(1)
    expect(value('0-.1')).toBe(0)
    expect(value('seededrand(8)')).toBe(value('seededrand(8)'))
  })
  it('rejects unknown syntax, wrong arities and excessive programs',()=>{
    for(const s of ['','sin()','cos(a,b)','a b','a=','sum(,a)','eval(a)','2**3','pi.constructor','Input[1]','window','__proto__','constructor','+','()','a'.repeat(1025),'('.repeat(40)+'a'+')'.repeat(40),'a+'.repeat(100)+'b'])
      expect(()=>compileFormula(s),s).toThrow()
    expect(()=>compileFormula('a+Input',true)).toThrow()
    expect(()=>compileFormula('songtime',true)).toThrow()
    expect(transfer({mapping:'1-Input*Input',target:'volume'})(.5)).toBe(.75)
    expect(transfer({mapping:'Input/2',target:chTarget('test','volume')})(.5)).toBe(.2)
  })
  it('preserves old and modern plugin encodings and refuses overreads',()=>{
    const samples:Effect[]=[peak,formula,{...formula,formula:''},
      {...formula,formulaVersion:2,formulaInfo:'{\\rtf1 Demo}'},
      {...formula,formulaVersion:4,formulaPage:1,formulaInfo:'Écho · 音量'.repeat(60)}]
    for(const effect of samples){
      const bytes=writeController(effect)
      const kind=effect.type==='peak'?'peak':'formula'
      const decoded=readController(kind,binary(bytes))!
      expect(decoded.type).toBe(kind)
      expect(writeController(decoded)).toEqual(bytes)
      expect(readController(kind,binary(bytes.subarray(0,-1)))).toBeUndefined()
    }
    expect(writeController(samples[2]!)).toHaveLength(19)
    const damaged=writeController(formula)
    damaged[16]=255
    expect(readController('formula',binary(damaged))).toBeUndefined()
  })
})
describe('internal controller links',()=>{
  it('keeps every output and target when saving and reopening a project',()=>{
    const p=song()
    setController(p,{insert:3,target:'pan'},{...source,output:'sum'})
    setController(p,{insert:4,target:'volume'},{...source,output:'lfo'})
    setController(p,{insert:1,target:chTarget(p.channels[0]!.id,'volume')},{source:1,slot:5,output:'formula'})
    const q=importSequence(exportFlp(parseProject(p)),'controls.flp').project
    expect(parseProject(q).controllers?.map(t=>t.output).sort()).toEqual(['formula','lfo','peak','sum'])
    expect(q.controllers?.find(t=>t.output==='peak')).toMatchObject({...volume,...source})
    expect(q.inserts[1]!.effects[5]!.formula).toBe('a+b+c')
  })
  it('updates moved slots without editing history and forgets removed sources',()=>{
    const p=song(),q=cloneProject(p)
    const slots=q.inserts[1]!.effects
    ;[slots[3],slots[2]]=[slots[2]!,slots[3]!]
    swapTargets(q,1,2,3)
    expect(parseProject(q).controllers?.[0]?.slot).toBe(3)
    expect(p.controllers?.[0]?.slot).toBe(2)
    slots[3]=null
    updateTargets(q)
    expect(q.controllers??[]).toHaveLength(0)
  })
  it('protects channel assignment and refuses invalid mappings',()=>{
    const p=song()
    link(p,{...volume,channel:1,cc:7})
    expect(p.controllers).toBeUndefined()
    expect(setController(p,volume,{...source,slot:5})).toBe(false)
    expect(setController(p,volume,{...source,mapping:'unknown'})).toBe(false)
    expect(p.links).toHaveLength(1)
    expect(setController(p,volume,source)).toBe(true)
    expect(p.links).toHaveLength(0)
    p.controllers!.push({...source,...volume})
    expect(()=>parseProject(p)).toThrow(/duplicate controller/)
  })
  it('breaks feedback paths while leaving feed-forward paths immediate',()=>{
    const p=song()
    const t=p.controllers![0]!
    expect(needsMemory(p,t)).toBe(false)
    const before:InternalLink={...t,insert:1,target:fxTarget(0,'balance','volume')}
    expect(needsMemory(p,before)).toBe(true)
    expect(needsMemory(p,{...before,target:fxTarget(4,'balance','volume')})).toBe(false)
    expect(needsMemory(p,{...t,insert:1})).toBe(false)
    p.inserts[2]!.route=1
    expect(needsMemory(p,t)).toBe(true)
    p.inserts[2]!.route=0
    p.inserts[2]!.sends=[{insert:1,amount:.5}]
    expect(needsMemory(p,t)).toBe(true)
  })
  it('fits tempo-scaled detector slopes, control curves and tick-aligned speeds',()=>{
    expect(controllerDecay(0)).toBe(0)
    expect(controllerDecay(40)).toBeCloseTo(.6445,3)
    expect(controllerDecay(40,60)).toBe(controllerDecay(40)/2)
    expect(controllerPeriod(10000,120)).toBe(29/120)
    expect(controllerPeriod(10000,960)).toBe(230/960)
    expect(controllerPeriod(0,96)).toBe(3/96)
    expect(controllerVolume(-1)).toBe(-1)
    expect(controllerVolume(.5)).toBeCloseTo(.2898979)
    expect(controlShape(.25,.5)).toBeCloseTo(1-controlShape(.75,-.5))
    expect([0,.25,.5,.75].map(x=>lfoWave(x,1))).toEqual([.5,1,.5,0])
  })
})
