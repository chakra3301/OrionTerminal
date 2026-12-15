// @vitest-environment node
import { describe,expect,it } from 'vitest'
import { changeMixer,level } from './automation'
import { transfer } from './controllerBus'
import { effectScale,fromWire,toWire } from './flControlScale'
import { patchParameter } from './formatsFlAutomation'
import { automatable,isValidEffect,settings } from './fx'
import { channelDb } from './fxChannel'
import { limiterKeys,limiterMs } from './fxDynamics'
import { dynamicsBank } from './fxDynamicsBank'
import { makeDynamicsSpans,makeKnee,makeLimiter } from './fxLimiter'
import { studioKeys } from './fxStudio'
import { studioTables } from './fxStudioAudio'
import { makeMaximus } from './fxStudioMax'
import { emptyProject,type Effect } from './model'

type Params=Record<string,number>
const limiter=(params:Params={}):Effect=>({
  type:'limiter',mix:1,enabled:true,amount:.5,
  params:{native:1,limitAttack:0,limitRelease:0,hold:0,compAttack:0,compRelease:0,compRms:0,...params},
})
const maximus=(params:Params={}):Effect=>({
  type:'maximus',mix:1,enabled:true,amount:.5,params:{lowCut:-1,ahead:0,masterAttack:0,...params},
})
const stereo=(n:number,l=0,r=l):[Float32Array,Float32Array]=>[new Float32Array(n).fill(l),new Float32Array(n).fill(r)]
const single=(params:Params,l:number,r=l,key?:number)=>{
  const out=stereo(1)
  makeLimiter(44100,makeKnee())(stereo(1,l,r),out,settings(limiter(params)),undefined,
    key===undefined?undefined:stereo(1,key))
  return out[0][0]!
}
const pulse=(params:Params)=>{
  const input=stereo(256)
  input[0][0]=1
  const output=stereo(256),fx=maximus(params)
  makeMaximus(44100,{values:{},tables:studioTables(fx)})(input,output,settings(fx),120,0)
  return output
}

describe('dynamics processing',()=>{
  it('routes Fruity Limiter and Maximus parameters from Patcher and internal controls',()=>{
    const p=emptyProject(),owner={insert:1,slot:2}
    for(const fx of [limiter(),maximus()]){
      p.inserts[1]!.effects[2]=fx
      const keys=fx.type==='limiter'?limiterKeys:studioKeys.maximus
      expect(keys).toHaveLength(fx.type==='limiter'?18:59)
      for(const [i,key] of keys.entries()){
        const dest=patchParameter(p,owner,i)!
        expect(dest?.target).toBe('fx:2:'+fx.type+':'+key)
        expect(automatable(fx.type,key,fx)).toBe(true)
        const map=transfer(dest)
        const conversion=effectScale(fx.type,key)
        for(const x of [0,.1,.37,.5,.75,1]){
          expect(map(x)).toBeCloseTo(fromWire(x,conversion),7)
          expect(toWire(map(x),conversion)).toBeCloseTo(x,7)
        }
        if(key==='limitGain'||key==='limitCeiling')expect(level(dest.target,map(.5))).toBeCloseTo(0,6)
        if(key==='compThreshold')expect(level(dest.target,map(.3))).toBeCloseTo(20*Math.log10((7**.3-1)/6),6)
        if(key==='compRatio')expect(level(dest.target,map(.75))).toBeCloseTo(3.334,2)
        if(key==='attackCurve'||key==='highMode'){
          changeMixer(p,dest,1.82)
          expect(settings(fx)(key)).toBe(2)
          expect(isValidEffect(fx)).toBe(true)
        }
      }
    }
  })
  it('responds to stereo key energy, signed knees and a separate sidechain',()=>{
    expect(channelDb(2.86066,1,1)).toBeCloseTo(1.2811,3)
    expect(channelDb(2.86066,1,-1)).toBeCloseTo(4.1079,3)
    expect(channelDb(6.38359,1,.5)).toBeCloseTo(5.2126,3)
    const control={compThreshold:-20,compRatio:2}
    expect(single(control,.5,-.5)).toBeCloseTo(.5/Math.sqrt(5),6)
    expect(single(control,.5,0)).toBeCloseTo(.5/Math.sqrt(5/Math.SQRT2),6)
    expect(single({...control,sidechain:1},.5)).toBe(.5)
    expect(single({...control,sidechain:1},.5,.5,1)).toBeCloseTo(.5/Math.sqrt(10),6)
    expect(single({},1.8)).toBeCloseTo(.975,6)
    expect(single({safety:1},1.8)).toBe(1)
  })
  it('tracks a closing gate in amplitude and opens immediately',()=>{
    const input=stereo(442,.1),out=stereo(442)
    input[0][441]=1
    makeLimiter(44100,makeKnee())(input,out,settings(limiter({gateThreshold:-10,gateGain:.25,gateRelease:10})))
    expect(out[0][440]).toBeCloseTo(.1*(.25+.75*.1),6)
    expect(out[0][441]).toBeCloseTo(.975,6)
  })
  it('matches the measured pulse response with the same delay in the parallel dry path',()=>{
    const input=stereo(4096,.0907),out=stereo(4096),dry=stereo(4096),chunks=stereo(4096)
    input[0][2048]=1.45185
    const p=settings(limiter({limitCeiling:20*Math.log10((3**.25-1)/2),
      limitAttack:limiterMs(1115),limitRelease:limiterMs(5000)}))
    makeLimiter(44100,makeKnee())(input,out,p,dry)
    expect(out[0].findIndex(Boolean)).toBe(88)
    expect(out[0][2136]).toBeCloseTo(.15714,4)
    expect(dry[0][2136]).toBe(input[0][2048])
    const run=makeLimiter(44100,makeKnee())
    for(let i=0;i<4096;i+=37)run(input,chunks,p,undefined,undefined,i,Math.min(4096,i+37))
    expect(chunks).toEqual(out)
    makeLimiter(48000,makeKnee())(input,out,settings(limiter({limitAttack:5})))
    expect(out[0].findIndex(Boolean)).toBe(240)
  })
  it('keeps abrupt automation changes sample aligned between render quanta',()=>{
    const spans=makeDynamicsSpans(['gain','ceiling'])
    const gain=new Float32Array(128).fill(1,37),ceiling=new Float32Array(128).fill(1,126)
    expect(spans({gain,ceiling},128)).toEqual(new Uint8Array(128).fill(1,37,38).fill(1,126,127))
    expect(spans({gain:gain.subarray(0,1),ceiling:ceiling.subarray(0,1)},128)).toBeUndefined()
  })
  it('aligns the phase of the three bands at both crossover slopes',()=>{
    const [l,r]=pulse({})
    for(const [i,n] of [.52504,-.65521,-.18035].entries())expect(l[i]).toBeCloseTo(n*.975**2,4)
    expect(r.some(Boolean)).toBe(false)
    expect(pulse({lowSlope:0,highSlope:0})[0][0]).toBeCloseTo(-.62558*.975**2,4)
    const wide=pulse({masterWidth:500})
    expect(wide[0][0]!/l[0]!).toBeCloseTo(.84549,4)
    expect(wide[1][0]!/l[0]!).toBeCloseTo(.15451,4)
    const bypass={masterMode:1,masterPre:1800,masterPost:500}
    const post=(Math.sqrt(7)-1)/6
    expect(pulse(bypass)[0][0]).toBeCloseTo(l[0]!/.975*post,5)
    expect(pulse({...bypass,masterMode:3,masterWidth:1000})[0][0]).toBeCloseTo(l[0]!/.975*post,5)
  })
  it('swaps native settings and transfer curves without changing routing or slot gain',()=>{
    for(const fx of [limiter({sidechain:4}),maximus({trim:-5})]){
      fx.mix=.75
      const key=fx.type==='limiter'?'compRatio':'masterPost'
      const first=settings(fx)(key)
      Object.assign(fx,dynamicsBank(fx,'copy'))
      const second=fx.type==='limiter'?3:1650
      fx.params![key]=second
      if(fx.type==='maximus')fx.maps={master:[{x:0,y:0,tension:0,shape:0},{x:1,y:.83,tension:0,shape:0}]}
      Object.assign(fx,dynamicsBank(fx,'swap'))
      expect(isValidEffect(fx)).toBe(true)
      expect(settings(fx)(key)).toBeCloseTo(first,5)
      Object.assign(fx,dynamicsBank(fx,'swap'))
      expect(isValidEffect(fx)).toBe(true)
      expect(settings(fx)(key)).toBeCloseTo(second,1)
      expect(fx.mix).toBe(.75)
      if(fx.type==='limiter')expect(fx.params!.sidechain).toBe(4)
      else {
        expect(fx.params!.trim).toBe(-5)
        expect(fx.maps!.master!.at(-1)!.y).toBeCloseTo(.83,5)
      }
    }
  })
})
