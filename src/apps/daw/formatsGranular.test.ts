// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { unzipSync } from 'fflate'
import { chTarget } from './automation'
import { emptyProject, makeChannel, type Effect } from './model'
import { exportFlp, exportFlZip, exportFst, importFlZip, importSequence } from './formats'
import { defaultGranular, grainControl, grainNames, grainPreset, grainPresets, grainValue, isGranularPatch } from './granular'
import { grainMs, grainSpacing, grainEngine } from './granularDsp'
import { readGranular, writeGranular } from './formatsGranular'
import { storeImpulse } from './fxImpulse'
import { parseProject } from './persistence'

describe('Fruity Granulizer',()=>{
  it('keeps versioned controls while validating sizes, ranges and sample cues',()=>{
    for(const i of grainPresets.keys()){
      const preset=grainPreset(i)
      const data=writeGranular(preset)
      expect(readGranular(new DataView(data.buffer))).toEqual(preset)
      expect(readGranular(new DataView(data.buffer,0,58))).toBeUndefined()
    }
    const p=defaultGranular(),raw=new DataView(writeGranular(p).buffer)
    raw.setInt32(0,1,true)
    expect(readGranular(new DataView(raw.buffer,0,44))).toEqual(p)
    raw.setInt32(16,1001,true)
    expect(readGranular(new DataView(raw.buffer,0,44))).toBeUndefined()
    expect(isGranularPatch({...p,regions:[0,.25,.5]})).toBe(true)
    expect(isGranularPatch({...p,regions:[.4,-1]})).toBe(false)
    grainControl(p,3,0)
    expect(p.values[3]).toBe(-1000)
    expect(grainValue(p,3)).toBe(0)
  })
  it('round-trips FLP and FST settings, grain spacing lanes and key assignments',()=>{
    const p=emptyProject(),c=makeChannel('sample','Clouds',1)
    c.granular=grainPreset(7)
    p.channels.push(c)
    const lane=(i:number)=>({id:String(i),target:chTarget(c.id,`grain${i}`),insert:1,
      points:[{step:0,value:.5},{step:12,value:.75}]})
    p.automation=grainNames.map((_,i)=>lane(i))
    p.patterns[0]!.events=[lane(2),lane(3)]
    const loaded=parseProject(importSequence(exportFlp(p),'clouds.flp').project)
    expect(loaded.channels[0]?.granular?.values).toEqual(c.granular.values)
    expect(loaded.automation.map(a=>a.target.split(':').at(-1)).sort()).toEqual(grainNames.slice(0,11).map((_,i)=>'grain'+i).sort())
    expect(loaded.patterns[0]!.events?.[0]?.points[0]?.value).toBeCloseTo(.5,2)
    expect(loaded.patterns[0]!.events?.[1]?.points[0]?.value).toBe(.5)
    const preset=importSequence(exportFst(p,c.id),'slow.fst').project.channels[0]!
    expect(preset.granular?.values).toEqual(c.granular.values)
  })
  it('reproduces independently measured grain spans and source hops on a linear ramp',()=>{
    const rate=44100
    const left=Float32Array.from({length:rate},(_,i)=>(1200+i*.08)/32768)
    const l=new Float32Array(5000),r=new Float32Array(5000)
    const p=defaultGranular()
    Object.assign(p.values,{0:100,1:100,2:1000})
    expect(grainMs(204)).toBe(40)
    expect(grainMs(500)).toBe(500)
    expect(grainSpacing(611)).toBeCloseTo(1,2)
    expect(grainSpacing(-1000)).toBe(-3)
    const run=grainEngine(rate,{left,rate,onsets:[0]},{pitch:0,first:0,last:rate,steps:0,seed:99,time:1,elapsed:0},grainMs,grainSpacing)
    run([...p.values,120],l,r,0,l.length)
    expect(l[1200]!/left[1200]!).toBeCloseTo(.733,2)
    expect(l[1587]).toBeGreaterThan(0)
    expect(l[1588]).toBe(0)
    expect(l[3175]).toBe(0)
    expect(l[3176]).toBeGreaterThan(0)
    expect(l[3825]).toBeCloseTo(left[1708]!,4)
    expect(l).toEqual(r)
  })
  it('matches host knob travel and the grain-synchronous LFO on a rising ramp',()=>{
    const p=defaultGranular()
    for(let i=0;i<6;i++)grainControl(p,i,.5)
    expect(p.values.slice(0,6)).toEqual([275,250,563,0,192,100])
    expect(grainMs(p.values[0]!)).toBe(77)
    expect(grainMs(p.values[1]!)).toBe(61)
    const rate=44100
    const left=Float32Array.from({length:rate},(_,i)=>(1200+i*.08)/32768)
    const trace=(depth:number,elapsed=0)=>{
      const run=grainEngine(rate,{left,rate,onsets:[0]},{pitch:0,first:0,last:rate,steps:0,seed:99,time:1,elapsed},grainMs,grainSpacing)
      const v=defaultGranular().values
      v[4]=depth
      v[5]=200
      const l=new Float32Array(23000)
      run([...v,120],l,l.slice(),0,l.length)
      return l
    }
    const dry=trace(0),wet=trace(200)
    // Raw depth 200, speed 200: 4-grain cycle. Native 44.1 kHz ramp
    // measurements show cumulative shifts of −3752 and −7492 frames.
    for(const [i,shift] of [[5,3752],[9,7492]] as const){
      const sample=i*1985+1900
      const drift=(dry[sample]!-wet[sample]!)*32768/.08
      expect(Math.abs(drift-shift)).toBeLessThan(18)
    }
    const seek=trace(200,18000/rate)
    expect(seek[1900]).toBeCloseTo(wet[19900]!,5)
  })
  it('bounds dense grains and stays deterministic when processing successive audio blocks',()=>{
    const left=Float32Array.from({length:1000},(_,i)=>Math.sin(i*.25))
    function render(block:number){
      const rate=44100
      const p=grainPreset(6)
      Object.assign(p.values,{0:0,1:0,2:0,3:-900,8:1})
      const run=grainEngine(rate,{left,rate,onsets:[0]},{pitch:7,first:20,last:980,steps:7,seed:99,time:1,elapsed:0},grainMs,grainSpacing)
      const l=new Float32Array(4096),r=new Float32Array(4096)
      for(let i=0;i<4096;i+=block)run([...p.values,120],l,r,i,i+block)
      expect(l.some(x=>x!==0)).toBe(true)
      expect(l.every(x=>Math.abs(x)<6)).toBe(true)
      return l
    }
    expect(render(128)).toEqual(render(4096))
  })
})

describe('Scratcher exchange media',()=>{
  it('adds one relative stereo WAV per distinct record and relinks a shared sample',async()=>{
    const p=emptyProject()
    p.channels.push(makeChannel('osc3','Test tone',1))
    const fx:Effect={type:'scratcher',enabled:true,amount:.5,mix:1,params:{irPeak:.5},
      impulse:storeImpulse('record.wav',Float32Array.of(.7,.2,0),Float32Array.of(0,.6,0))}
    p.inserts[1]!.effects[0]=fx
    p.inserts[1]!.effects[1]={...fx}
    const archive=exportFlZip(p)
    const names=Object.keys(unzipSync(archive)).filter(path=>path.endsWith('.wav'))
    expect(names).toHaveLength(1)
    expect(names[0]).toMatch(/^record-[a-f0-9]+\.wav$/)
    const {project}=await importFlZip(archive,'test.zip')
    const slots=project.inserts[1]!.effects
    expect(slots[0]?.impulse).toMatchObject({name:names[0],frames:3})
    expect(slots[1]?.impulse).toEqual(slots[0]?.impulse)
  })
})
