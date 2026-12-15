import { describe, expect, it } from 'vitest'
import { cloneFm, fmGraph, fmMatrix, fmOperator, fmPatch, isFmSettings } from './fm'
import { addRouting } from './fmRouting'
import { defaultFmFx } from './fmFx'
import { makeFmSpace, selfRing } from './fmFxDsp'
import { chorusGeometry, makeFlangus } from './fxStudioDsp'
import { makeChamber } from './fxSpaceDsp'
import { readSytrus } from './formatsSytrus'
import { writeSytrus } from './formatsSytrusWriter'
import { patchSytrus } from './formatsSytrusEdit'
import { readSytrusFx, writeSytrusFx } from './formatsSytrusFx'
import { inflatePatch } from './formatsInflate'
import { faderGain } from './levels'

function make(){
  const fm=fmPatch([fmOperator(1,1)],[],{native:true,ring:fmMatrix([[2,1,-.875],[3,2,.125]]),fx:defaultFmFx()})
  const r=addRouting(fm)
  r.aux=[-1,0,0,0,0,0]
  r.filters[1]!.input[0]=1
  r.filters[1]!.aux=1
  fm.fx!.delay[0]!.on=1
  fm.fx!.delay[1]!.offset=-257
  return fm
}
const stereo=(n:number)=>[new Float32Array(n),new Float32Array(n)] as const
function impulse(fx:ReturnType<typeof defaultFmFx>,span:number,bpm=120){
  const input=stereo(span),out=stereo(span)
  input[0][0]=1
  makeFmSpace(44100,fx,bpm)([...input],[...out])
  return out
}

describe('Ring modulation and FM effects sends',()=>{
  it('sleeps through silent channels and wakes at the running chorus phase',()=>{
    const fx=defaultFmFx(),rate=44100
    fx.reverb.on=1
    let rooms=0
    const run=makeFmSpace(rate,fx,120,makeFlangus,chorusGeometry,hz=>{
      rooms++
      return makeChamber(hz)
    })
    const out=[...stereo(128)],blank=[...stereo(128)]
    for(let block=0;block<500;block++)run(block%2?blank:[],out)
    expect(rooms).toBe(0)
    const hit=[...stereo(128)]
    hit[0]![0]=1
    run(hit,out)
    expect(rooms).toBe(1)
    let tail=0
    for(let block=0;block<6000;block++){
      run([],out)
      if(block>100)for(const x of out[0]!)tail=Math.max(tail,Math.abs(x))
    }
    expect(tail).toBeGreaterThan(.00001)
    run(hit,out)
    expect(rooms).toBe(2)
    const latent=makeFlangus(rate,chorusGeometry,128*500),steady=makeFlangus(rate)
    const p=(key:string)=>fx.chorus[key as keyof typeof fx.chorus]
    const fresh=[...stereo(128)]
    for(let i=0;i<500;i++)steady(blank,out,p,120,0)
    let largest=0,error=0
    for(let block=0;block<64;block++){
      const input=block?blank:hit
      steady(input,out,p,120,0)
      latent(input,fresh,p,120,0)
      for(let i=0;i<128;i++){
        largest=Math.max(largest,Math.abs(out[0]![i]!))
        error=Math.max(error,Math.abs(out[0]![i]!-fresh[0]![i]!))
      }
    }
    expect(largest).toBeGreaterThan(.001)
    expect(error).toBeLessThan(.00001)
  })
  it('retains an echo across more than four seconds of silence',()=>{
    const fx=defaultFmFx(),rate=8000
    fx.chorus.order=0
    Object.assign(fx.delay[0]!,{on:1,time:384,feedback:0,level:128,sync:1})
    const run=makeFmSpace(rate,fx,20)
    const input=[...stereo(128)],out=[...stereo(128)]
    input[0]![0]=1
    let peak=-1
    for(let k=0;k<400;k++){
      run(k?[]:input,out)
      for(let i=0;i<128;i++)if(out[0]![i]===1)peak=k*128+i
    }
    expect(peak).toBe(rate*6)
  })
  it('routes the signed modulator separately from FM and supports carrier feedback',()=>{
    const s=make()
    s.operators[1]!.level=0
    expect(fmGraph(s).active).toEqual(new Set([0,1,2]))
    s.ring![0]![0]=.5
    expect(fmGraph(s).feedback).toEqual(new Set([0]))
    const run=selfRing(faderGain(.5)),input=new Float32Array(4410),output=new Float32Array(input.length)
    for(let i=0;i<input.length;i++)input[i]=Math.sin(i*440*2*Math.PI/44100)
    run(input.subarray(0,103),output.subarray(0,103))
    run(input.subarray(103),output.subarray(103))
    expect(Math.max(...output)).toBeCloseTo(.999004,5)
    expect(Math.min(...output)).toBeCloseTo(-.623973,5)
  })
  it('copies separate signal paths and rejects out-of-range raw effect settings',()=>{
    const s=make(),copy=cloneFm(s)
    expect(isFmSettings(copy)).toBe(true)
    copy.routing!.aux![0]=1
    copy.ring![1]![0]=.2
    copy.fx!.delay[1]!.on=2
    expect(s.routing!.aux![0]).toBe(-1)
    expect(s.ring![1]![0]).toBe(-.875)
    expect(isFmSettings(copy)).toBe(false)
    expect(isFmSettings(s)).toBe(true)
    copy.fx!.delay[1]!.on=1
    copy.fx!.chorus.order=10
    expect(isFmSettings(copy)).toBe(false)
    copy.fx!.chorus.order=5
    copy.ring![2]!.pop()
    expect(isFmSettings(copy)).toBe(false)
  })
  it('preserves the ring matrix, both kinds of FX sends and unmodified packed bytes',()=>{
    const s=make(),state=writeSytrus(s)
    const fm=readSytrus(state,112)!.fm
    expect(fm.fx).toEqual(s.fx)
    expect(fm.ring).toEqual(s.ring)
    expect(fm.routing?.aux).toEqual(s.routing!.aux)
    expect(fm.routing?.filters[1]!.aux).toBe(1)
    expect(patchSytrus(state,112,fm,{strict:true})).toBe(state)
    fm.ring![1]![0]=.625
    fm.fx!.delay[1]!.on=1
    fm.fx!.reverb.size=55
    fm.fx!.chorus.depth=248
    fm.routing!.aux![0]=0
    fm.routing!.filters[1]!.aux=-1
    const copy=patchSytrus(state,112,fm,{strict:true})!
    const back=readSytrus(copy,112)!.fm
    expect(back).toMatchObject({fx:fm.fx,ring:fm.ring})
    expect(back.routing?.aux![0]).toBe(0)
    expect(back.routing?.filters[1]!.aux).toBe(-1)
    const before=inflatePatch(state)!,after=inflatePatch(copy)!
    expect(after.byteLength).toBe(before.byteLength)
    for(let i=0;i<before.byteLength;i++)if(before.getUint8(i)!==after.getUint8(i))
      expect([40,292,340,728,1059].some(start=>i>=start&&i<start+4)||i===1023).toBe(true)
  })
  it('retains unrecognized echo switches across old packed versions',()=>{
    for(const [v,base] of [[5,966],[7,968],[12,968],[13,969],[14,970],[15,974],[18,977],[23,978],[25,978]] as const){
      const view=new DataView(new Uint8Array(1160).fill(0x55).buffer)
      const fx=defaultFmFx()
      fx.delay[0]!.on=1
      expect(writeSytrusFx(v,view,fx)).toBe(true)
      expect(view.getUint8(base+21)).toBe(0x55)
      expect(view.getUint8(base+22)).toBe(1)
      expect(readSytrusFx(v,view)).toEqual(fx)
      const edited=defaultFmFx()
      edited.reverb.size=65
      expect(writeSytrusFx(v,view,edited,fx)).toBe(v>=12)
    }
  })
  it('keeps feedback independent of stereo offset, applies volume taper and follows tempo',()=>{
    const fx=defaultFmFx()
    fx.chorus.order=0
    Object.assign(fx.delay[0]!,{on:1,time:48,offset:-128,feedback:64,level:-64})
    const [l,r]=impulse(fx,16000)
    expect(l[5614]).toBeCloseTo(-faderGain(.5),6)
    expect(l[11126]).toBeCloseTo(-.5*faderGain(.5),6)
    expect(r.some(Boolean)).toBe(false)
    Object.assign(fx.delay[0]!,{offset:0,mode:2})
    const ping=impulse(fx,16000,90)
    expect(ping[1][7350]).toBeCloseTo(-faderGain(.5),6)
    expect(ping[0][14700]).toBeCloseTo(-.5*faderGain(.5),6)
    fx.delay[0]!.sync=0
    expect(impulse(fx,12000,90)[1][5512]).toBeCloseTo(-faderGain(.5),6)
  })
  it('keeps the effects return silent with no enabled wet paths and no dry mix',()=>{
    const fx=defaultFmFx()
    fx.chorus.order=0
    expect(impulse(fx,512)[0].some(Boolean)).toBe(false)
    fx.chorus.wetOnly=0
    fx.chorus.dry=32
    expect(impulse(fx,512)[0][0]).toBeCloseTo(faderGain(.25),6)
  })
})
