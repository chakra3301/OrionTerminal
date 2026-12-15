// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { MixerTape, editorWave } from './waveCapture'
import { cueWave } from './sliceAudio'
import { edisonContent, edisonRecording, edisonSample, readEdison, writeEdison } from './formatsEdison'
import { cloneEffect, isValidEffect } from './fx'
import { sliceCues } from './formatsSlices'
import { readEffect, writeEffect } from './formatsFlEffects'
import type { Effect } from './model'

const empty:Effect={type:'edison',amount:.5,mix:1,enabled:true}
describe('resampling an insert',()=>{
  it('finds an exact attack between chunks with 25 ms stereo pre-roll and loop markers',()=>{
    const tape=new MixerTape(8000,.1,-20)
    const signal=Float32Array.from({length:1800},(_,i)=>i===719?1:i/20000)
    const right=signal.map(n=>-2*n)
    for(let i=0;i<signal.length;i+=127)tape.write(signal,right,i,Math.min(i+127,signal.length))
    const {wave,delay,markers}=tape.read({first:600/8000,repeat:200/8000})
    expect(wave.left).toEqual(signal.slice(519,1319))
    expect(wave.right).toEqual(right.slice(519,1319))
    expect(delay).toBeCloseTo(519/8000)
    expect(markers).toEqual([81,281,481,681])
    expect(tape.remaining).toBe(0)
    expect(tape.highest).toBe(2)
  })
  it('does not pad an immediate trigger or invent audio in the absence of input',()=>{
    const tape=new MixerTape(44100,1,-12)
    const low=new Float32Array([0,.001,NaN])
    tape.write(low,low)
    expect(()=>tape.read()).toThrow(/threshold/)
    tape.write(new Float32Array([1]),new Float32Array([-1]))
    expect(Array.from(tape.read().wave.left)).toEqual([0,Math.fround(.001),0,1])
    expect(tape.read().delay).toBe(0)
    expect(()=>new MixerTape(44100,-1)).toThrow()
  })
  it('round-trips float stereo over full scale and sample-accurate slices through an Edison slot',async()=>{
    const wave={left:Float32Array.of(-3,.2,.3,.4),right:Float32Array.of(2,.3,.2,.1),rate:48000}
    const regions=[0,3].map((start,key)=>({key,start,name:'Pass '+key,reverse:false}))
    const wav=await cueWave(wave,{regions,bpm:120,beats:1},4,editorWave(wave))
    const fx={...empty,edison:edisonSample(new Uint8Array(await wav.arrayBuffer()),'Master')}
    expect(isValidEffect(fx)).toBe(true)
    expect(cloneEffect(fx).edison).not.toBe(fx.edison)
    const state=writeEffect(fx)!.state
    const decoded=readEffect('Edison',new DataView(state.buffer),120)!
    const {bytes,frames,rate}=edisonContent(decoded.edison!)
    expect(frames).toBe(4)
    expect(rate).toBe(48000)
    expect(sliceCues(bytes)?.regions[1]!.start).toBe(3)
    const v=new DataView(bytes.buffer)
    expect(v.getFloat32(56,true)).toBe(-3)
    expect(v.getFloat32(60,true)).toBe(2)
    expect(writeEdison(decoded)).toEqual(state)
  })
  it('wraps a rolling stereo log and re-bases loop marks on the retained window',()=>{
    const tape=new MixerTape(8000,.01,undefined,true)
    const signal=Float32Array.from({length:193},(_,i)=>i)
    for(let i=0;i<signal.length;i+=7)tape.write(signal,signal.map(x=>-x),i,Math.min(signal.length,i+7))
    const {wave,markers,delay}=tape.read({first:20/8000,repeat:30/8000})
    expect(wave.left).toEqual(signal.slice(-80))
    expect(wave.right).toEqual(signal.slice(-80).map(x=>-x))
    expect(delay).toBe(113/8000)
    expect(markers).toEqual([27,57])
    expect(tape.frames).toBe(80)
    expect(tape.remaining).toBe(Infinity)
  })
  it('loads legacy Edison trigger, threshold and logger length without arming a device',()=>{
    const base=readEdison(new DataView(writeEdison(empty).buffer))!.edison!
    for(const version of [4,6])for(const trigger of version===4?[1]:[2,3]){
      const state=writeEdison({...empty,edison:{...base,version,footer:undefined}})
      const tail=version===4?16+44:20+44
      const view=new DataView(state.buffer)
      view.setUint32(tail+356,trigger,true)
      view.setUint32(tail+364,version===4?5:3,true)
      const fx=readEdison(view)!
      expect(isValidEffect(fx)).toBe(true)
      expect(edisonRecording(fx.edison)).toEqual({mode:trigger===1?'now':trigger===2?'level':'play',rolling:version===6,seconds:version===6?180:30,db:-34})
      expect(writeEdison(fx)).toEqual(state)
      expect(readEdison(new DataView(state.buffer,0,state.length-1))).toBeUndefined()
    }
  })
  it('supports empty sessions and rejects unknown formats, oversized audio and invalid chunks',()=>{
    const state=writeEdison(empty)
    const read=()=>readEdison(new DataView(state.buffer))
    expect(edisonContent(read()!.edison!).frames).toBe(0)
    const v=new DataView(state.buffer)
    v.setUint32(2,21,true)
    expect(read()).toBeUndefined()
    v.setUint32(2,13,true)
    v.setUint32(24+40,0xffffffff,true)
    expect(read()).toBeUndefined()
    v.setUint32(16,0xffffffff,true)
    expect(read()).toBeUndefined()
    expect(isValidEffect({...empty,edison:{sample:'file:///music.wav',name:'x'}})).toBe(false)
  })
})
