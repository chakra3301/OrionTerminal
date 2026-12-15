// @vitest-environment node
import { describe, it, expect } from 'vitest'
import { alignGuide, blendGuide } from './waveAlign'
import { warpAt, type Marker } from './waveWarp'
import { renderTune } from './waveStretch'
import { onsetCuts } from './waveSlices'
import { runAudioJob, type AudioJob } from './wavePitch'

const rate=44100
function finish<T>(job:AudioJob<T>) {
  let result=job.next()
  while(!result.done)result=job.next()
  return result.value
}
function phrase(times:number[],ratio=1,length=2) {
  const left=new Float32Array(Math.round(rate*length))
  for(let j=0;j<times.length;j++)for(let i=0;i<8000;i++) {
    left[Math.round(times[j]!*rate)+i]=.7*Math.sin(i*2*Math.PI*(220+j*72)*ratio/rate)*(1-i/8000)
  }
  return {left,right:left.map(n=>-n),rate}
}
function ordered(markers:Marker[]) {
  return markers.every((m,i)=>!i||m.source>markers[i-1]!.source&&m.out>markers[i-1]!.out)
}
const timing=[.17,.54,.93,1.3,1.67],guide=[.26,.45,1.02,1.17,1.75]
describe('Take alignment',()=>{
  it('pins onsets even where a short pair of syllables exceeds the local alignment slope',()=>{
    const source=phrase(timing)
    const map=finish(alignGuide(source,phrase(guide)))
    expect(ordered(map)).toBe(true)
    const result=finish(renderTune(source,{transpose:0,blocks:[],markers:map},onsetCuts(source,.54)))
    const played=onsetCuts(result,.54)
    expect(played).toHaveLength(guide.length)
    for(let i=0;i<guide.length;i++) {
      const mapped=warpAt(map,timing[i]!*rate)/rate
      expect(Math.abs(mapped-guide[i]!)).toBeLessThan(.001)
      expect(Math.abs(played[i]!/rate-guide[i]!)).toBeLessThan(.004)
    }
  })
  it('retains guide duration at partial strength across pitch, level, and tempo differences',()=>{
    const source=phrase(timing)
    const target=guide.map(t=>t*1.12)
    const ref=phrase(target,1.15,2.24)
    for(const side of [ref.left,ref.right])side.forEach((v,i)=>{side[i]=v*.13})
    const map=finish(alignGuide(source,ref))
    expect(map[0]).toEqual({source:0,out:0})
    expect(map.at(-1)).toEqual({source:source.left.length,out:ref.left.length})
    const soft=blendGuide(map,50)
    expect(ordered(soft)).toBe(true)
    expect(soft.at(-1)?.out).toBe(ref.left.length)
    for(let i=0;i<guide.length;i++) {
      const mapped=warpAt(soft,timing[i]!*rate)/rate
      expect(Math.abs(mapped-(timing[i]!*1.12+target[i]!)/2)).toBeLessThan(.002)
    }
  })
  it('produces a valid map for omitted words and additional attacks',()=>{
    for(const compare of [guide.slice(1),[...guide,.86],timing]) {
      const map=finish(alignGuide(phrase(timing),phrase(compare)))
      expect(ordered(map)).toBe(true)
      expect(map[0]?.source).toBe(0)
      expect(map.at(-1)?.out).toBe(rate*2)
      expect(map.every(m=>Number.isInteger(m.source)&&Number.isInteger(m.out))).toBe(true)
    }
  })
  it('rejects unusable guides and safely cancels a pending match',async()=>{
    const source=phrase(timing)
    expect(()=>finish(alignGuide(source,phrase([])))).toThrow(/audible/)
    expect(()=>finish(alignGuide(source,phrase([.1],1,.4)))).toThrow(/duration/)
    const controller=new AbortController()
    const job=alignGuide(source,phrase(guide))
    job.next()
    controller.abort()
    await expect(runAudioJob(job,controller.signal,()=>{})).rejects.toThrow(/Cancelled/)
  })
})
