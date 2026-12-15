import { describe, expect, it } from 'vitest'
import { unzipSync } from 'fflate'
import { exportFlp, exportFst, exportPlayableFlZip, importFlZip, importSequence } from './formats'
import { cloneDirectWave, embeddedWave, isDirectWavePatch, linkWave, readDirectWave, waveReferences, type DirectWavePatch } from './formatsDirectWave'
import { wavePlans, writeDirectWave } from './formatsWaveWriter'
import { parseProject } from './persistence'
import { emptyProject, makeChannel } from './model'
import { fontChannel, type SoundFontPatch } from './font'
import { findReferences } from './library'
import { waveEnvelope, waveGain, wavePan, waveVelocityKey } from './directWaveVoice'
import { panPair } from './levels'
import { WaveControls, waveControls, zoneEnvelope } from './directWaveControls'
import { changeMixer, chTarget, targetValue, targets } from './automation'

const preset=():DirectWavePatch=>({name:'Layers',volume:.625,zones:[{
  filename:'Tone.wav',root:60,low:20,high:95,velMin:0,velMax:127,volume:.5,pan:.25,velocityAmount:1,
  rate:44100,frames:32,channels:2,loopStart:4,loopEnd:20,envelope:[0,.25,.75,.5],tune:1.5,scale:.5,
}]})

function fixture() {
  const patch=preset()
  const z=patch.zones[0]!
  const pcm=new Float32Array((z.frames+512)*z.channels)
  pcm[256]=.5
  pcm[256+z.frames+512]=-.25
  const sample=embeddedWave(z,new Uint8Array(pcm.buffer))!
  const p=emptyProject(),c=makeChannel('sample',patch.name,1)
  p.channels.push(c)
  c.directWave=patch
  return {patch,pcm,sample,p,c}
}
describe('DirectWave program 1',()=>{
  it('maps program envelope events at their 0–100 resolution and preserves unassigned stages per key',()=>{
    const {c,p,sample}=fixture()
    expect(linkWave(c,0,sample)).toBe(true)
    const pattern=p.patterns[0]!
    pattern.events=waveControls.map(({key},i)=>({
      id:key,insert:1,target:chTarget(c.id,key),points:[{step:1,value:i/4,shape:'hold' as const},{step:2,value:1}],
    }))
    p.automation=[{id:'release',insert:1,target:chTarget(c.id,'dw35'),points:[{step:4,value:.8}]}]
    for(const lane of pattern.events){
      expect(targets(p,1)).toContainEqual(expect.objectContaining({target:lane.target}))
    }
    const back=parseProject(importSequence(exportFlp(p),'stages.flp').project)
    const voice=back.channels[0]!
    for(const [i,{key}] of waveControls.entries()){
      const lane=back.patterns[0]!.events?.find(l=>l.target===chTarget(voice.id,key))!
      expect(lane.points[0]).toMatchObject({step:1,value:i/4})
      expect(lane.points[1]).toMatchObject({step:2,value:1})
    }
    const release=back.automation[0]!
    expect(release.target).toBe(chTarget(voice.id,'dw35'))
    expect(targetValue(back,release)).toBe(.5)
    changeMixer(back,release,.75)
    const z=voice.directWave!.zones[0]!
    expect(z.envelope).toEqual([0,.25,.75,.75])
    const strip=new WaveControls()
    const attack=strip.control('dw32')
    attack(.1,0,true)
    attack(.9,2,false)
    strip.control('dw34')(.25,1,true)
    const env=zoneEnvelope(z,strip.snapshot(1))
    expect(env).toEqual({attack:.625,decay:10*.25**4,sustain:.0625,release:10*.75**4})
    expect(zoneEnvelope(z,strip.snapshot(.2)).sustain).toBe(.75**2)
    strip.reset()
    expect(strip.snapshot(1)).toBeUndefined()
  })
  it('keeps unmodulated amplitude separate from a silent velocity matrix center',()=>{
    const {patch}=fixture(),z=patch.zones[0]!
    z.velocityAmount=.5
    const read=()=>readDirectWave(writeDirectWave({patch}))!.patch.zones[0]!
    expect(waveGain(read(),.6)).toBe(0)
    z.fixedVelocity=true
    const fixed=read()
    expect(fixed.fixedVelocity).toBe(true)
    expect(waveGain(fixed,35/128)).toBe(waveGain(fixed,1))
    expect(waveGain(fixed,0)).toBe(0)
    expect(isDirectWavePatch({...patch,zones:[{...fixed,fixedVelocity:1}]})).toBe(false)
  })
  it('matches measured velocity boundaries, bipolar depth and square-root balance',()=>{
    expect([35/128,80/128,127/128,1].map(waveVelocityKey)).toEqual([34,79,126,127])
    const zone=preset().zones[0]!
    const full=waveGain(zone,127/128)
    expect(waveGain(zone,35/128)/full).toBeCloseTo(.06568,4)
    expect(waveGain(zone,80/128)/full).toBeCloseTo(.29023,4)
    for(const velocityAmount of [.25,.75])expect(waveGain({...zone,velocityAmount},127/128)).toBeCloseTo(full/8,7)
    for(const pan of [-1,-.75,-.5,-.25,0,.25,.5,.75,1]){
      const [left,right]=panPair(wavePan(pan))
      expect(left).toBeCloseTo(Math.sqrt(1-pan),6)
      expect(right).toBeCloseTo(Math.sqrt(1+pan),6)
    }
  })
  it('uses a squared ramp with full-scale attack and decay time',()=>{
    const env=waveEnvelope(.08,.15,.0625)
    expect(env.level(.0405)**2).toBeCloseTo(.25,6)
    expect(env.level(.081+.0755)**2).toBeCloseTo(.25,6)
    expect(env.level(.081+.115)**2).toBeCloseTo(.0625,6)
    expect(waveEnvelope(0,0,.36).level(0)).toBeCloseTo(.6)
    const instant=waveEnvelope(.05,0,.36)
    expect(instant.level(instant.attack)).toBe(1)
    expect(instant.level(instant.attack+.001)).toBeCloseTo(.6)
  })
  it('relinks external samples by unique leaf name and restores key, velocity, envelope, loop and tracking data',()=>{
    const {patch,c,p,sample}=fixture()
    const result=importSequence(exportFlp(p),'external.flp')
    const voice=parseProject(result.project).channels[0]!
    expect(voice.directWave).toEqual(patch)
    const ref=waveReferences(voice)[0]!
    const file={name:'TONE.WAV',relative:'Orion/Tone.wav',file:async()=>new File([],'Tone.wav')}
    expect(findReferences([voice],[file,file]).ambiguous).toBe(1)
    expect(findReferences([voice],[file]).found.get(file)).toEqual([ref.id])
    expect(linkWave(voice,0,sample)).toBe(true)
    expect(linkWave(voice,0,sample)).toBe(false)
    expect(waveReferences(voice)).toEqual([])
    expect(voice.font?.samples[0]).toMatchObject({root:60,loopStart:4/44100,loopEnd:20/44100})
    expect(voice.font?.zones[0]).toMatchObject({low:20,high:95,volume:.3125,tune:1.5,scale:.5,
      velMin:0,velMax:127,pan:.25,decay:10*.25**4,sustain:.75**2,release:.625})
    expect(c.font).toBeUndefined()
  })
  it('round trips linked stereo samples through FLP and FST and reads them directly inside the playable ZIP',async()=>{
    const {p,c,sample}=fixture()
    expect(linkWave(c,0,sample)).toBe(true)
    const zip=await exportPlayableFlZip(p)
    expect(Object.keys(unzipSync(zip))).toEqual(['Untitled.flp'])
    const loaded=await importFlZip(zip,'test.zip')
    for(const project of [loaded.project,importSequence(exportFlp(p),'embedded.flp').project,
      importSequence(exportFst(p,c.id),'embedded.fst').project]) {
      const voice=parseProject(project).channels[0]!
      expect(voice.directWave).toEqual(c.directWave)
      expect(voice.font?.samples[0]!.duration).toBe(32/44100)
      const data=atob(voice.font!.samples[0]!.sample.split(',')[1]!)
      const bytes=Uint8Array.from(data,x=>x.charCodeAt(0))
      const view=new DataView(bytes.buffer)
      expect(view.getUint16(22,true)).toEqual(2)
      expect(view.getInt16(44,true)).toBeCloseTo(16384,-1)
      expect(view.getInt16(46,true)).toBeCloseTo(-8192,-1)
    }
  })
  it('translates a sampled instrument to editable ranges and permits independent clones',()=>{
    const {p,c,sample}=fixture()
    const z={source:0,low:0,high:63,velMin:0,velMax:100,volume:.5,pan:0,attack:.125,decay:.2,sustain:1,release:.5,tune:24}
    const font:SoundFontPatch={bank:1,program:5,preset:'Sorted',samples:[{...sample,root:60,tune:.25}],
      zones:[z,{...z,low:64,high:127,tune:0}]}
    Object.assign(c,fontChannel(font,'Example.sf2'))
    const back=importSequence(exportFst(p,c.id),'layers.fst').project.channels[0]!
    const patch=back.directWave!
    expect(patch.zones[0]).toMatchObject({root:36,low:0,high:63,velMin:0,velMax:100,volume:.5})
    expect(patch.zones[1]).toMatchObject({root:60,low:64,high:127})
    expect(patch.zones[1]!.tune).toBeCloseTo(.25,4)
    expect(back.font?.zones[0]?.attack).toBeCloseTo(.125,5)
    expect(back.font?.samples).toHaveLength(2)
    const copy=cloneDirectWave(patch)
    copy.zones[0]!.envelope[2]=0
    expect(patch.zones[0]!.envelope[2]).toBe(1)
    expect(c.directWave).toBeUndefined()
    font.zones=Array(129).fill(z)
    expect(wavePlans([c]).size).toBe(0)
    expect(()=>exportFst(p,c.id)).toThrow(/128 linked/)
  })
  it('bounds malformed banks and PCM and refuses executable paths and partial wave data',()=>{
    const {patch,pcm,c,sample}=fixture()
    const valid=writeDirectWave({patch})
    const z=patch.zones[0]!
    expect(readDirectWave(valid.subarray(0,-1))).toBeUndefined()
    expect(readDirectWave(valid.subarray(0,3))).toBeUndefined()
    expect(readDirectWave(new Uint8Array([38,0,0,0,1,0,0,0,2,0,0,0,1,0,0,0]))).toBeUndefined()
    expect(embeddedWave(z,new Uint8Array(64))).toBeUndefined()
    pcm[256]=NaN
    expect(embeddedWave(z,new Uint8Array(pcm.buffer))).toBeUndefined()
    expect(linkWave(c,0,{...sample,sample:'data:audio/wav;base64,AAA='})).toBe(false)
    for(const name of ['../x.wav','C:\\source.wav','%TMP%.wav','plugin.dll']) {
      z.filename=name
      expect(isDirectWavePatch(patch)).toBe(false)
      expect(()=>writeDirectWave({patch})).toThrow(/Invalid/)
    }
  })
})
