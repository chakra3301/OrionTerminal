// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { maxFrames, type Wave } from './waveData'
import { analyzePitch, runAudioJob, snapBlock, type AudioJob } from './wavePitch'
import { renderTune } from './waveStretch'
import { addMarker, alignMarkers, insertTuned, moveMarker, straight, stretchTo, warpAt } from './waveWarp'

const rate=44100
function finish<T>(job:AudioJob<T>) {
  let value=job.next()
  while(!value.done)value=job.next()
  return value.value
}
function tone(hz:number,duration=1):Wave {
  const left=Float32Array.from({length:Math.round(rate*duration)},(_,i)=>.7*Math.sin(2*Math.PI*hz*i/rate))
  return {rate,left,right:left.map(n=>-n)}
}
// Measure the output independently of the pitch tracker, interpolating
// positive-going zero crossings to avoid rounding to a whole number of cycles.
function frequency(wave:Wave,start:number,end:number) {
  const values=wave.left
  let a=0,b=0,count=0
  for(let i=Math.round(start*rate);i<Math.round(end*rate)-1;i++) {
    const x=values[i]!,y=values[i+1]!
    if(x<0&&y>=0) {
      b=i-x/(y-x)
      if(!count)a=b
      count++
    }
  }
  return (count-1)*rate/(b-a)
}

describe('Pitch and time editor',()=>{
  it('detects legato pitch changes and rests without collapsing inverted stereo',()=>{
    const wave=tone(220,1.5)
    wave.left.fill(0,rate/2,rate)
    wave.left.set(tone(440,.5).left,rate)
    wave.right=wave.left.map(x=>-x)
    const {blocks}=finish(analyzePitch(wave))
    expect(blocks).toHaveLength(2)
    expect(blocks[0]!.pitch).toBeCloseTo(57,1)
    expect(blocks[1]!.pitch).toBeCloseTo(69,1)
    expect(blocks[0]!.end).toBeLessThan(rate*.55)
    expect(blocks[1]!.start).toBeGreaterThan(rate*.95)
    expect(finish(analyzePitch(tone(0))).blocks).toEqual([])
    wave.left.set(tone(330,.5).left,rate/2)
    wave.right.fill(0)
    expect(finish(analyzePitch(wave)).blocks.map(n=>Math.round(n.pitch))).toEqual([57,64,69])
  })
  it('applies scale correction from the original note at a repeatable strength',()=>{
    const note={start:0,end:rate,pitch:61.4,target:61.4}
    expect(snapBlock(note,0,'Chromatic',1).target).toBe(61)
    expect(snapBlock(note,0,'Major',1).target).toBe(62)
    const mid=snapBlock(note,0,'Major',.5)
    expect(mid.target).toBeCloseTo(61.7)
    expect(snapBlock(mid,0,'Major',.5)).toEqual(mid)
    expect(snapBlock(note,0,'Major',1,1).target).toBe(61)
  })
  it('transposes one block without changing duration, unedited pitch or stereo phase',()=>{
    const wave=tone(220)
    const tune={transpose:0,markers:straight(rate),blocks:[{start:0,end:rate/2,pitch:57,target:64}]}
    const audio=finish(renderTune(wave,tune))
    expect(audio.left.length).toBe(rate)
    expect(Math.abs(frequency(audio,.05,.45)-220*2**(7/12))).toBeLessThan(.6)
    expect(Math.abs(frequency(audio,.6,.95)-220)).toBeLessThan(.5)
    expect(audio.left.every((n,i)=>n===-audio.right[i]!)).toBe(true)
    expect(finish(renderTune(wave,{...tune,blocks:[]}))).toBe(wave)
  })
  it('compresses and stretches locally without changing pitch, including fractional transpose',()=>{
    const wave=tone(440)
    const markers=moveMarker(straight(rate,[rate/2]),1,rate*.25)
    for(const transpose of [0,3.7]) {
      const audio=finish(renderTune(wave,{markers,blocks:[],transpose}))
      expect(audio.left).toHaveLength(rate)
      const hz=440*2**(transpose/12)
      expect(Math.abs(frequency(audio,.03,.22)-hz)).toBeLessThan(1)
      expect(Math.abs(frequency(audio,.3,.95)-hz)).toBeLessThan(1)
    }
  })
  it('finds and moves isolated attacks exactly once at the specified frames',()=>{
    const wave=tone(0)
    const frames=[0,11025,22050,33075]
    for(const frame of frames)wave.right[frame]=1
    const {attacks}=finish(analyzePitch(wave))
    expect(attacks).toEqual(frames.slice(1))
    for(const scale of [.5,1.5,2]) {
      const markers=stretchTo(straight(rate,attacks),rate*scale)
      const output=finish(renderTune(wave,{markers,blocks:[],transpose:0},attacks))
      expect(output.right).toHaveLength(rate*scale)
      const hits:number[]=[]
      output.right.forEach((n,i)=>{if(n)hits.push(i)})
      expect(hits).toEqual(frames.map(f=>Math.round(f*scale)))
    }
  })
  it('rejects partials above Nyquist before transposing upward',()=>{
    const tune={markers:straight(rate),blocks:[],transpose:12}
    const output=finish(renderTune(tone(18000),tune))
    const power=output.left.slice(1000,-1000).reduce((sum,v)=>sum+v*v,0)/(rate-2000)
    expect(power).toBeLessThan(.000001)
  })
  it('keeps warp markers invertible at boundaries and resolves colliding grid assignments',()=>{
    const m=moveMarker(addMarker(straight(100),60),1,75)
    expect(warpAt(m,30)).toBeCloseTo(37.5)
    expect(warpAt(m,37.5,true)).toBeCloseTo(30)
    expect(moveMarker(m,1,400,5)[1]!.out).toBe(95)
    const q=alignMarkers(straight(100,[45,52,83]),25,1)
    expect(q.map(n=>n.out)).toEqual([0,45,50,75,100])
    expect(stretchTo(q,4).map(n=>n.out)).toEqual([0,1,2,3,4])
    expect(()=>stretchTo(q,maxFrames+1)).toThrow()
    expect(()=>stretchTo(q,3)).toThrow()
  })
  it('applies a selection in place and carries slice markers to warped positions',()=>{
    const region={wave:tone(220),selection:[100,1100] as [number,number],cuts:[50,600,3000]}
    const result=insertTuned(region,tone(0,2000/rate),stretchTo(straight(1000),2000))
    expect(result.selection).toEqual([100,2100])
    expect(result.cuts).toEqual([50,1100,4000])
    expect(result.wave.left[50]).toBe(region.wave.left[50])
    expect(result.wave.left[4000]).toBe(region.wave.left[3000])
    expect(result.wave.left[1000]).toBe(0)
  })
  it('supports cancellation and very short samples',async()=>{
    const signal=AbortSignal.abort()
    await expect(runAudioJob(analyzePitch(tone(440)),signal,()=>{})).rejects.toThrow('Cancelled')
    const wave=tone(440,5/rate)
    expect(finish(analyzePitch(wave)).blocks).toEqual([])
    const out=finish(renderTune(wave,{markers:stretchTo(straight(5),9),blocks:[],transpose:12}))
    expect(out.left.every(Number.isFinite)).toBe(true)
  })
})
