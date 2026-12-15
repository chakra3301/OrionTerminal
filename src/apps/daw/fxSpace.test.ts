// @vitest-environment node
import { describe,expect,it } from 'vitest'
import { exportMixerPreset,importMixerPreset } from './formats'
import { automatable,isValidEffect,settings } from './fx'
import { makeChamber, makeStereoEcho } from './fxSpaceDsp'
import type { Effect } from './model'

const space=(type:'reverb'|'delay',params:Record<string,number>):Effect=>({
  type,mix:1,enabled:true,amount:.5,params:{native:1,dryLevel:0,wetLevel:128,...params},
})
const plain={rLow:19,rHigh:221,rDamp:221,earlyLevel:0}
const impulse=(fx:Effect,right=1,bpm=120,rate=44100)=>{
  const run=fx.type==='delay'?makeStereoEcho(rate):makeChamber(rate)
  const n=Math.ceil(rate*.65),inL=new Float32Array(n),inR=new Float32Array(n)
  inL[0]=1;inR[0]=right
  const l=new Float32Array(n),r=new Float32Array(n)
  const p=settings(fx)
  for(let i=0;i<n;i+=128)run([inL.subarray(i,i+128),inR.subarray(i,i+128)],[l.subarray(i,i+128),r.subarray(i,i+128)],p,bpm)
  return {l,r}
}
describe('tempo echo and stereo chamber',()=>{
  it('keeps fractional stereo offset outside the feedback path',()=>{
    const {l,r}=impulse(space('delay',{dTime:48,dOffset:256}))
    for(let i=1;i<=4;i++){
      expect(l[5512*i]).toBe(.5**(i-1))
      expect(r[5512*i+676]).toBe(.5**(i-1))
    }
    const time=impulse(space('delay',{dTime:48}),1,100,48000)
    expect(time.l.findIndex(Boolean)).toBe(7200)
  })
  it('supports hard panning, feedback inversion and alternating taps',()=>{
    const {l,r}=impulse(space('delay',{dTime:48,dPan:-128,dMode:2}))
    expect(l.findIndex(Boolean)).toBe(11024)
    expect(r.findIndex(Boolean)).toBe(5512)
    expect(l[11024]).toBe(.5)
    expect(r[16536]).toBe(.25)
    const inverted=impulse(space('delay',{dTime:48,dMode:1}),0)
    expect(inverted.l.some(Boolean)).toBe(false)
    expect(inverted.r[11024]).toBe(.5)
  })
  it('separates early reflections, clocked predelay and mid/side input',()=>{
    const {l,r}=impulse(space('reverb',plain))
    expect(l[331]).toBeCloseTo(-.074825,4)
    expect(r[439]).toBeCloseTo(-.074825,4)
    const er=impulse(space('reverb',{...plain,earlyLevel:128,wetLevel:0,rPre:96}))
    expect(er.l[851]).toBeCloseTo(-.124455,4)
    expect(er.r[646]).toBeCloseTo(-.118043,4)
    const side=space('reverb',{...plain,rInput:1,rPre:48,rSync:1})
    expect(impulse(side).l.some(Boolean)).toBe(false)
    const out=impulse(side,-1,150)
    expect(out.l[331+4409]).toBeCloseTo(-.074825,4)
    expect(out.r[439+4409]).toBeCloseTo(.074825,4)
    const mono=impulse(space('reverb',{...plain,rWidth:64}))
    expect(mono.l.every((v,i)=>Math.abs(v-mono.r[i]!)<1e-6)).toBe(true)
  })
  it('places reflections inside the diffusers and crosses both late paths',()=>{
    const verify=(params:Record<string,number>,markers:number[][])=>{
      const {l,r}=impulse(space('reverb',{...plain,...params}))
      for(const [ti,lv,tj,rv] of markers){
        expect(l[ti!]!).toBeCloseTo(lv!,5)
        expect(r[tj!]!).toBeCloseTo(rv!,5)
      }
    }
    verify({},[[7639,.0366467,7702,.0338183],[17264,.015417,15697,-.0179101],[25578,-.0102282,21473,-.0088891]])
    verify({rSize:1},[[7549,-.069759,7828,.0555867],[16415,-.0267694,16047,-.0276201]])
    verify({rSize:100},[[17511,-.0273415,17102,-.0298728],[24652,-.0186395,24257,-.0186834]])
    verify({rDiffusion:0},[[15852,.1684161,16040,.1684161],[21383,.1015387,21193,.1015387]])
    verify({rBass:20},[[17264,.0133323,15697,-.0146592],[25578,-.008831,22110,-.0070425]])
    verify({rDecay:45},[[17264,.0354579,15697,-.0355742],[25578,-.0332385,27341,-.0282198]])
  })
  it('keeps the moving tail aligned across render block sizes',()=>{
    const render=(size:number)=>{
      const room=makeChamber(44100),input=new Float32Array(50000)
      const output=new Float32Array(input.length)
      input[2048]=1
      const p=settings(space('reverb',{...plain,rMod:1024,rSpeed:0}))
      for(let i=0;i<input.length;i+=size){
        room([input.subarray(i,i+size)],[output.subarray(i,i+size),new Float32Array(size)],p,120)
      }
      return output
    }
    const a=render(128),b=render(881)
    expect(a[2429]).toBeCloseTo(-.0734,3)
    expect(a.some((v,i)=>i>12000&&Math.abs(v)>.01)).toBe(true)
    expect(a.every((v,i)=>Math.abs(v-b[i]!)<.000001)).toBe(true)
  })
  it('round-trips feedback and room fields independently in exchange presets',()=>{
    for(const fx of [
      space('delay',{dMode:2,dTime:72,dPan:-23,dCut:119,dOffset:19,dFeedback:90}),
      space('reverb',{rLow:75,rHigh:221,rPre:111,rInput:1,rSync:1,rSize:65,rMod:789,rSpeed:1340,
        rDecay:120,rDamp:128,rWidth:-12,rDiffusion:100,rBass:150,rCross:230,earlyLevel:87}),
    ]){
      const back=importMixerPreset(exportMixerPreset(fx))!.effect
      expect(isValidEffect(back)).toBe(true)
      expect(back.params).toMatchObject(fx.params!)
      expect(automatable(fx.type,fx.type==='delay'?'dCut':'earlyLevel',fx)).toBe(true)
      expect(automatable(fx.type,fx.type==='delay'?'time':'pre',fx)).toBe(false)
    }
  })
  it('stays finite as room timing, diffusion, damping and decay change',()=>{
    for(const rate of [22050,44100,96000]){
      const render=makeChamber(rate)
      const a=new Float32Array(128),l=new Float32Array(128),r=new Float32Array(128)
      let peak=0
      for(let i=0;i<256;i++){
        a[0]=i%23===0?.5:0
        const v=(i%32)/31
        const p=settings(space('reverb',{rSize:1+99*v,rDecay:200,rBass:300,rMod:2048,rSpeed:2048,rDiffusion:100*v,rDamp:221}))
        render([a],[l,r],p,120)
        for(let j=0;j<128;j++)peak=Math.max(peak,Math.abs(l[j]!),Math.abs(r[j]!))
      }
      expect(peak).toBeGreaterThan(.001)
      expect(peak).toBeLessThan(5)
    }
  })
})
