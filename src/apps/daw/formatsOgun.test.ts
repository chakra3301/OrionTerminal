import { describe, expect, it } from 'vitest'
import { unzlibSync, zlibSync } from 'fflate'
import { emptyProject, makeChannel } from './model'
import { exportFlp, exportFst, importSequence } from './formats'
import { parseProject } from './persistence'
import { chTarget } from './automation'
import { cloneOgun, defaultOgun, isOgunPatch, ogunNames, ogunPosition } from './ogun'
import { readOgun, writeOgun } from './formatsOgun'
import { autoTone, autoTimbre } from './ogunAuto'
import { ogunCount, ogunCycles, ogunRoot, ogunSample, ogunX } from './ogunSpectrum'

describe('Ogun spectral exchange',()=>{
  it('rebuilds controls, EQ knots, volume envelope, tuning flags and playlist automation',()=>{
    const p=emptyProject(),c=makeChannel('ogun','Resonator',1)
    const s=c.ogun!
    s.values[1]=ogunPosition(1,-12)
    s.values[2]=ogunPosition(2,42)
    s.envelope={attack:.125,decay:.5,sustain:.25,release:2,level:.8}
    c.ignoreMasterPitch=true
    p.channels.push(c)
    p.automation=ogunNames.map((_,i)=>({id:String(i),insert:1,target:chTarget(c.id,`ogun${i}`),
      points:[{step:0,value:.25},{step:16,value:.75}]}))
    for(const [name,data] of [['resonator.fst',exportFst(p,c.id)],['resonator.flp',exportFlp(p)]] as const) {
      const back=parseProject(importSequence(data,name).project)
      expect(back.channels[0]).toMatchObject({voice:'ogun',source:'Ogun',ogun:s})
      if(name.endsWith('.flp')) {
        expect(back.channels[0]?.ignoreMasterPitch).toBe(true)
        expect(back.automation.map(a=>a.target.split(':').at(-1)).sort()).toEqual(ogunNames.map((_,i)=>'ogun'+i).sort())
      }
    }
  })
  it('reads shared Autogun spectra as Ogun without instantiating a plugin',()=>{
    const p=emptyProject(),c=makeChannel('ogun','Generator',1)
    p.channels.push(c)
    const source=exportFst(p,c.id)
    const before=Array.from('Ogun\0',s=>[s.charCodeAt(0),0]).flat()
    const after=Array.from('Autogun\0',s=>[s.charCodeAt(0),0]).flat()
    const pos=source.findIndex((v,i)=>v===201&&source[i+1]===before.length&&before.every((b,j)=>source[i+2+j]===b))
    expect(pos).toBeGreaterThan(0)
    const bytes=Uint8Array.from([...source.subarray(0,pos+1),after.length,...after,...source.subarray(pos+2+before.length)])
    new DataView(bytes.buffer).setUint32(18,bytes.length-22,true)
    const imported=importSequence(bytes,'test.fst')
    expect(imported.project.channels[0]).toMatchObject({source:'Autogun',voice:'ogun',ogun:c.ogun})
    expect(imported.warnings.join(' ')).toContain('Autogun')
  })
  it('steps through an independent 32-bit bank and exports the audible macro settings',()=>{
    const seed=0xffffffff
    const p=emptyProject(),c=makeChannel('ogun','Orion tone',1)
    p.channels.push(c)
    const tone=c.ogun=autoTone(seed,.75)
    expect(tone).toEqual(autoTone(seed,.75))
    expect(tone.maps).not.toEqual(autoTone(0,.75).maps)
    expect(()=>autoTone(seed+1)).toThrow()
    for(let i=0;i<256;i++)expect(isOgunPatch(autoTone(i))).toBe(true)
    const copy=cloneOgun(tone)
    copy.auto!.magic=0
    expect(tone.auto!.magic).toEqual(.75)
    const baked=autoTimbre(tone)
    expect(baked.values).not.toEqual(tone.values)
    expect(parseProject(p).channels[0]!.ogun!.auto).toEqual({seed,magic:.75})
    for(const data of [exportFlp(p),exportFst(p,c.id)]) {
      const channel=parseProject(importSequence(data,'auto.flp').project).channels[0]!
      expect(channel).toMatchObject({voice:'ogun',source:'Autogun',ogun:{auto:{imported:true,magic:0},values:baked.values}})
      expect(channel.ogun!.maps[1]).toHaveLength(tone.maps[1]!.length)
    }
  })
  it('accepts the Autogun revision 19 graph tag and rejects unknown data at the boundary',()=>{
    const p=defaultOgun()
    const raw=unzlibSync(writeOgun(p).subarray(4))
    const packed=(tag:number)=>Uint8Array.from([3,0,19,0,...zlibSync(Uint8Array.from([
      ...raw.subarray(0,269),0,0,1,65,0,tag,0xe9,0x9d,0xb7,...raw.subarray(269),
    ]))])
    expect(readOgun(packed(0x8b),120)).toEqual(p)
    expect(readOgun(packed(0x8c),120)).toBeUndefined()
  })
  it('isolates the 512th partial in a dense, linear map and retains narrow peaks',()=>{
    const p=defaultOgun()
    p.richness=16
    p.log=false
    const n=ogunCount(16)
    const peak=512
    p.maps[1]=[]
    for(let h=1;h<=n;h++)p.maps[1].push(ogunX(h,false),Number(h===peak),0,0)
    const copy=readOgun(writeOgun(p),120)!
    expect(copy.maps[1]!.length).toBe(4*n)
    const samples=ogunCycles(copy)[0]!
    expect(samples.length).toBe(65536)
    expect(ogunRoot(16)*peak).toBe(1)
    let crossings=0
    for(let i=0;i<samples.length;i++)if(samples[i]!>=0&&samples[(i+samples.length-1)%samples.length]!<0)crossings++
    expect(crossings).toBe(peak)
    const fork=cloneOgun(copy)
    fork.maps[1]![4*(peak-1)+1]=0
    expect(copy.maps[1]![4*(peak-1)+1]).toBe(1)
    expect(ogunCycles(fork).every(a=>a.every(n=>n===0))).toBe(true)
  })
  it('uses the right point shape and honors the upper frequency limit',()=>{
    expect(Array.from(ogunSample([0,1,0,0,.5,.5,0,2,1,0,0,0],5,n=>(n-1)/4))).toEqual([1,1,.5,.25,0])
    const p=defaultOgun()
    p.maps[1]=[0,0,0,0,.2,1,0,0,.21,0,0,0,1,0,0,0]
    expect(ogunCycles(p,0)[0]!.every(v=>v===0)).toBe(true)
  })
  it('rejects corrupt compressed data, expansion bombs, negative deltas and invalid controller ranges',()=>{
    const p=defaultOgun(),wire=writeOgun(p)
    wire[wire.length-1]!^=1
    expect(readOgun(wire,120)).toBeUndefined()
    expect(readOgun(wire.slice(0,40),120)).toBeUndefined()
    const invalid=new Uint8Array([12,0,0,0,...zlibSync(new Uint8Array(2*1024*1024+1))])
    expect(readOgun(invalid,120)).toBeUndefined()
    p.values[3]=NaN
    expect(isOgunPatch(p)).toBe(false)
    p.values[3]=0
    p.maps[0]![4]=-1
    expect(()=>writeOgun(p)).toThrow()
  })
})
