import { describe,expect,it } from 'vitest'
import { chTarget, changeMixer, targetValue, targets } from './automation'
import { exportFlp, exportFst, importSequence } from './formats'
import { readPercussion, writeDmpatch, writePercussion } from './formatsPercussion'
import { faderGain } from './levels'
import { emptyProject, makeChannel } from './model'
import { parseProject } from './persistence'
import { clonePercussion, defaultPercussion, isPercussionPatch, normalizePercussion, percussionNames, type PercussionVoice } from './percussion'
import { beatPattern, changeBeat } from './percussionSequence'
import { liveHz, kickFrequency, padFrequency, synthesizePercussion } from './percussionVoice'
import { PercussionStrip } from './percussionAudio'

const kinds=Object.keys(percussionNames) as PercussionVoice[]
const peak=(x:Float32Array)=>x.reduce((a,v)=>Math.max(a,Math.abs(v)),0)
const factory=(kind:PercussionVoice)=> {
  const project=emptyProject()
  const channel=makeChannel(kind,'Test',1)
  project.channels.push(channel)
  return {project,channel,patch:channel.percussion!}
}

describe('drum generator codecs',()=>{
  it('places live slots 0–23 on MIDI keys 48–71 and then keys 0–47 and 72–119',()=>{
    const p=defaultPercussion('drumsynth')
    p.pads!.forEach((a,i)=>a.name=String(i))
    p.selected=51
    const b=writePercussion(p)
    let cursor=8
    const slots=Array.from({length:120},()=>{
      const len=b[cursor++]!,text=new TextDecoder().decode(b.subarray(cursor,cursor+len))
      cursor+=len
      return Number(text)
    })
    expect(slots).toEqual([...Array.from({length:72},(_,i)=>(i+48)%72),...Array.from({length:48},(_,i)=>i+72)])
    const decoded=readPercussion('Fruity DrumSynth Live',b)!
    expect(decoded.selected).toBe(51)
    expect(decoded.pads![48]!.name).toBe('48')
  })
  it('keeps the verified drum generator controls, including the first Drumaxx pad, in FL automation clips',()=>{
    for(const kind of ['drumpad','bassdrum','fruitkick','drumaxx'] as const){
      const {project,channel}=factory(kind)
      project.automation=[{id:'a',target:chTarget(channel.id,'perc0'),insert:1,
        points:[{step:0,value:.125},{step:4,value:.75}]}]
      const p=parseProject(importSequence(exportFlp(project),'a.flp').project)
      expect(p.automation[0]?.target).toBe(chTarget(p.channels[0]!.id,'perc0'))
      expect(p.automation[0]?.points.map(pt=>pt.value)).toEqual([.125,.75])
    }
  })
  it('keeps all five generators editable across FLP, FST and project saves',()=>{
    for(const kind of kinds){
      const {project,channel,patch}=factory(kind)
      const next=clonePercussion(patch)
      const values=next.pads?.[0]?.values??next.values
      values[0]=.25
      expect(values[0]).not.toBe((patch.pads?.[0]?.values??patch.values)[0])
      channel.percussion=next
      const wire=writePercussion(next)
      for(const [bytes,name] of [[exportFlp(project),'test.flp'],[exportFst(project,channel.id),'test.fst']] as const){
        const result=importSequence(bytes,name)
        const c=parseProject(result.project).channels[0]!
        expect(c.voice).toBe(kind)
        expect(c.source).toBe(percussionNames[kind])
        expect(writePercussion(c.percussion!)).toEqual(wire)
        expect(result.warnings.join(' ')).toContain('Orion percussion')
      }
      expect(readPercussion(percussionNames[kind],wire.subarray(3))).toBeUndefined()
      expect(readPercussion(percussionNames[kind],wire.subarray(0,18))).toBeUndefined()
    }
  })
  it('upgrades all three .dmpatch versions and rejects non-finite values',()=>{
    const p=defaultPercussion('drumpad')
    p.name='Steel · 1'
    const b=writeDmpatch(p)
    expect(importSequence(b,'one.dmpatch').project.channels[0]?.percussion?.name).toBe(p.name)
    for(const [version,size] of [[1,268],[2,272],[3,288]] as const){
      const v=Array.from(p.values)
      if(version<3)v.splice(15,3)
      if(version<2)v.splice(12,1)
      const data=b.slice(0,size)
      data[0]=48+version
      const view=new DataView(data.buffer)
      v.forEach((x,i)=>view.setFloat32(132+i*4,x,true))
      expect(readPercussion('Drumpad',data)?.values).toEqual(p.values.map(Math.fround))
      view.setFloat32(140,NaN,true)
      expect(()=>importSequence(data,'bad.dmpatch')).toThrow(/damaged/)
    }
  })
  it('limits sample references, excludes stale bytes and validates all pads and pattern data',()=>{
    const bass=defaultPercussion('bassdrum')
    bass.noise='Hard Clap.wav'
    const data=writePercussion(bass)
    expect(readPercussion('BassDrum',data)?.noise).toBe(bass.noise)
    data.set(new TextEncoder().encode('../../private/unknown.wav\0'),268)
    const rebuilt=writePercussion(readPercussion('BassDrum',data)!)
    expect(new TextDecoder().decode(rebuilt)).not.toContain('private')
    bass.noise='../bad.wav'
    expect(()=>writePercussion(bass)).toThrow(/Invalid/)
    const kit=defaultPercussion('drumaxx')
    const bytes=writePercussion(kit)
    new DataView(bytes.buffer).setFloat32(268+5*4,Infinity,true)
    expect(readPercussion('Drumaxx',bytes)).toBeUndefined()
    changeBeat(kit,15,b=>b.steps=32)
    kit.patterns![15]!.data='!'
    expect(isPercussionPatch(kit)).toBe(false)
    kit.patterns=undefined
    kit.pads![15]!.key=-1
    expect(isPercussionPatch(kit)).toBe(false)
  })
  it('extracts independent 64-step kit patterns with the current MIDI keys and velocity',()=>{
    const kit=defaultPercussion('drumaxx')
    kit.pads![15]!.key=100
    kit.pads![14]!.pan=.25
    kit.pads![2]!.mute=true
    changeBeat(kit,8,(b,data)=>{
      b.steps=64
      data[0]=255
      data[15*64+63]=192
      data[13]=44
    })
    const copy=readPercussion('Drumaxx',writePercussion(kit))!
    expect(copy.pads![14]!.pan).toBe(.25)
    expect(copy.pads![2]!.mute).toBe(true)
    const pat=beatPattern(copy,8,'ch',4)
    expect(pat.length).toBe(64)
    expect(pat.notes).toMatchObject([
      {channel:'ch',start:0,pitch:36,length:1,velocity:1},
      {channel:'ch',start:63,pitch:100,length:1,velocity:64/127},
    ])
    expect(beatPattern(copy,0,'ch',4).notes).toHaveLength(0)
  })
  it('automates the editor-selected pad independently of pitch remaps and later selection changes',()=>{
    const {project,channel,patch}=factory('drumaxx')
    patch.selected=9
    const t={insert:1,target:chTarget(channel.id,'perc605')}
    expect(targets(project,1).some(a=>a.target===t.target)).toBe(true)
    changeMixer(project,t,.96)
    patch.selected=0
    patch.pads![9]!.key=30
    expect(targetValue(project,t)).toBe(.96)
    expect(patch.pads![9]!.values[29]).toBe(.96)
    const n={connect(){},disconnect(){}} as unknown as GainNode
    const bank=new PercussionStrip({createGain:()=>n} as unknown as BaseAudioContext,channel,n)
    const f=bank.control('perc605')
    f(0,0,true);f(1,2,false);f(.1,3,true)
    expect(bank.snapshot(9,patch.pads![9]!.values,1)[29]).toBe(.5)
    expect(bank.snapshot(9,patch.pads![9]!.values,2.99)[29]).toBe(1)
    expect(bank.snapshot(9,patch.pads![9]!.values,3)[29]).toBe(.1)
    expect(bank.snapshot(0,patch.pads![0]!.values,1)).toEqual(patch.pads![0]!.values)
    bank.destroy()
  })
})

describe('synthesized percussion',()=>{
  it('renders finite bounded sounds and silence-safe extreme settings at multiple rates',()=>{
    for(const kind of kinds){
      const p=defaultPercussion(kind)
      const v=p.pads?.[p.selected!]!.values??p.values
      for(const [rate,x] of [[44100,v],[16000,v.map(()=>0)],[16000,v.map(()=>1)]] as const){
        const data=synthesizePercussion(kind,x,rate,.8,.3)
        expect(data.every(Number.isFinite)).toBe(true)
        expect(data.length).toBeLessThanOrEqual(4*rate)
        expect(data.at(-1)).toBeCloseTo(0)
        expect(peak(data)).toBeLessThanOrEqual(2)
        if(x===v)expect(peak(data)).toBeGreaterThan(.001)
      }
    }
  })
  it('matches pitch, peak and attack checks from independent synthetic reference sweeps',()=>{
    const probes:[PercussionVoice,number[],number,number][]=[
      ['fruitkick',[0,-600,47,115,0,0],.08943,1],
      ['fruitkick',[0,-600,47,115,0,128],.06426,1],
      ['drumsynth',[86,0,0,0,500,0,0,79,85,0,500,0,0,50,0,-1,0,0,0,0,0,100,0,0,1,0,0,0,0,0,0,0,0,0,60,0,-1,0],.01997,1],
      ['bassdrum',[.50,.5,.58,.6,.18,0,.33,.37,.28,.5,.5,.5,.5,1,.22,0,.35,.4,.6,.5,.5,0,.95],.03435,1],
      ['drumpad',[1,0,.42,.28,0,.4,.68,.42,.41,.56,.52,.66,1,0,0,.5,.5,0,.45,.52,.34,.5,.5,.53,.88,.51,.12,0,1,.5,0,0,0,0,0,0,0,0],.00451,246],
    ]
    for(const [kind,v,amplitude,onset] of probes) {
      const data=synthesizePercussion(kind,v.map((n,i)=>normalizePercussion(kind,i,n)),44100,100/128,.625)
      const max=peak(data)
      expect(Math.abs(max*faderGain(.70)*faderGain(.45)/amplitude-1)).toBeLessThan(.025)
      expect(Math.abs(data.findIndex(x=>Math.abs(x)>max/200)-onset)).toBeLessThanOrEqual(2)
    }
    expect(kickFrequency(.25)).toBeCloseTo(46.249,2)
    expect(liveHz(.5)).toBeCloseTo(505,0)
    expect(padFrequency(.66,.5)).toBeCloseTo(55.56,1)
    expect(padFrequency(.66,1)/padFrequency(.66,.5)).toBe(2)
  })
})
