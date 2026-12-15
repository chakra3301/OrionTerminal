// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { defaultMini, miniDelay, miniRate, miniTime, miniNames, isMiniParameter, miniWaves } from './mini'
import { miniTone, miniTable } from './miniKernel'
import { miniEffects } from './miniEffects'
import { miniFactory, miniPresets } from './miniPresets'
import { chTarget, activeTarget } from './automation'
import { emptyProject } from './model'
import { addChannel, cloneProject } from './project'
import { parseProject } from './persistence'

const rate=48000
const note={key:69,pitch:69,velocity:.8,seed:189,initial:0,age:0,elapsed:0,phaseTime:0,bpm:120}
function tone(parameters:number[],count=12288,cents=0,block=count) {
  const run=miniTone(rate,note,miniTable(),miniTime,miniRate)
  const left=new Float32Array(count),right=new Float32Array(count)
  const gate=new Float32Array(count).fill(1,0,count*.75)
  const bend=Float32Array.of(cents)
  for(let i=0;i<count;i+=block)run([...parameters,0],left,right,i,Math.min(i+block,count),bend,gate)
  return left
}
function power(data:Float32Array) {
  return data.reduce((total,x)=>total+x*x,0)/data.length
}
function magnitude(data:Float32Array,freq:number) {
  let x=0,y=0
  for(let i=2400;i<14400;i++){
    const a=2*Math.PI*freq*i/rate
    x+=Math.sin(a)*data[i]!
    y+=Math.cos(a)*data[i]!
  }
  return Math.hypot(x,y)/6000
}

describe('MiniSynth',()=>{
  it('matches normalized controller indices and independent project copies',()=>{
    expect(miniNames).toHaveLength(43)
    expect(defaultMini).toHaveLength(43)
    expect(miniPresets(JSON.stringify(miniFactory))).toEqual(miniFactory)
    expect(new Set(miniFactory.map(x=>x.name)).size).toBe(20)
    expect(miniPresets('[{},null,{"name":"bad","values":[1,2]}]')).toEqual([])
    const project=emptyProject(),c=addChannel(project,'mini','Rising star')
    c.mini=defaultMini.slice()
    c.keys={24:'Soft',25:'Accent'}
    const other=cloneProject(parseProject(project)).channels[0]!
    other.mini![1]=1
    other.keys![24]='Attack'
    expect(c.keys[24]).toBe('Soft')
    expect(c.mini[1]).toBe(.5)
    for(let i=0;i<43;i++)expect(activeTarget(project,{target:chTarget(c.id,`mini${i}`),insert:c.insert})).toBe(true)
    for(const key of ['mini','mini00','minix','mini43','mini-1','mini0.2'])expect(isMiniParameter(key)).toBe(false)
    const key={target:chTarget(c.id,'wheel'),insert:c.insert}
    expect(activeTarget(project,key)).toBe(true)
    c.voice='sine'
    expect(activeTarget(project,key)).toBe(false)
    c.keys[128]='High'
    expect(()=>parseProject(project)).toThrow(/key labels/)
  })
  it('produces finite notes in all oscillator modes and across block boundaries',()=>{
    for(let i=0;i<miniWaves.length;i++){
      const params=defaultMini.slice()
      params[5]=i/9
      params[6]=.33
      params[7]=.04
      const samples=tone(params)
      expect(power(samples)).toBeGreaterThan(.00001)
      expect(power(samples.subarray(-256))).toBeLessThan(1e-8)
      expect(samples.every(Number.isFinite)).toBe(true)
      const divided=tone(params,samples.length,0,128)
      expect(divided.every((v,j)=>v===samples[j])).toBe(true)
    }
  })
  it('uses semitones for transpose, cents for external bend and a zero-attack gate',()=>{
    const p=defaultMini.slice()
    p[21]=0
    const raw=tone(p,24000)
    const octave=tone(p,24000,1200)
    p[1]=1
    expect(magnitude(raw,440)).toBeGreaterThan(.03)
    expect(magnitude(octave,880)).toBeGreaterThan(.03)
    expect(magnitude(octave,440)).toBeLessThan(.002)
    expect(tone(p,24000).every((v,i)=>v===octave[i])).toBe(true)
    expect(miniTime(21,0)).toBe(0)
    expect(miniTime(22,1)).toBeCloseTo(5.68,4)
    expect(miniTime(24,1)).toBeCloseTo(.567,3)
  })
  it('keeps feedback in sync over multiple blocks, and across a tempo change',()=>{
    const p=defaultMini.slice()
    p[28]=1;p[29]=0;p[30]=.5;p[31]=1;p[32]=1
    const run=miniEffects(rate,miniDelay)
    const hit=Float32Array.of(1)
    for(const tempo of [120,150]) {
      const gap=rate*15/tempo
      const output=new Float32Array(gap*3)
      for(let i=0;i<output.length;i+=128){
        const chunk=output.subarray(i,i+128)
        run(p,tempo,i===0?hit:undefined,undefined,chunk,new Float32Array(chunk.length))
      }
      expect([output[0],output[gap],output[2*gap]]).toEqual([1,.5,.25])
      expect(output.filter(Boolean)).toHaveLength(3)
    }
  })
})
