import { describe, expect, it } from 'vitest'
import { exportFst, importSequence } from './formats'
import { readMorphine } from './formatsMorphine'
import { parseProject } from './persistence'
import { imagePosition, unpackPlanes, validImage } from './spectralImage'
import { spectralVoice } from './spectralKernel'

const text=(s:string)=>new TextEncoder().encode(s)
const u=(n:number)=>Uint8Array.of(n,n>>>8,n>>>16,n>>>24)
function f(n:number){
  const a=new Uint8Array(4)
  new DataView(a.buffer).setFloat32(0,n,true)
  return a
}
const join=(...parts:Uint8Array[])=>Uint8Array.from(parts.flatMap(a=>Array.from(a)))
function chunk(tag:string,...parts:Uint8Array[]) {
  const data=join(text(tag),...parts)
  return join(u(data.length),data)
}
function patch(noise='',level=.5,moving=false,ticks=20){
  const partials=(a:number,b:number)=>join(Uint8Array.of(5),f(a),f(b),new Uint8Array(15))
  const frame=(a:number,b:number,pitch?:number)=>join(u(ticks),f(1),chunk('0PBM',partials(a,b),partials(-.4,-.4),
    pitch===undefined?new Uint8Array(16):partials(pitch,0)))
  const masks=Array.from({length:256},(_,i)=>f(i<128?0:1))
  const generator=(gain:number)=>chunk('0CVM',chunk('0HZM',u(1),u(128),f(gain),
    chunk('0PSM',...(moving?[u(4),frame(1,0,.25),frame(1,0,.25),frame(0,1),frame(0,1)]:[u(2),frame(1,.5),frame(.75,0)]),
      u(1060),u(ticks),u(3*ticks),u(1),new Uint8Array(20),...masks)),
    u(28),new Uint8Array(24))
  const tail=new Uint8Array(1476)
  tail.set(u(tail.length))
  tail.set(f(level),4)
  tail.set(text(noise),172)
  tail.set(text('Ripples'),1200)
  return join(text('0roM0RPM'),generator(noise?0:1),generator(0),generator(0),generator(0),
    chunk('0LMM',new Uint8Array(100)),chunk('0DMM',new Uint8Array(440)),tail)
}

describe('Morphine preset translation',()=>{
  it('plays timed spectral frames, their signed frequency offsets and the partial loop',()=>{
    const {project}=importSequence(patch('',.5,true),'movement.mrp')
    const settings=parseProject(project).channels[0]!.additive!
    const image=settings.parts[0]!.image!
    expect(validImage(image)).toBe(true)
    expect(image).toMatchObject({width:81,height:3,pitch:true,start:.25,end:.75,duration:.8,loop:1})
    const planes=unpackPlanes(image)!
    expect([...planes.slice(0,3)]).toEqual([255,0,0])
    expect([...planes.slice(150,153)]).toEqual([0,0,255])
    const out=new Float32Array(44100)
    const play=spectralVoice(44100,{image,hz:400,spacing:1,random:0,levels:[],phases:[],elapsed:0,played:0},planes,imagePosition)
    play(out,0,out.length)
    const crossings=(start:number)=>out.slice(start,start+4410).reduce((n,x,i,all)=>n+Number(x>0&&all[i-1]!<=0),0)
    expect(Math.abs(crossings(1000)-50)).toBeLessThan(2)
    expect(Math.abs(crossings(19000)-120)).toBeLessThan(2)
    expect(Math.abs(crossings(37000)-120)).toBeLessThan(2)
    expect(readMorphine(patch('',.5,true,65536),new Set())!.additive!.parts[0]!.image!.pixels!.length).toBeLessThan(15000)
  })
  it('decodes sparse partials, attack and loop spectra from MRP and plugin streams',()=>{
    const b=patch()
    const {project,warnings}=importSequence(b,'r.mrp')
    const c=parseProject(project).channels[0]!
    expect(c).toMatchObject({voice:'additive',source:'Morphine',name:'Ripples'})
    expect(warnings.join(' ')).toContain('Dynamic morphs')
    const {parts,volume}=c.additive!
    expect(volume).toBeCloseTo(.8)
    expect(parts[0]?.amplitudes.slice(0,3)).toEqual([.75,0,0])
    expect(parts[1]?.amplitudes.slice(0,3)).toEqual([.25,0,.5])
    expect(parts[0]?.pan).toBeCloseTo(-.4)
    expect(parts[1]).toMatchObject({sustain:0,decay:.2})
    expect(readMorphine(join(text('SSLF'),u(b.length),b),new Set())?.additive).toEqual(c.additive)
    expect(importSequence(exportFst(project,c.id),'converted.fst').project.channels[0]?.source).toBe('Sytrus')
  })
  it('keeps only a WAV basename for the noise layer',()=>{
    const p=importSequence(patch('../subfolder\\test.wav'),'noise.mrp').project
    expect(parseProject(p).channels[0]).toMatchObject({voice:'sample',source:'test.wav'})
    expect(()=>importSequence(patch('../file.bin'),'bad.mrp')).toThrow()
  })
  it('rejects malformed chunk sizes, invalid levels and truncated or mismatched streams',()=>{
    const b=patch()
    for(const data of [b.slice(0,-1),join(text('SSLF'),u(4),b),patch('',NaN),patch('',-1),b.fill(255,36,40)]) {
      expect(readMorphine(data,new Set())).toBeUndefined()
    }
  })
})
