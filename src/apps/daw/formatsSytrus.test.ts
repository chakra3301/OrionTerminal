import { zlibSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { fmGraph, fmOperator, fmPatch, isFmSettings } from './fm'
import { exportFlp, exportFst, importSequence } from './formats'
import { emptyProject, makeChannel } from './model'
import { readSytrus } from './formatsSytrus'
import { writeSytrus } from './formatsSytrusWriter'
import { readHarmless } from './formatsAdditive'
import { faderGain } from './levels'
import { parseProject } from './persistence'

// Generated structural records with one carrier and one custom modulator.
// No plugin code, sample data or external presets are needed.
function patch(legacy=false,damage?:'map'|'huge') {
  const bytes=new Uint8Array(damage==='huge'?300_000:48_000)
  const view=new DataView(bytes.buffer)
  const put=(at:number,n:number)=>view.setInt32(at,n,true)
  put(0,128)
  put(8,-12)
  put(16,-64)
  put(36,128)
  put(44,256)
  for(const at of [660,664,672])put(at,128)
  put(692,3)
  put(696,64)
  if(!legacy){bytes[1137]=255;bytes[1138]=4}
  let pos=legacy?1119:1188
  for(let j=0;j<9;j++) {
    if(j<6) {
      put(pos-36,j===0?128:256)
      put(pos-40,64)
      put(pos,(j+1)*10000)
      if(j===0)view.setFloat32(pos+(legacy?8:12),1,true)
      if(j===1)view.setFloat32(pos+(legacy?8:12)+4,.75,true)
      pos+=legacy?247:2104
    } else {
      pos+=legacy?41:48
      put(pos,3)
      pos+=legacy?48:49
    }
    for(let t=0;t<(j<6?6:8);t++) {
      for(const kind of [1,2,3,3,3,3,3,3]) {
        put(pos,kind)
        put(pos+4,legacy?0:3)
        if(t===1&&kind===1) {
          put(pos+8,damage==='map'?8000:4)
          for(const [i,[x,y]] of ([[0,0],[.5,1],[.25,.5],[1,0]] as const).entries()) {
            const at=pos+12+i*(legacy?12:24)
            if(legacy){view.setFloat32(at,x,true);view.setFloat32(at+4,y,true)}
            else{view.setFloat64(at,x,true);view.setFloat64(at+8,y,true)}
          }
          pos+=4*(legacy?12:24)
          put(pos+12,1)
          put(pos+16,-1)
          put(pos+28,2)
          for(const at of [32,36,44])put(pos+at,128)
        }
        pos+=kind===3?32:kind===2&&!legacy?52:48
      }
      pos+=16
    }
    pos+=24
  }
  return Uint8Array.from([...(legacy?[5,0,0,0]:[3,0,25,0]),...zlibSync(bytes)])
}

describe('Sytrus import as editable six-operator FM',()=>{
  it('preserves X/Y positions, controller response maps and automated macros',()=>{
    const p=emptyProject(),c=makeChannel('fm','Morph',1)
    const x=Array.from({length:65},(_,i)=>i/64)
    const y=x.map(v=>1-v*v)
    c.modX=.25
    c.modY=.875
    c.fm=fmPatch([fmOperator(1,1)],[],{native:true,filter:'lowpass',cutoffX:x,cutoffY:y,resonanceX:y,resonanceY:x})
    for(const op of c.fm.operators)Object.assign(op,{levelX:x,levelY:y,modX:y,modY:x})
    p.channels.push(c)
    p.automation=[{id:'auto',insert:1,target:`ch:${c.id}:modX`,points:[{step:0,value:0},{step:8,value:1}]}]
    const song=parseProject(importSequence(exportFlp(p),'morph').project)
    const back=song.channels[0]!
    expect(back).toMatchObject({modX:.25,modY:.875})
    expect(back.fm).toMatchObject({cutoffX:x,cutoffY:y,resonanceX:y,resonanceY:x})
    for(const op of back.fm!.operators)expect(op).toMatchObject({levelX:x,levelY:y,modX:y,modY:x})
    expect(song.automation[0]).toMatchObject({target:`ch:${back.id}:modX`,points:p.automation[0]!.points})
  })
  it('generates new FLP and FST patches with calibrated faders, filter, unison and volume envelope',()=>{
    const p=emptyProject()
    const c=makeChannel('fm','Handmade',1)
    c.tune=-12
    c.fm=fmPatch([
      fmOperator(1,.5,{phase:90,pan:.25,level:.5,attack:.2,decay:.5,sustain:.625,release:.4,wave:'Saw'}),
      fmOperator(1.5),fmOperator(1,0,{fixed:true,frequency:123}),
    ],[[2,1,-.25]],{native:true,volume:faderGain(.5),unison:2,width:1,detune:10,
      filter:'lowpass',cutoff:1290,resonance:1})
    p.channels.push(c)
    for(const file of [exportFlp(p),exportFst(p,c.id)]) {
      const channel=parseProject(importSequence(file,'six').project).channels[0]!
      expect(channel).toMatchObject({voice:'fm',source:'Sytrus',tune:-12})
      expect(channel.fm).toMatchObject({native:true,volume:faderGain(.5),unison:2,width:1,filter:'lowpass',cutoff:1290})
      const a=channel.fm!.operators[0]!
      expect(a).toMatchObject({phase:90,pan:.25,level:.5,attack:.2,sustain:.625,wave:'Saw'})
      expect(a.release).toBeCloseTo(.4)
      expect(a.decay).toBeCloseTo(.5)
      expect(a.output).toBeCloseTo(.5,2)
      expect(channel.fm!.matrix[1]![0]).toBe(-.25)
      expect(channel.fm!.operators[2]).toMatchObject({fixed:true,frequency:123})
    }
  })
  it('reconstructs a hand-drawn cycle and converts quadratic FM depth to a native knob',()=>{
    const wave=Array.from({length:64},(_,i)=>.6*Math.sin(Math.PI*i/32)+.2*Math.cos(Math.PI*i/16))
    const fm=fmPatch([fmOperator(1,1,{wave:'Draw',points:wave})],[[2,1,.5]])
    const back=readSytrus(writeSytrus(fm),120)!.fm
    expect(back.operators[0]!.wave).toBe('Draw')
    const norm=Math.max(...wave.map(Math.abs))
    back.operators[0]!.points!.forEach((n,i)=>expect(n).toBeCloseTo(wave[i]!/norm,5))
    expect(8*Math.PI*faderGain(back.matrix[1]![0]!)).toBeCloseTo(2,1)
  })
  it.each([true,false])('walks variable point widths, legacy=%s',legacy=>{
    const {fm,shift,release}=readSytrus(patch(legacy),120)!
    expect(isFmSettings(fm)).toBe(true)
    expect(shift).toBe(-12)
    expect(release).toBe(.5)
    expect(fm).toMatchObject({unison:3,width:.5,volume:1,native:true})
    expect(fm.operators[0]).toMatchObject({
      wave:'Sine',phase:90,level:.5,ratio:1,output:1,pan:.5,attack:.25,decay:.125,sustain:.5,release:.5,
    })
    expect(fm.operators[1]).toMatchObject({wave:'Draw',ratio:2,output:0})
    expect(fm.operators[1]!.points![8]).toBeCloseTo(1)
    expect(fm.matrix[1]![0]).toBe(-.25)
    expect(fmGraph(fm).active).toEqual(new Set([0,1]))
  })
  it('accepts a compressed patch embedded in a channel preset',()=>{
    const payload=patch()
    const name=[...'Sytrus\0'].flatMap(c=>[c.charCodeAt(0),0])
    const version=new TextEncoder().encode('26.1.0\0')
    const events=[199,version.length,...version,201,name.length,...name,213,payload.length%128|128,payload.length>>7,...payload]
    const bytes=Uint8Array.from([70,76,104,100,6,0,0,0,48,0,1,0,96,0,70,76,100,116,events.length,events.length>>8,0,0,...events])
    const {project,warnings}=importSequence(bytes,'six.fst')
    expect(parseProject(project).channels[0]).toMatchObject({source:'Sytrus',voice:'fm',tune:-12})
    expect(warnings.join(' ')).toMatch(/Sytrus/)
  })
  it('rejects corrupted streams, oversized output, invalid map sizes and unknown revisions',()=>{
    const bad=patch()
    bad[bad.length-1]=bad[bad.length-1]!^1
    const revision=patch()
    revision[2]=91
    for(const data of [bad,bad.slice(0,-48),patch(false,'map'),patch(false,'huge'),revision])
      expect(readSytrus(data,120)).toBeUndefined()
  })
})

describe('Harmless spectral import',()=>{
  it('builds the repeated harmonic mask, sub oscillators, pitch and unison',()=>{
    const data=new DataView(new ArrayBuffer(437))
    const put=(i:number,n:number)=>data.setInt32(4*i,n,true)
    put(0,12)
    put(3,1024)
    put(4,1024)
    for(let i=12;i<24;i+=2)put(i,1000)
    put(24,1000)
    put(28,1000)
    put(32,1000)
    put(37,1000)
    put(39,-1200)
    put(55,8192)
    put(66,4)
    put(67,64)
    const {additive,shift}=readHarmless(data)!
    expect(shift).toBe(-12)
    expect(additive.parts[0]).toMatchObject({unison:4,width:.5,subs:[1,1,0]})
    const points=additive.parts[0]!.amplitudes
    for(let i=0;i<64;i++)expect(points[i]).toBeCloseTo(i%2?0:1/(i+1),5)
    expect(additive.parts[0]!.phases.slice(0,4)).toEqual([.5,0,.5,0])
    put(108,524)
    expect(readHarmless(data)).toBeUndefined()
    const custom=new DataView(new ArrayBuffer(4629))
    new Uint8Array(custom.buffer).set(new Uint8Array(data.buffer))
    custom.setInt32(105*4,11,true)
    custom.setInt32(24*4,0,true)
    custom.setFloat32(440,1,true)
    expect(readHarmless(custom)!.additive.parts[0]!.amplitudes[1]).toBeCloseTo(1)
    put(0,27)
    expect(readHarmless(data)).toBeUndefined()
  })
  it('matches measured six-band EQ interpolation and keeps resonance-only voices distinct from silence',()=>{
    const data=new DataView(new ArrayBuffer(437))
    const put=(i:number,n:number)=>data.setInt32(4*i,n,true)
    put(0,12)
    put(66,1)
    put(7,-1000)
    const a=readHarmless(data)!.additive.parts[0]!.amplitudes
    expect(a[1]!*2).toBeCloseTo(.013042,5)
    expect(a[2]!*3).toBeCloseTo(.637,3)
    for(let i=6;i<=11;i++)put(i,-1024)
    expect(readHarmless(data)!.additive.parts[0]!.amplitudes.some(Boolean)).toBe(false)
    put(60,1000)
    put(63,2048)
    const r=readHarmless(data)!
    expect(r.resonant).toBe(true)
    expect(r.additive.parts[0]!.amplitudes[0]).toBe(1)
    expect(r.additive.volume).toBe(0)
  })
})
