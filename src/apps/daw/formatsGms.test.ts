import { describe,expect,it } from 'vitest'
import { cloneGms, defaultGms, gmsCoarse, gmsOutput, gmsPitch, gmsVoices, gmsWaves, isGmsPatch } from './gms'
import { exportFlp, exportFst, importSequence } from './formats'
import { parseProject } from './persistence'
import { emptyProject, makeChannel } from './model'
import { gmsEnvelope } from './gmsAudio'
import { gmsPreset, gmsPresets } from './gmsPresets'
import { gmsWave } from './gmsTones'
import { chTarget } from './automation'
import { readGms,writeGms } from './formatsGms'

describe('GMS state and standalone presets',()=>{
  it('recognizes GMS in FL projects, channel states and standalone instruments',()=>{
    for(const [i,name] of gmsPresets.entries()){
      const p=emptyProject()
      const c=makeChannel('gms',name,1)
      c.gms=gmsPreset(i)
      p.channels.push(c)
      const keys=[0,1,2,7,12,15,41,48,55,60]
      p.automation=keys.map(j=>({id:'xy'+j,insert:1,target:chTarget(c.id,`gms${j}`),
        points:[{step:0,value:.25},{step:8,value:.75}]}))
      p.patterns[0]!.events=p.automation.map(a=>({...a,id:a.id+'p'}))
      for(const [data,file] of [[exportFlp(p),'p.flp'],[exportFst(p,c.id),'p.fst'],[writeGms(c.gms,false),'p.gmsynth']] as const){
        const back=parseProject(importSequence(data,file).project)
        expect(back.channels[0]).toMatchObject({source:'GMS',voice:'gms',gms:{name,waves:c.gms.waves}})
        expect(back.channels[0]!.gms?.values).toEqual(c.gms.values.map(Math.fround))
        if(file.endsWith('.flp')){
          expect(back.automation).toHaveLength(keys.length)
          expect(back.patterns[0]!.events).toHaveLength(keys.length)
        }
      }
    }
  })
  it('matches native pitch, output and unison thresholds and keeps every oscillator finite',()=>{
    expect(gmsCoarse(.75)).toBe(18)
    expect(gmsPitch(.75)).toBe(12)
    expect(gmsOutput(.75)/gmsOutput(.5)).toBeCloseTo(10)
    expect([.05,.07,.15,.2,1].map(gmsVoices)).toEqual([1,2,3,4,16])
    const v=defaultGms().values
    expect(gmsEnvelope(v,0)).toBe(0)
    expect(gmsEnvelope(v,8)).toBeCloseTo(v[6]!**2)
    for(const name of gmsWaves) {
      const samples=Array.from({length:512},(_,i)=>gmsWave(name,i/512))
      expect(samples.every(Number.isFinite)).toBe(true)
      expect(Math.max(...samples)-Math.min(...samples)).toBeGreaterThan(.5)
    }
  })
  it('decodes wrapped and plain revision 4 blocks and old revision 3 layouts',()=>{
    const p=defaultGms()
    p.page=3
    p.syncEnv=p.syncLfo=true
    p.values[51]=1
    const plain=writeGms(p,false)
    expect(new TextDecoder().decode(plain.subarray(4,23))).toBe('Synth Waves\\Saw.wav')
    const legacy=new Uint8Array(4948)
    legacy.set(plain.subarray(0,3588))
    legacy.set(plain.subarray(3600),3588)
    legacy[0]=51
    for(const bytes of [writeGms(p),plain,legacy]) {
      const patch=readGms(bytes)!
      expect(isGmsPatch(patch)).toBe(true)
      expect(patch.waves).toEqual(p.waves)
      expect(patch.syncLfo).toBe(bytes!==legacy)
      expect(patch.syncEnv).toBe(bytes!==legacy)
      expect(patch.values).toEqual(p.values.map(Math.fround))
      const cloned=cloneGms(patch)
      cloned.waves[1]='Triangle'
      cloned.values[1]=.75
      expect(patch.waves[1]).toBe('Square')
      expect(patch.values[1]).toBe(.5)
    }
  })
  it('never loads paths, scrubs unused bytes and rejects malformed oscillator settings',()=>{
    const bytes=writeGms()
    bytes.set(new TextEncoder().encode('private/not-in-bank.wav\0'),12)
    bytes.set(new TextEncoder().encode('local path\0'),1548)
    const view=new DataView(bytes.buffer)
    view.setFloat32(3608+197*4,Number.POSITIVE_INFINITY,true)
    const warnings=new Set<string>()
    const patch=readGms(bytes,warnings)!
    expect([...warnings].join(' ')).toContain('Unrecognized GMS')
    expect(patch.waves[0]).toBe('Saw')
    const rebuilt=writeGms(patch)
    expect(new TextDecoder().decode(rebuilt)).not.toMatch(/private|local path/)
    expect(rebuilt.slice(1548,3596).every(x=>x===0)).toBe(true)
    expect(readGms(bytes.slice(1))).toBeUndefined()
    expect(readGms(bytes.slice(0,4967))).toBeUndefined()
    view.setFloat32(3608,Number.NaN,true)
    expect(readGms(bytes)).toBeUndefined()
    patch.waves[1]='../unsupported'
    expect(()=>writeGms(patch)).toThrow(/Invalid/)
  })
})
