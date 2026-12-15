// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { additivePart, cloneAdditive, isAdditiveSettings } from './additive'
import { harmonicImage } from './formatsHarmonicImage'
import { makeImage, packPlanes, unpackPlanes, imagePosition, validImage } from './spectralImage'
import { imageFromRgba, analyzeImage } from './spectralAnalysis'
import { spectralVoice } from './spectralKernel'
import { findReferences } from './library'
import { makeChannel } from './model'

const rate=44100
function audio(seconds:number,antiphase=false) {
  const n=Math.ceil(rate*seconds)
  const left=Float32Array.from({length:n},(_,i)=>.55*Math.sin(2*Math.PI*(i<n/2?440:660)*i/rate))
  const right=antiphase?left.map(v=>-v):left
  const job=analyzeImage({rate,left,right},'Test.wav')
  for(;;){
    const op=job.next()
    if(op.done)return op.value
  }
}
function render(image:ReturnType<typeof makeImage>,seconds:number,hz=261.6255653) {
  const samples=new Float32Array(Math.round(seconds*rate))
  const voice={image,elapsed:0,played:0,hz,spacing:1,random:0,levels:[],phases:[]}
  const run=spectralVoice(rate,voice,unpackPlanes(image)!,imagePosition)
  for(let k=0;k<samples.length;k+=128)run(samples,k,Math.min(k+128,samples.length))
  return samples
}
function measure(samples:Float32Array,start:number,hz:number) {
  const frames=4410
  let re=0,im=0
  for(let i=0;i<frames;i++){
    const a=2*Math.PI*hz*i/rate
    const x=samples[Math.round(rate*start)+i]!
    re+=x*Math.cos(a);im+=x*Math.sin(a)
  }
  return 2*Math.hypot(re,im)/frames
}
describe('Spectral image instrument',()=>{
  it('separates playback speed from oscillator tuning and retains antiphase frequencies',()=>{
    const image=audio(.6,true)
    expect(validImage(image)).toBe(true)
    const samples=render({...image,speed:.5},1.4)
    expect(measure(samples,.25,440)).toBeCloseTo(.55,1)
    expect(measure(samples,.44,440)).toBeGreaterThan(.5)
    expect(measure(samples,.75,660)).toBeGreaterThan(.5)
    expect(measure(samples,1.26,660)).toBe(0)
    const reverse=render({...image,speed:-1},.7,523.25113)
    expect(measure(reverse,.1,1320)).toBeGreaterThan(.49)
    expect(measure(reverse,.39,880)).toBeGreaterThan(.49)
  })
  it('reads image rows bottom first, preserves alpha, suppresses aliases and handles a held column',()=>{
    const image=imageFromRgba(Uint8ClampedArray.of(255,255,255,0,255,255,255,255,255,255,255,255,0,0,0,255),2,2,'Grid')
    expect([...unpackPlanes(image)!]).toEqual([255,0,0,255])
    const freeze={...image,speed:0,offset:1}
    const samples=render(freeze,.3,440)
    expect(measure(samples,.1,880)).toBeCloseTo(1,4)
    expect(measure(samples,.1,440)).toBeLessThan(.001)
    expect(render(freeze,.1,14000).every(x=>x===0)).toBe(true)
  })
  it('reflects and wraps fractional loops without skipping the initial attack',()=>{
    expect(imagePosition(.1,.25,.75,1,false)).toBe(.1)
    expect(imagePosition(1.8,.25,.75,1,false)).toBeCloseTo(.3)
    expect(imagePosition(1.8,.25,.75,2,false)).toBeCloseTo(.7)
    expect(imagePosition(-.4,.25,.75,2,true)).toBeCloseTo(.6)
    expect(imagePosition(-.4,.25,.75,1,true)).toBeCloseTo(.6)
  })
  it('bounds and validates packed planes, preserving separate settings across undo',()=>{
    const image={...makeImage(3,1,'A'),pixels:packPlanes(Uint8Array.of(255,127,0))}
    const patch={parts:[additivePart(undefined,{image})],volume:1}
    expect(isAdditiveSettings(patch)).toBe(true)
    const copy=cloneAdditive(patch)
    copy.parts[0]!.image!.offset=.4
    expect(image.offset).toBe(0)
    for(const invalid of [{pixels:'AAAA=='},{width:120000000},{source:'../test.wav'},{end:0},{pitch:true},{gain:Infinity},{curve:2.5}])
      expect(validImage({...image,...invalid})).toBe(false)
  })
  it('never follows a saved path. Only the chosen library may supply its matching suffix',()=>{
    const path=new TextEncoder().encode('C:\\Packs\\Voices\\Phrase.wav')
    const data=new DataView(new ArrayBuffer(49+path.length))
    data.setInt32(4,1,true);data.setInt32(40,104,true);data.setInt32(44,255,true)
    data.setUint8(48,path.length);new Uint8Array(data.buffer,49).set(path)
    const image=harmonicImage(data,0,()=>0)!
    expect(image.source).toBe('Phrase.wav')
    expect(image.pixels).toBeUndefined()
    const channel=makeChannel('additive','Voice',0)
    channel.additive={parts:[additivePart(undefined,{image})],volume:1}
    const entries=['Drums','Voices'].map(path=>({name:'Phrase.wav',relative:path+'/Phrase.wav',file:()=>{throw Error('No read')}}))
    expect([...findReferences([channel],entries).found.keys()]).toEqual([entries[1]])
  })
  it('verifies the per-plane bounds even when reading from a slice of a larger project',()=>{
    const v=new DataView(new ArrayBuffer(1024),130,76)
    for(const [i,x] of [[40,2],[44,1],[48,2],[60,2]] as const)v.setInt32(i,x,true)
    v.setFloat32(52,255,true);v.setFloat32(56,90,true);v.setFloat32(64,-.25,true);v.setFloat32(68,.5,true)
    const a=harmonicImage(v,0,()=>0)!
    expect([...unpackPlanes(a)!]).toEqual([255,90,0,248,0,16])
    expect(harmonicImage(new DataView(v.buffer,v.byteOffset,75),0,()=>0)).toBeUndefined()
    v.setFloat32(64,NaN,true)
    expect(harmonicImage(v,0,()=>0)).toBeUndefined()
  })
})
