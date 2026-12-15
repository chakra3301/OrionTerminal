// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { loopClock, mapTempo, tempoMap } from './tempo'
import { emptyProject } from './model'
import { valueAt, type Curve } from './curve'

const point=(step:number,bpm:number)=>({step,value:(bpm-10)/512})

describe('tempo map',()=>{
  it('integrates continuous ramps and holds the tempo preceding a jump',()=>{
    const map=mapTempo([point(1,60),{...point(5,180),shape:'hold'},point(9,120)],100)
    expect(map.time(5)).toBeCloseTo(.25+Math.log(3)/2,12)
    expect(map.time(9)-map.time(5)).toBeCloseTo(1/3,12)
    expect(map.time(16)-map.time(9)).toBeCloseTo(7/8,12)
    expect(map.bpm(8.999)).toBe(180)
    expect(map.bpm(9)).toBe(120)
    expect(map.bpm(2)).toBe(90)
  })

  it('sums the exact tick clock for imported ramps across all meter scales',()=>{
    for(const ppq of [24,96,960,4096])for(const denominator of [2,4,8,16] as const)
    for(const [a,b] of [[10,522],[180,60],[522,10],[120,120.0001]] as const){
      const p=emptyProject()
      p.ppq=ppq
      p.signature={numerator:3,denominator}
      p.automation=[{id:'a',insert:0,target:'tempo',points:[point(0,a),point(16,b)]}]
      const map=tempoMap(p)
      const tick=16/(denominator*ppq)
      let sum=0
      for(let i=0;i<ppq*denominator;i++){
        if(i%401===0){
          const t=sum+tick*15*.67/(a+(b-a)*i*tick/16)
          expect(map.time((i+.67)*tick)).toBeCloseTo(t,9)
          expect(map.step(t)).toBeCloseTo((i+.67)*tick,8)
        }
        sum+=tick*15/(a+(b-a)*i*tick/16)
      }
      expect(map.time(16)).toBeCloseTo(sum,9)
      expect(map.step(sum)).toBeCloseTo(16,8)
      expect(tempoMap(p,'pattern').time(16)).toBeCloseTo(240/p.bpm,12)
    }
  })

  it('adapts to steep curves and smooth segments',()=>{
    const curve:Curve=[{...point(0,70),shape:'curve',tension:-.73},
      {...point(7,235),shape:'smooth'},point(16,60)]
    const map=mapTempo(curve,120)
    let target=0
    for(let i=0;i<160000;i++)target+=15/(10+512*valueAt(curve,(i+.5)*.0001))*.0001
    expect(map.time(16)).toBeCloseTo(target,5)
    for(let i=-4;i<=40;i+=.125)expect(map.step(map.time(i))).toBeCloseTo(i,10)
  })

  it('preserves continuous playhead position across jumps and unwrapped loop boundaries',()=>{
    for(const tick of [0,1/24,1/240]){
      const clock=mapTempo([point(0,10),point(1,522),point(3,10),point(3,96),point(9,150)],120,tick)
      const loop=loopClock(clock,{start:.75,end:5})
      expect(loop.time(5)-loop.time(.75)).toBeCloseTo(loop.duration,12)
      for(let i=0;i<512;i+=.33)expect(loop.step(loop.time(i))).toBeCloseTo(i,8)
    }
  })
})
