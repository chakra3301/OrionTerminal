// @vitest-environment node
import { describe, it, expect } from 'vitest'
import { compose, quantized, settings, type Processor, type Settings } from './editorsCompose'
import { inScale } from './editorsTools'
import type { Note } from './model'

const triad:Note[]=[60,64,67].map((pitch,i)=>({
  id:'n'+i,pitch,start:0,length:8,velocity:.8,channel:'keys',
}))
function process(tool:Processor,patch:Partial<Settings>={},notes=triad) {
  const values={...settings(tool,1,0,'Major',!notes.length),seed:127,...patch}
  return compose(notes,values,'keys',32)!
}

describe('Piano roll advanced processors',()=>{
  it('quantizes starts and lengths independently with partial strength and swing',()=>{
    const n={...triad[0]!,start:1.2,length:2.2}
    expect(quantized(n,1,.5,.5)).toMatchObject({start:1.1,length:2.1})
    expect(process('Quantize',{swing:50},[n])[0]).toMatchObject({start:1.5,length:2.2})
    expect(quantized({...n,length:.03},1).length).toBe(1)
  })
  it('arpeggiates across octaves while keeping chords and source notes unchanged',()=>{
    const notes=process('Arpeggiate',{order:'Up / down',octaves:2,gate:50})
    expect(notes.map(n=>n.pitch)).toEqual([60,64,67,72,76,79,76,72])
    expect(notes.map(n=>n.start)).toEqual([0,1,2,3,4,5,6,7])
    expect(notes.every(n=>n.length===.5 && n.channel==='keys')).toBe(true)
    expect(new Set(notes.map(n=>n.id)).size).toBe(8)
    expect(triad.every(n=>n.start===0 && n.length===8)).toBe(true)
  })
  it('applies alternating strums and velocity changes without extending releases',()=>{
    const notes=triad.concat(triad.map(n=>({...n,id:n.id+'b',start:9})))
    const strum=process('Strum',{spread:.5,order:'Up / down',amount:-30},notes)
    expect(strum.map(n=>n.pitch)).toEqual([60,64,67,67,64,60])
    expect(strum.map(n=>n.length)).toEqual([8,7.5,7,8,7.5,7])
    expect(strum[2]!.velocity).toBeCloseTo(.5)
  })
  it('creates reproducible scale-aware melodies and preserves them when changing levels',()=>{
    const values={root:1,scale:'Natural minor',sequence:true} as const
    const a=process('Randomizer',values,[])
    const b=process('Randomizer',{...values,levels:45,pan:75},[])
    expect(a.map(n=>n.pitch)).toEqual(b.map(n=>n.pitch))
    expect(a.every(n=>n.channel==='keys'&&inScale(n.pitch,1,values.scale)&&n.start>=0&&n.start+n.length<=32.00001)).toBe(true)
    expect(b.some(n=>n.pan!==undefined && Math.abs(n.pan)>.05)).toBe(true)
    expect(a.map(n=>n.velocity)).not.toEqual(b.map(n=>n.velocity))
    expect(process('Randomizer',{...values,seed:198},[]).map(n=>n.pitch)).not.toEqual(a.map(n=>n.pitch))
  })
  it('limits oversized chops while preserving the final partial interval',()=>{
    expect(process('Chop',{interval:.25},[{...triad[0]!,length:1_000_000}])).toBeNull()
    const notes=process('Chop',{interval:3,gate:90},[triad[0]!])
    expect(notes.map(n=>n.length)).toEqual([2.7,2.7,2])
    const gated=process('Articulate',{gate:50,legato:true},triad.concat({...triad[0]!,id:'last',start:14}))
    expect(gated.map(n=>n.length)).toEqual([7,7,7,4])
  })
})
