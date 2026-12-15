// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { makeChannel } from './model'
import { rhythmMap, suggestTempo, tappedTempo, tempoHints, waveformPath } from './editorsTempo'

function drumLoop(bpm:number,beats=32) {
  const rate=22050
  const left=new Float32Array(Math.round(rate*beats*60/bpm))
  for(let i=0;i<beats*2;i++) {
    const k=Math.round((.01+i*30/bpm)*rate)
    for(let j=0;j<rate*.1;j++)left[k+j]=(i%2?.07:i%4?.55:.92)*Math.sin(j*.026)*Math.exp(-j/350)
  }
  return {left,right:left.map(x=>-x),rate}
}

describe('Audio clip tempo wizard',()=>{
  it.each([68.5,87.5,120,129.4,148,174])('finds a %f BPM stereo loop including offbeat ghost hits',bpm=>{
    const wave=drumLoop(bpm)
    const map=rhythmMap(wave)
    expect(suggestTempo(map,55,220,124)[0]?.bpm).toBeCloseTo(bpm,1)
    expect(waveformPath(wave)).toMatch(/^M.*Z$/)
  })
  it('lets a range distinguish the double-time interpretation and handles silence without false BPM',()=>{
    const wave=drumLoop(180)
    const map=rhythmMap(wave)
    expect(suggestTempo(map,160,210)[0]?.bpm).toBe(180)
    expect(suggestTempo(map,70,110)[0]?.bpm).toBe(90)
    wave.left.fill(0)
    wave.right.fill(0)
    expect(suggestTempo(rhythmMap(wave))).toEqual([])
  })
  it('counts stable taps, drops long pauses and honors reference tempo and file hints independently',()=>{
    const c=makeChannel('sample','Guitar_125.5bpm.wav',1)
    c.sampler={sourceBpm:110}
    expect(tempoHints(c)).toEqual([110,125.5])
    expect(tappedTempo([0,500,1000,1499,2000],2500).bpm).toBe(120)
    expect(tappedTempo([0,500],3000)).toEqual({taps:[3000],bpm:undefined})
  })
})
