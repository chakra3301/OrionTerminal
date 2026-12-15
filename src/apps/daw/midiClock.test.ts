// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'
import { clockFollower, clockMonitor, clockPhase, clockSender, packClock, pointer, resume, start, stop, tick, type ClockFrame } from './midiClock'
import { loopClock, mapTempo } from './tempo'
import type { TimedMidi } from './midiOutDevices'
import { DawAudio } from './audio'
import { newProject } from './project'
import { compileScore } from './audioPlan'

const frame=(initial=0,end=16,token=1,bpm=120):ClockFrame=>({
  token,at:s=>(s-initial)*15000/bpm,step:t=>initial+Math.max(0,t)*bpm/15000,end,span:{start:0,end},loop:false,
})
function collect(){
  const events:TimedMidi[]=[]
  const sink={send:(batch:TimedMidi[])=>events.push(...batch),panic:vi.fn(),close:vi.fn()}
  const sender=clockSender(sink)
  return {events,sink,sender}
}

describe('MIDI master clock',()=>{
  it('allows only timing, transport and seven-bit position data',()=>{
    for(const kind of [tick,start,resume,stop])expect(packClock([kind])).toBe(0x10000000+kind*65536)
    expect(packClock([pointer,127,1])).toBe(0x10f27f01)
    for(const bad of [[],[tick,0],[0xff],[0xf0],[0xf3],[0xfe],[0x90,64,90],[pointer,128,18],[pointer,0],[pointer,.2,7]])
      expect(()=>packClock(bad)).toThrow()
  })
  it('issues exactly 24 pulses per quarter, including through long count-ins. Emits one stop on teardown',()=>{
    const {events,sender,sink}=collect()
    const base=frame()
    const f={...base,at:(s:number)=>base.at(s)+2500,step:(t:number)=>base.step(t-2500)}
    for(let now=0;now<4600;now+=17){
      sender.pump(f,now)
      if(now<2370)expect(events).toHaveLength(0)
    }
    expect(events[0]).toEqual({at:2500,bytes:[start]})
    expect(events).toHaveLength(1+96)
    for(let i=0;i<96;i++)expect(events[i+1]!.at).toBeCloseTo(2500+i*500/24,6)
    sender.pump(undefined,4700)
    sender.close()
    expect(sink.panic).toHaveBeenCalledOnce()
  })
  it('sends song position before Continue on seeking and skips missed pulses after a stall',()=>{
    const {events,sender,sink}=collect()
    sender.pump(frame(137,256),0)
    expect(events.slice(0,3).map(e=>e.bytes)).toEqual([[pointer,9,1],[resume],[tick]])
    const prior=events.length
    sender.pump(frame(137,256),1000)
    expect(events.length-prior).toBeLessThanOrEqual(8)
    expect(events[prior]!.at).toBeGreaterThanOrEqual(1000)
    sender.pump(frame(0,16,2),0)
    expect(sink.panic).toHaveBeenCalledOnce()
    expect(events.filter(e=>e.bytes[0]===start)).toHaveLength(1)
  })
  it('holds time through quantized audio timestamps and timer delays',()=>{
    const {events,sender}=collect()
    const f=frame(0,64)
    for(let now=0,i=0;now<8300;now+=i++%4===1?108:16){
      const drift=[0,-3,2,1,5,-1][i%6]!
      sender.pump({...f,at:s=>f.at(s)+drift,step:t=>f.step(t-drift)},now)
    }
    expect(events).toHaveLength(385)
    const ticks=events.slice(1)
    for(let i=1;i<ticks.length;i++)expect(Math.abs(ticks[i]!.at-ticks[i-1]!.at-500/24)).toBeLessThan(.6)
  })
  it('keeps continuous ticks on a tempo ramp through short loops without drift',()=>{
    const {events,sender}=collect()
    const span={start:0,end:4,repeat:2}
    const clock=mapTempo([{step:0,value:.12},{step:4,value:.32}],130)
    const grid=loopClock(clock,span)
    const f:ClockFrame={span,token:1,end:Infinity,loop:true,at:s=>1000*grid.time(s),step:t=>grid.step(Math.max(0,t/1000))}
    for(let now=0;now<10000;now+=19)sender.pump(f,now)
    expect(events.filter(e=>e.bytes[0]===start)).toHaveLength(1)
    events.slice(1).forEach((e,i)=>expect(e.at).toBeCloseTo(1000*grid.time(i/6),5))
    expect(clockPhase(f,4.1,f.at(3.9))).toBeCloseTo(.2)
  })
})

describe('Incoming MIDI clock',()=>{
  it('ignores free-running clock until Start or Continue, tracks tempo changes, resumes at SPP and stops on loss',()=>{
    let playing=false
    const host={
      start:vi.fn((step:number)=>{playing=true;return step}),
      pause:vi.fn(()=>{playing=false}),tempo:vi.fn(),frame:()=>frame(0,200),playing:()=>playing,
    }
    const source=clockFollower(host)
    const send=(bytes:number[],at:number)=>source.receive(packClock(bytes)&0xffffff,at)
    for(let i=0;i<48;i++)send([tick],-1000+i*2500/120)
    expect(host.start).not.toHaveBeenCalled()
    expect(source.bpm).toBeCloseTo(120,2)
    send([start],0)
    for(let i=0;i<48;i++)send([tick],i*2500/120)
    expect(host.start).toHaveBeenCalledWith(0,120)
    expect(host.tempo).toHaveBeenLastCalledWith(120)
    send([stop],1000)
    expect(host.pause).toHaveBeenCalledOnce()
    send([pointer,7,1],1001)
    send([resume],1002)
    expect(host.start).toHaveBeenLastCalledWith(135,120)
    for(let i=0;i<96;i++)send([tick],1002+i*25)
    expect(source.bpm).toBeCloseTo(100,1)
    expect(source.check(3600)).toBe(true)
    expect(source.check(4500)).toBe(false)
    expect(host.pause).toHaveBeenCalledTimes(2)
    expect(source.running).toBe(false)
  })
  it('observes just the latest eight quarters without exposing voice messages or unbounded history',()=>{
    const monitor=clockMonitor()
    monitor.observe(pointer<<16|11<<8,0)
    monitor.observe(resume<<16,0)
    for(let i=0;i<4000;i++)monitor.observe(tick<<16,i*25)
    const {bpm,position,deviation,pulses,values}=monitor.read()
    expect({bpm,position,deviation,pulses}).toEqual({bpm:100,position:11,deviation:0,pulses:4000})
    expect(values).toHaveLength(192)
    monitor.observe(start<<16,200000)
    expect(monitor.read()).toMatchObject({last:'Start',pulses:0,position:0})
  })
  it('moves the follower earlier for a positive offset and later for a negative one',()=>{
    const rates=[-50,0,50].map(offset=>{
      const tempo=vi.fn()
      const source=clockFollower({start:()=>0,playing:()=>true,pause:vi.fn(),frame:()=>frame(),tempo},()=>offset)
      source.receive(start<<16,0)
      for(let i=0;i<24;i++)source.receive(tick<<16,i*2500/120)
      return tempo.mock.lastCall![0]
    })
    expect(rates[0]).toBeLessThan(rates[1])
    expect(rates[2]).toBeGreaterThan(rates[1])
  })
  it('never restarts playback on ticks after a local stop',()=>{
    const start=vi.fn(()=>0)
    const source=clockFollower({start,playing:()=>false,pause:vi.fn(),frame:()=>undefined,tempo:vi.fn()})
    source.receive(0xfa0000,0)
    for(let i=0;i<10;i++)source.receive(0xf80000,i*25)
    expect(source.running).toBe(false)
    expect(start).toHaveBeenCalledOnce()
  })
  it('switches scheduling tempo while preserving audible position, original score and automation',()=>{
    const p=newProject(),id=p.patterns[0]!.id
    p.bpm=120
    const score=compileScore(p,'pattern',id)
    const audio=new DawAudio()
    const ctx={currentTime:1,getOutputTimestamp:()=>({performanceTime:7000,contextTime:1})}
    const current={settings:{project:p,mode:'pattern',patternId:id,loop:true},score,anchorStep:0,anchorTime:0,nextStep:9,mixer:{nativeDelay:.02}}
    Object.assign(audio,{current,live:{ctx}})
    expect(audio.clockFrame()?.at(8)).toBeCloseTo(7020)
    expect(audio.position()).toBe(8)
    audio.followTempo(90)
    expect(audio.position()).toBe(8)
    expect(current.score.clock.bpm(8)).toBe(90)
    expect(p.bpm).toBe(120)
    expect(score.clock.bpm(8)).toBe(120)
    ctx.currentTime+=.5
    expect(audio.position()).toBeCloseTo(11)
    audio.followTempo()
    expect(audio.position()).toBeCloseTo(11)
    expect(current.score.clock.bpm(11)).toBe(120)
  })
})
