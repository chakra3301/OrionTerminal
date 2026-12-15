import { describe, expect, it } from 'vitest'
import { isAdditiveSettings } from './additive'
import { isFmSettings } from './fm'
import { changeMixer, chTarget, targetValue } from './automation'
import { exportNativeHarmonic, harmonicLayout, readNativeHarmonic, setHarmonicControl } from './formatsHarmonicEdit'
import { harmonicKey } from './harmonicParams'
import { exportFlp, exportFst, importSequence, openFlSource, exportFlEdits } from './formats'
import { readHarmor } from './formatsHarmor'
import { emptyProject, makeChannel, type Channel } from './model'
import { parseProject } from './persistence'

// Generate a pair of minimal parts with flat spectral maps. The second
// timbre uses a repeating alternating mask over the partial series.
function patch(v:number) {
  const data=new DataView(new ArrayBuffer(120000))
  let pos=0
  const int=(...values:number[])=>{
    for(const n of values){data.setInt32(pos,n,true);pos+=4}
  }
  const point=(x:number,y:number,mode=0)=>{
    data.setFloat64(pos,x,true)
    data.setFloat64(pos+8,y,true)
    data.setUint8(pos+20,mode)
    pos+=24
  }
  const map=(start:number,end=start,mode=0)=>{
    int(3,3,2)
    point(0,start)
    point(1,end,mode)
    int(0,-1,-1,-1,-1)
  }
  int(v>=18?(v<<16)|3:v,7)
  for(let i=0;i<2;i++) {
    const begin=pos
    pos+=4
    const fields:Record<number,number>={
      0:i?750:250,4:i?1000:0,5:1024,11:1000,12:1000,34:2,37:256,38:128,
      40:i?15000:10000,41:1,42:10000,43:1,52:8192,75:1000,
    }
    for(const [n,value] of Object.entries(fields))data.setInt32(pos+Number(n)*4,value,true)
    pos+=(v>=16?386:385)*4+48
    data.setUint8(pos+68,1)
    pos+=75
    for(let j=0;j<(v>=16?43:42);j++) {
      int(3,0,0,0)
      int(1,3,4)
      point(0,0)
      point(.1,1)
      point(.2,.6)
      point(.2,0)
      int(0,j===1?-1:0,1,-1,2,128,128,0,128)
      int(2,3,0,0,0,-1,-1,-1,0,0,0,0,0)
      for(let k=0;k<9;k++)map(.5)
    }
    for(let k=0;k<26;k++) {
      if(k===3)map(.25,0,6)
      else map(k===1?.5:.25)
    }
    pos+=61
    data.setUint32(begin,pos-begin-4,true)
  }
  pos+=40
  int(500,1000,1000,0,-1200)
  return new DataView(data.buffer,0,pos+256)
}

describe('Harmor part decoder',()=>{
  it.each([11,16,19])('decodes both spectral maps and part controls, revision %i',v=>{
    const {additive,shift}=readHarmor(patch(v),120)!
    expect(isAdditiveSettings(additive)).toBe(true)
    expect(shift).toBe(-12)
    expect(additive.parts).toHaveLength(2)
    expect(additive.parts[0]).toMatchObject({ratio:1,unison:2,width:1,subs:[1,0,0],pan:-.5})
    expect(additive.parts[1]).toMatchObject({ratio:1.5,pan:.5})
    const a=additive.parts[0]!.amplitudes,b=additive.parts[1]!.amplitudes
    expect(a[1]!/a[0]!).toBeCloseTo(.5)
    expect(b[1]).toBe(0)
    expect(b[2]!/b[0]!).toBeCloseTo(1/3)
  })
  it('exports two carriers and the active sub tones as an editable Sytrus approximation',()=>{
    const p=emptyProject()
    const c=makeChannel('additive','Layered',1)
    c.additive=readHarmor(patch(19),120)!.additive
    p.channels.push(c)
    for(const file of [exportFlp(p),exportFst(p,c.id)]) {
      const channel=parseProject(importSequence(file,'layered').project).channels[0]!
      expect(channel).toMatchObject({voice:'fm',source:'Sytrus'})
      expect(isFmSettings(channel.fm)).toBe(true)
      const ops=channel.fm!.operators
      expect(ops[0]).toMatchObject({ratio:1,wave:'Draw',pan:-.5})
      expect(ops[1]).toMatchObject({ratio:1.5,wave:'Draw',pan:.5})
      expect(ops[2]).toMatchObject({ratio:.5,wave:'Sine',pan:-.5})
      expect(ops[3]).toMatchObject({ratio:.75,wave:'Sine',pan:.5})
      expect(ops[4]!.output).toBe(0)
    }
  })
  it('rejects invalid part lengths, map counts and non-finite controls',()=>{
    const data=patch(19)
    const start=12+4*386+48+75+16
    data.setUint32(start+8,0x7fffffff,true)
    expect(readHarmor(data,120)).toBeUndefined()
    const truncated=patch(19)
    truncated.setUint32(8,0xffffffff,true)
    expect(readHarmor(truncated,120)).toBeUndefined()
    const bad=patch(11)
    bad.setInt32(12+41*4,0,true)
    expect(readHarmor(bad,120)).toBeUndefined()
    const nonfinite=patch(19)
    nonfinite.setFloat64(start+932+12,NaN,true)
    expect(readHarmor(nonfinite,120)).toBeUndefined()
  })
})

function instrument(kind:'Harmor'|'Harmless'){
  const p=emptyProject(),c=makeChannel('additive','Tone',1),sample=kind==='Harmor'?patch(19):new DataView(new ArrayBuffer(437))
  if(kind==='Harmless'){
    const fields={0:12,28:1000,32:1000,37:1000,48:1,50:500,55:8192,66:1,67:128,68:128}
    for(const [n,v] of Object.entries(fields))sample.setInt32(4*Number(n),v,true)
  }
  const native=readNativeHarmonic(kind,sample,p.bpm)!
  c.additive=native.additive;c.tune=native.shift;c.release=native.release
  p.channels.push(c)
  p.patterns[0]!.notes.push({id:'n',channel:c.id,pitch:65,start:0,length:8,velocity:.75})
  p.clips.push({id:'clip',pattern:p.patterns[0]!.id,start:0,length:16,track:0})
  return {p,c}
}
const target=(c:Channel,n:number)=>({insert:c.insert,target:chTarget(c.id,harmonicKey(n))})
describe('Original additive controls',()=>{
  it.each(['Harmor','Harmless'] as const)('keeps opaque bytes on %s controller changes',kind=>{
    const {p,c}=instrument(kind),tag=kind==='Harmor'?438:54
    const data=exportFlp(p),{project,source}=openFlSource(data,'song.flp')
    const ch=project.channels[0]!,src=ch.additive!.origin!
    expect(src.state===c.additive!.origin!.state).toBe(true)
    expect(harmonicLayout(ch.additive)?.fields.get(harmonicKey(tag))?.raw).toBe(8192)
    changeMixer(project,target(ch,tag),.5)
    expect(targetValue(project,target(ch,tag))).toBe(.5)
    expect(c.additive?.origin?.edits).toBeUndefined()
    const out=exportFlEdits(source,project)
    expect(out.length).toBe(data.length)
    expect(out.filter((v,i)=>data[i]!==v)).toHaveLength(1)
    const expected=exportNativeHarmonic(ch.additive)!.bytes
    for(const result of [out,exportFlp(project),exportFst(project,ch.id)]){
      const back=parseProject(importSequence(result,'check').project)
      const copy=back.channels[0]!
      expect(copy.source).toBe(kind)
      expect(targetValue(back,target(copy,tag))).toBe(.5)
      expect(exportNativeHarmonic(copy.additive)?.bytes.every((n,i)=>n===expected[i])).toBe(true)
    }
    changeMixer(project,target(ch,tag),1)
    expect(ch.additive?.origin?.edits).toBeUndefined()
  })
  it.each(['Harmor','Harmless'] as const)('uses %s parameter units for pattern events and playlist lanes',kind=>{
    const {p,c}=instrument(kind)
    const list=kind==='Harmor'?[52,104,450,772,782,786]:[31,52,54,67,77]
    const points=[0,.25,.75,1].map((value,i)=>({value,step:2*i,shape:'hold' as const}))
    p.patterns[0]!.events=list.map(n=>({...target(c,n),points,id:'u'+n}))
    p.automation=list.map(n=>({...target(c,n),points:[{step:0,value:.1},{step:8,value:.8}],id:'a'+n}))
    const back=parseProject(importSequence(exportFlp(p),'song.flp').project)
    for(const n of list){
      const key=target(back.channels[0]!,n).target
      const copy=back.patterns[0]!.events?.find(t=>t.target===key)
      expect(copy,key).toBeDefined()
      points.forEach((point,i)=>expect(copy?.points[i]?.value).toBeCloseTo(point.value,2))
      expect(back.automation.find(t=>t.target===key)?.points[0]?.value).toBeCloseTo(.1,3)
    }
  })
  it('applies scaled envelope changes without adding a sampler envelope',()=>{
    const {p}=instrument('Harmor')
    const {project,source}=openFlSource(exportFlp(p),'song.flp')
    const ch=project.channels[0]!,duration=ch.release
    expect(setHarmonicControl(ch,'hm106',.75)).toBe(true)
    expect(ch.release).toBeCloseTo(1.5*duration,5)
    const next=importSequence(exportFlEdits(source,project),'test.flp').project.channels[0]!
    expect(next.release).toBeCloseTo(ch.release,5)
  })
  it('refuses arbitrary or unrepresentable edits on a native copy',()=>{
    const {p,c}=instrument('Harmless')
    expect(setHarmonicControl(c,'hm772',1)).toBe(false)
    expect(setHarmonicControl(c,'hm54',NaN)).toBe(false)
    const {project,source}=openFlSource(exportFlp(p),'song.flp')
    project.channels[0]!.additive!.parts[0]!.phases[0]=.123
    expect(exportNativeHarmonic(project.channels[0]!.additive)).toBeUndefined()
    expect(()=>exportFlEdits(source,project)).toThrow()
    c.additive!.origin!.edits={hm54:100000}
    expect(()=>parseProject(p)).toThrow()
  })
})
