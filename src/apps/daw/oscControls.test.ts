import { describe, expect, it } from 'vitest'
import { activeTarget, changeMixer, chTarget, decodeTarget, targetValue, targets } from './automation'
import { exportFlEdits, exportFlp, importSequence, openFlSource } from './formats'
import { patchParameter } from './formatsFlAutomation'
import { readOsc3, writeOsc3 } from './formatsOsc3'
import { writeFlp } from './formatsFlWriter'
import { makeChannel, emptyProject, type Channel, type AutomationPoint } from './model'
import { initialModulation, isOscTarget, modFor, oscDials, oscIndex, oscKey, oscMix, oscPosition, oscTime,
  oscTimeValue, oscUnit, setOscDial, validModulation } from './oscControls'
import { modulationEngine, tension } from './oscEnvelope'
import { fastCoefficients, filterPair, modFilter } from './oscFilter'
import { oscState } from './oscStrip'
import { parseProject } from './persistence'
import { cloneProject, stepNote } from './project'
import { cloneOsc3, defaultOsc3 } from './synth'

function score(voice:'osc3'|'sample'='osc3'){
  const p=emptyProject(),c=makeChannel(voice,'Tone',1)
  if(voice==='osc3')c.osc3=cloneOsc3(defaultOsc3)
  p.channels.push(c)
  p.patterns[0]!.notes=[stepNote(c.id,0,60,8,.75)]
  p.clips.push({id:'clip',pattern:p.patterns[0]!.id,start:0,length:16,track:0})
  return {p,c}
}
const target=(c:Channel,n:number)=>({insert:c.insert,target:chTarget(c.id,oscKey(n))})
const dial=(c:Channel,n:number,raw:number)=>setOscDial(c,oscKey(n),oscUnit(n,raw))
describe('Oscillator controls and two-stage blend',()=>{
  it('remembers the balance under a fully wet third oscillator',()=>{
    const {c}=score()
    dial(c,6,32);dial(c,13,128)
    expect(c.osc3!.oscillators.map(x=>x.level)).toEqual([0,0,1])
    const saved=writeOsc3(c.osc3)
    c.osc3=readOsc3(new DataView(saved.buffer),0)
    expect(oscMix(c.osc3!)).toEqual([.25,1])
    dial(c,13,32)
    expect(c.osc3!.oscillators.map(x=>x.level)).toEqual([.5625,.1875,.25])
    expect(c.osc3!.hiddenMix).toBeUndefined()
  })
  it('accepts only implemented native targets and preserves revision 13 quality',()=>{
    const {p,c}=score()
    for(const k of ['osc02','osc21','osc22','osc23','osc40','osc108','osc109','osc112','osc114','osc-1'])expect(isOscTarget(k)).toBe(false)
    for(const n of oscDials.keys()){
      const t=target(c,n)
      expect(decodeTarget(t.target)?.key).toBe(oscKey(n))
      expect(patchParameter(p,c,n)?.target).toBe(t.target)
      expect(activeTarget(p,t)).toBe(true)
      expect(targets(p,1).some(r=>r.target===t.target)).toBe(true)
      expect(Number.isFinite(targetValue(p,t))).toBe(true)
      expect(oscIndex(oscKey(n))).toBe(n)
    }
    for(const hq of [true,false]){
      c.osc3!.highQuality=hq
      const bytes=writeOsc3(c.osc3)
      expect(bytes).toHaveLength(93)
      expect(readOsc3(new DataView(bytes.buffer),0)?.highQuality).toBe(hq)
    }
  })
  it('records the full native control range and preserves event and clip positions',()=>{
    const {p,c}=score()
    const points:AutomationPoint[]=[0,.25,.5,1].map((value,i)=>({value,step:2*i,shape:'hold'}))
    p.patterns[0]!.events=[0,2,3,4,5,6,13,20,34,46,51,68,102,110,111].map(n=>({...target(c,n),points,id:'v'+n}))
    p.automation=[1,8,15,103,113].map(n=>({...target(c,n),points:[{step:0,value:.25},{step:8,value:.75}],id:'a'+n}))
    const back=parseProject(importSequence(exportFlp(p),'controls.flp').project)
    for(const lane of p.patterns[0]!.events){
      const key=lane.target.split(':').pop()
      const copy=back.patterns[0]!.events?.find(v=>v.target.endsWith(':'+key))
      expect(copy,key).toBeDefined()
      for(const [i,point] of points.entries())expect(copy?.points[i]?.value).toBeCloseTo(point.value,1)
    }
    expect(back.automation.map(a=>a.target.split(':').pop()).sort()).toEqual(['osc1','osc103','osc113','osc15','osc8'])
  })
  it('stores modern modulation separately in history and patches original synthesis and envelope words together',()=>{
    const {p,c}=score()
    c.modulation=initialModulation()
    dial(c,41,1);dial(c,43,16000);dial(c,45,20100);dial(c,110,201)
    const {project,source}=openFlSource(exportFlp(p),'original.flp')
    const old=cloneProject(project),ch=project.channels[0]!
    changeMixer(project,target(ch,2),.5)
    changeMixer(project,target(ch,110),.25)
    dial(ch,43,15000);dial(ch,51,-80);dial(ch,113,7)
    ch.osc3!.highQuality=false
    expect(old.channels[0]!.modulation?.[20]).toBe(16000)
    expect(ch.attack).toBeCloseTo(oscTime(15000))
    const next=parseProject(importSequence(exportFlEdits(source,project),'edited.flp').project).channels[0]!
    expect(next.modulation).toEqual(ch.modulation)
    expect(next.osc3!.highQuality).toBe(false)
    expect(next.osc3!.oscillators[0]!.coarse).toBe(0)
    expect(oscPosition(next,'osc110')).toBe(.25)
  })
  it('retains sampler records before relinking, including their distinct automation addresses',()=>{
    const {p,c}=score('sample')
    c.modulation=initialModulation()
    dial(c,110,140);dial(c,111,75);dial(c,113,4)
    dial(c,41,1);dial(c,43,12000);dial(c,102,500)
    p.automation=[110,111,113].map(n=>({...target(c,n),points:[{step:0,value:.1},{step:8,value:.7}],id:'s'+n}))
    const file=writeFlp(p,new Map([[c.id,'relative-tone.wav']]))
    const {project,source}=openFlSource(file,'unlinked.flp')
    const loaded=project.channels[0]!
    expect(loaded.modulation).toEqual(c.modulation)
    expect(project.automation.map(a=>a.target.split(':').pop())).toEqual(['osc110','osc111','osc113'])
    expect(parseProject(project)).toBeTruthy()
    dial(loaded,110,92);dial(loaded,34,48);dial(loaded,103,15777)
    const next=importSequence(exportFlEdits(source,project),'edited.flp').project.channels[0]!
    expect(next.modulation).toEqual(loaded.modulation)
  })
  it('bounds imported controls and rejects non-finite, oversized and invalid states',()=>{
    const {p,c}=score()
    const state=modFor(c)
    expect(validModulation(state)).toBe(true)
    expect(validModulation(state.slice(1))).toBe(false)
    for(const [i,v] of [[20,0],[87,257],[90,8],[12,NaN],[69,88],[79,2401],[45,Infinity]] as const){
      const next=state.slice()
      next[i]=v;c.modulation=next
      expect(()=>parseProject(p)).toThrow()
    }
  })
})

describe('Instrument modulation DSP',()=>{
  it('retains the fitted default response and both distinct SVF resonance terms',()=>{
    const coeff=new Float64Array(8)
    modFilter(coeff,0,.5,.5,44100,fastCoefficients)
    expect(coeff[0]).toBeCloseTo(.039192,5)
    expect(coeff[4]).toBeCloseTo(.866045,5)
    modFilter(coeff,7,.5,.5,44100,fastCoefficients)
    expect(coeff[7]).toBeCloseTo(.016396,5)
    modFilter(coeff,2,.5,.5,44100,fastCoefficients)
    expect(coeff[0]).toBeCloseTo(.15001,4)
    expect(coeff[3]).toBeCloseTo(-1.57488,4)
  })
  it('keeps stereo histories independent and stable through sweeps',()=>{
    for(const rate of [22050,44100,48000,96000]){
      const f=filterPair(rate,fastCoefficients,modFilter)
      for(let mode=0;mode<8;mode++)for(let i=0;i<2048;i++){
        f.set(mode,i/2048,1-i/2048)
        const v=f.run(i===12?1:0,0)
        expect(Number.isFinite(v)&&Math.abs(v)<8).toBe(true)
        expect(f.run(0,1)).toBe(0)
      }
    }
  })
  it('does not restart completed envelope segments when a knob moves',()=>{
    const {c}=score()
    c.modulation=initialModulation()
    dial(c,41,1);dial(c,43,100);dial(c,44,100);dial(c,45,12000);dial(c,46,32)
    const {values}=oscState(c,120)
    const env=modulationEngine(values,120,1,0,0,oscTime,tension)
    expect(env.envelope(1,0)).toBe(1)
    expect(env.envelope(1,.2)).toBe(.25)
    values[43]=65536;values[46]=110
    expect(env.envelope(1,.25)).toBe(.25)
    expect(oscTime(oscTimeValue(.25))).toBeCloseTo(.25,4)
    expect(tension(.5,-128)).toBeCloseTo(.039,2)
  })
})

describe('early channel control scales',()=>{
  const word=(n:number)=>[n&255,n>>>8&255,n>>>16&255,n>>>24]
  function patch(version:string,body:number[]){
    const encoded=[...new TextEncoder().encode(version),0]
    const state=[11,...Array<number>(21).fill(0)].flatMap(word)
    const preset=[199,encoded.length,...encoded,64,0,0,21,2,201,7,51,120,32,79,115,99,0,213,state.length,...state,...body]
    const data=Uint8Array.from([70,76,104,100,6,0,0,0,48,0,1,0,96,0,70,76,100,116,...word(preset.length),...preset])
    const c=parseProject(importSequence(data,'old.fst').project).channels[0]!
    expect(c.voice).toBe('osc3')
    return c
  }
  const block=(tag:number,values:number[])=>[tag,4*values.length,...values.flatMap(word)]
  it('keeps early pan, volume, delay and gain in audible ranges',()=>{
    const c=patch('3.5.2',[
      ...block(219,[76,125,0,84,106,7]),...block(229,[0,128,0,0,0]),...block(209,[68,64,-1200,2,0]),
    ])
    expect(c.volume).toBe(125/128)
    expect(c.pan).toBe(.1875)
    expect(c.multiplier??1).toBe(1)
    expect(c.misc?.feedback).toBe(6800)
    expect(c.misc?.pan??0).toBe(0)
    expect(c.modulation?.slice(87)).toEqual([84,106,0,7])
  })
  it('joins the old filter event, rescales resonance and recovers short envelope flags',()=>{
    const c=patch('3.1.0',[
      ...block(219,[64,80,5]),...block(220,[76,40,3]),
      ...block(218,[0,0,100,100,100,100,0,100,0,100,100,0,5000,0]),
      ...block(218,[84,-1,100,100,100,100,128,23000,0,100,100,0,5000,0]),
    ])
    expect(c.tune).toBe(.05)
    expect(c.modulation?.slice(87)).toEqual([76,128,0,3])
    expect(c.modulation?.slice(31,34)).toEqual([0,-101,-101])
  })
  it('converts the pre-3.5.2 timing scale and preserves an open gate',()=>{
    const state=Array<number>(20).fill(0)
    state[10]=1;state[13]=48;state[14]=48;state[16]=193;state[18]=256
    const c=patch('3.5.0',block(215,state))
    expect(c.misc?.time??1024).toBe(1024)
    expect(c.misc?.gate??1447).toBe(1447)
    expect(c.misc?.direction).toBe(1)
    expect(patch('3.5.2',block(215,state)).misc?.gate).toBe(193)
  })
  it('does not magnify deliberately quiet controls in recent data',()=>{
    const low=patch('5.3.7',block(219,[64,100,0,256,0,0]))
    expect(low.volume).toBe(100/12800)
    expect(low.pan).toBe(-.99)
  })
})
