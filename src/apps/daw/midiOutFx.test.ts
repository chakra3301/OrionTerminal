// @vitest-environment node
import { describe,expect,it } from 'vitest'
import { isValidEffect,settings } from './fx'
import { makeChannel,type Effect } from './model'
import { EffectKeys } from './midiOutFx'
import { makeGrossBeat,makePitcher } from './fxStudioTime'
import { studioTables } from './fxStudioAudio'
import { writeEffect } from './formatsFlEffects'
import { processorFrames } from './fxLatency'

function wire(){
  const moves:{time:number;code:number}[]=[]
  const param={
    setValueAtTime(code:number,time:number){moves.push({time,code})},
    cancelScheduledValues(time:number){for(let i=moves.length-1;i>=0;i--)if(moves[i]!.time>=time)moves.splice(i,1)},
  } as AudioParam
  return {param,value:(time:number)=>moves.filter(e=>e.time<=time).at(-1)?.code??0}
}

function links(){
  const singer=Array.from({length:5},wire),tape=[wire(),wire()]
  const ctx={currentTime:0}
  const clock=new EffectKeys(ctx as BaseAudioContext)
  const c=makeChannel('midiout','Guide',2)
  c.midiOut={port:7,channel:0}
  const targets=[{port:7,keys:singer.map(e=>e.param),lag:.01},{port:7,keys:tape.map(e=>e.param),lag:0}]
  clock.update(targets,[c],new Set())
  return {c,clock,ctx,singer,tape,targets}
}

const rate=44100
const fx=(params:Record<string,number>):Effect=>({type:'pitcher',enabled:true,mix:1,amount:.5,params})
const tone=(f:number)=>Float32Array.from({length:rate},(_,i)=>.12*Math.sin(2*Math.PI*i*f/rate))
const pitch=(data:Float32Array)=>{
  const crossings:number[]=[]
  for(let i=rate/2;i<data.length;i++)if(data[i-1]!<=0&&data[i]!>0)crossings.push(i-data[i]!/(data[i]! - data[i-1]!))
  return (crossings.length-1)*rate/(crossings.at(-1)! - crossings[0]!)
}

describe('internal MIDI guide voices and slot keys',()=>{
  it('orders the last note and high-to-low chord independently at compensated onsets',()=>{
    const {c,clock,ctx,singer,tape}=links()
    for(const key of [72,48,64,67,55])clock.note(c,key,.5,1,1)
    clock.note(c,14,1,1.5,.3)
    clock.flush()
    expect(singer[0]!.value(1)).toBe(0)
    expect(singer.map(s=>s.value(1.01)>>7)).toEqual([55,72,67,64,55])
    expect(singer[0]!.value(1.5)&127).toBe(64)
    expect(tape[0]!.value(1)&63).toBe(8)
    expect(tape[1]!.value(1.499)).toBe(0)
    expect(tape[1]!.value(1.5)&63).toBe(3)
    ctx.currentTime=1.9
    clock.flush()
    expect(tape[1]!.value(1.9)).toBe(0)
    expect(singer[0]!.value(2)).toBeGreaterThan(0)
    expect(singer[0]!.value(2.011)).toBe(0)
    clock.dispose()
  })
  it('cancels re-clipped notes and previews without stopping another channel or port',()=>{
    const {c,clock,ctx,singer,targets}=links()
    const off=new AbortController()
    c.sampler={root:61,fine:40}
    clock.note(c,65,1,0,10,undefined,off.signal)
    clock.note(c,45,.9,1,1,'old')
    clock.note(c,77,1,2,.4,'future')
    clock.note({...c,midiOut:{port:4,channel:0}},113,1,0,4)
    clock.flush()
    expect(singer[0]!.value(.2)>>7).toBe(64)
    expect(singer[0]!.value(1.4)>>7).toBe(44)
    ctx.currentTime=1.5
    clock.revise(1.6,false,new Map(),new Set(['old']))
    expect(singer[0]!.value(2.2)>>7).toBe(64)
    ctx.currentTime=1.8
    off.abort()
    expect(singer[0]!.value(1.82)).toBe(0)
    clock.note(c,78,1,2,.5)
    clock.update(targets,[c],new Set(['other']))
    expect(singer[0]!.value(2.2)).toBe(0)
    clock.dispose()
  })
  it('retains a key-held gate until release and then restores the previous pattern immediately',()=>{
    const {c,clock,tape}=links()
    clock.note(c,15,.7,.3,.6,'clip')
    clock.flush()
    clock.cut(new Map([['clip',.55]]))
    const gate:Effect={...fx({midiPort:7,attack:0,release:0}),type:'grossbeat',
      grossSlots:{volume3:{keyHeld:true,oneShot:false,linked:false,trigger:0,position:0,hold:0}},
      maps:{volume3:[{x:0,y:0,tension:0,shape:0},{x:1,y:0,tension:0,shape:0}]}}
    const keys=new Float32Array(2)
    const process=makeGrossBeat(rate,{values:{},tables:studioTables(gate),keys})
    for(const t of [0,.3,.54,.55,.7]){
      const v=new Float32Array(128)
      keys[1]=tape[1]!.value(t)
      process([new Float32Array(128).fill(1)],[v,v],settings(gate),120,2*t)
      expect(v[127]).toBe(t>=.3&&t<.55?0:1)
    }
    clock.dispose()
  })
  it('validates internal port assignments and rejects silent link loss on FL export',()=>{
    for(const type of ['pitcher','grossbeat'] as const){
      const e={...fx({midiPort:255}),type}
      expect(isValidEffect(e)).toBe(true)
      expect(()=>writeEffect(e,120,true)).toThrow('internal MIDI port')
      e.params!.midiPort=.5
      expect(isValidEffect(e)).toBe(false)
      e.params!.midiPort=-1
      expect(writeEffect(e,120,true)?.state.byteLength).toBeGreaterThan(0)
    }
  })
})

describe('Pitcher pitch clocks',()=>{
  function tune(params:Record<string,number>,input=[tone(431),tone(453)],keys?:number[]){
    const effect=fx(params)
    const wet=[new Float32Array(rate),new Float32Array(rate)]
    const dry=wet.map(v=>v.slice()),meter=new Float32Array(8)
    const run=makePitcher(rate,{meter,values:{},tables:{},keys:keys&&Float32Array.from(keys)})
    run(input,wet,settings(effect),120,0,dry)
    return {meter,wet,dry}
  }
  it('uses the measured input period, minimum frequency and reference channel',()=>{
    const {wet}=tune({reference:.5})
    expect(pitch(wet[0]!)).toBeCloseTo(438.65,1)
    expect(pitch(wet[1]!)).toBeCloseTo(464.52,1)
    const {wet:limits}=tune({minimum:4,reference:.5},[tone(54),tone(1090)])
    expect(pitch(limits[0]!)).toBeCloseTo(54,1)
    expect(pitch(limits[1]!)).toBeCloseTo(1090,1)
    expect(pitch(tune({hertz:.25}).wet[0]!)).toBeCloseTo(426.13,1)
    expect(pitch(tune({bypassAll:1,fine:1}).wet[0]!)).toBeCloseTo(456.7,1)
  })
  it('passes unpitched inputs after nine samples, including bypass, without delaying the slot dry tap',()=>{
    const x=new Float32Array(rate);x[512]=.25
    for(const bypassAll of [0,1]){
      const {wet,dry}=tune({bypassAll},[x])
      expect(dry[0]![512]).toBe(.25)
      expect(wet[0]!.indexOf(.25)).toBe(521)
    }
    expect(processorFrames(fx({}),rate)).toBe(0)
  })
  it('honors MIDI octave, independent panning and formant clocks with four tracked pitches',()=>{
    const g=(k:number)=>k*128+127
    const harmony={midi:1,harmonize:1,midiPort:0,pan0:0,pan1:1}
    const result=tune(harmony,[tone(431),tone(431)],[g(64),g(69),g(64)])
    expect(pitch(result.wet[0]!)).toBeCloseTo(438.65,1)
    expect(pitch(result.wet[1]!)).toBeCloseTo(328.27,1)
    const chord=tune(harmony,undefined,[g(60),g(71),g(67),g(64),g(60)])
    expect(Array.from(chord.meter.slice(2,6)).map(n=>Math.round(n))).toEqual([494,392,330,262])
    expect(pitch(tune({formant:1}).wet[0]!)).toBeCloseTo(441,1)
    expect(pitch(tune({midi:1}).wet[0]!)).toBeCloseTo(431,1)
  })
})
