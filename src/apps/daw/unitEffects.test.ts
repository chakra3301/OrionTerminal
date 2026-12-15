// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest'
import { emptyProject, makeChannel } from './model'
import { cloneEffect, isValidEffect } from './fx'
import { routingPlan } from './audioRouting'
import { enableNativeFx, resetNative, type NativeFxPatch } from './unitNative'
import { mapTempo } from './tempo'
import { mixerDelays, NativeFxTime, orderedInserts, renderNativeEffects } from './unitEffects'
import { liveSlotFrames } from './unitWorklet'

const command=vi.hoisted(()=>vi.fn())
vi.mock('./unitTransport',()=>({unitCommand:command}))
function fixture(){
  const p=emptyProject()
  p.channels.push(makeChannel('kick','Source',1))
  const patch:NativeFxPatch={id:'v3:'+'ab'.repeat(32),instance:'instance-01',name:'Delay',params:[[2,.2]]}
  const fx={type:'native' as const,amount:.5,mix:1,enabled:true,native:patch}
  p.inserts[1]!.effects[0]=fx
  return {p,fx,patch}
}
const buffer=(frames:number)=>{
  const data=[new Float32Array(frames),new Float32Array(frames)]
  return {length:frames,sampleRate:48000,getChannelData:(ch:number)=>data[ch]!} as AudioBuffer
}
afterEach(()=>{command.mockReset();resetNative()})

describe('native insert paths',()=>{
  it('aligns extra effect buses across block boundaries and charges them to the scratch budget',async()=>{
    const {p,patch,fx}=fixture()
    patch.outputs=[{bus:2,insert:2},{bus:13,insert:3}]
    p.inserts[1]!.sends=[{insert:2,amount:0},{insert:3,amount:0}]
    expect(isValidEffect(fx)).toBe(true)
    const copy=cloneEffect(fx)
    copy.native!.outputs![0]!.insert=4
    expect(patch.outputs[0]!.insert).toBe(2)
    copy.native!.output=1
    expect(isValidEffect(copy)).toBe(false)
    enableNativeFx(patch)
    await expect(renderNativeEffects(p,12_000_000,48000,undefined,undefined,vi.fn())).rejects.toThrow(/shorter/)
    const frames=32781
    const data=Array.from({length:6},()=>new Float32Array(frames))
    data[0]![32767]=.75
    data[0]![frames-1]=.25
    const signal={length:frames,sampleRate:48000,getChannelData:(i:number)=>data[i]} as AudioBuffer
    let carry=0
    command.mockImplementation(async (packet,bytes:Uint8Array)=>{
      if(packet.op==='stream')return new TextEncoder().encode('{"latency":1,"pairs":3}').buffer
      if(packet.op==='end')return
      const input=new Float32Array(bytes.buffer)
      const samples=new Float32Array(6*packet.frames)
      for(let i=0;i<packet.frames;i++) {
        for(let c=0;c<6;c++)samples[i+c*packet.frames]=carry*(c+1)
        carry=input[i]!
      }
      return samples.buffer
    })
    const result=await renderNativeEffects(p,frames,48000,undefined,undefined,async({capture,wet,channels})=>{
      if(capture)expect(channels).toBe(6)
      return capture?signal:wet.get(patch.instance)!
    })
    expect(command.mock.calls[0]![0].outputBuses).toEqual([0,2,13])
    for(let c=0;c<6;c++){
      expect(result.getChannelData(c)[32767]).toBe(.75*(c+1))
      expect(result.getChannelData(c)[frames-1]).toBe(.25*(c+1))
    }
  })
  it('supports a selected wet output and isolated stereo detector without mixing in its signal',async()=>{
    const {p,patch,fx}=fixture()
    patch.output=3
    patch.fixedBlock=128
    patch.sidechain={bus:2,insert:2}
    p.inserts[2]!.sends=[{insert:1,amount:0}]
    expect(isValidEffect(fx)).toBe(true)
    const copy=cloneEffect(fx)
    copy.native!.sidechain!.bus=32
    expect(isValidEffect(copy)).toBe(false)
    expect(patch.sidechain.bus).toBe(2)
    enableNativeFx(patch)
    const planes=[1,.75,.5,.125].map(x=>new Float32Array(256).fill(x))
    const signal={length:256,sampleRate:48000,getChannelData:(i:number)=>planes[i]} as AudioBuffer
    command.mockImplementation(async (packet,bytes:Uint8Array)=>{
      if(packet.op==='stream')return new TextEncoder().encode('{"latency":0}').buffer
      if(packet.op==='end')return
      const data=new Float32Array(bytes.buffer)
      expect(data.length).toBe(4*256)
      expect(packet.inputBus).toBe(2)
      for(let i=0;i<512;i++)data[i]=data[i]!-data[i+512]!
      return data.slice(0,512).buffer
    })
    const result=await renderNativeEffects(p,256,48000,undefined,undefined,async({capture,wet,channels})=>{
      if(capture)expect(channels).toBe(4)
      return capture?signal:wet.get(patch.instance)!
    })
    expect(command.mock.calls[0]![0]).toMatchObject({inputBus:2,outputBuses:[3],fixedBlock:128})
    expect(result.getChannelData(0)[0]).toBe(.5)
    expect(result.getChannelData(1)[255]).toBe(.625)
  })
  it('sends tempo and beat per 512 frames across ramps, loops and replacement anchors',()=>{
    const clock=mapTempo([{step:0,value:110/512},{step:16,value:230/512}],120)
    const time=new NativeFxTime(140)
    expect(time.transport(0,128,48000)).toBeUndefined()
    time.schedule(4,3,clock)
    const start=time.transport(3,1024,48000)!
    expect(start[0]).toEqual([150,1])
    const step=clock.step(clock.time(4)+512/48000)
    expect(start[1]![0]).toBeCloseTo(clock.bpm(step),8)
    expect(start[1]![1]).toBeCloseTo(step/4,8)
    time.schedule(8,3+512/48000,clock)
    expect(time.transport(3,513,48000)).toEqual([[150,1],[180,2]])
    time.schedule(0,3,clock)
    expect(time.transport(3,1024,48000)![1]![1]).toBeLessThan(.1)
    expect(liveSlotFrames(44100,3001)).toBe(6073)
  })
  it('clones portable controls and rejects mismatched plugin roles',()=>{
    const {fx,patch}=fixture()
    const copy=cloneEffect(fx)
    expect(isValidEffect(copy)).toBe(true)
    copy.native!.params[0]![1]=.5
    expect(patch.params[0]![1]).toBe(.2)
    expect(isValidEffect({...fx,type:'delay'})).toBe(false)
    expect(isValidEffect({...fx,native:{...patch,id:'61756d75646c73206170706c'}})).toBe(false)
  })
  it('compensates serial paths, parallel sends, zero-level detector feeds and manual offsets',()=>{
    const {p,patch,fx}=fixture()
    const a=p.inserts[1]!,b=p.inserts[2]!
    a.sends=[{insert:2,amount:0}]
    b.effects[1]=cloneEffect(fx)
    const second=b.effects[1].native!
    second.instance='instance-02'
    enableNativeFx(patch)
    enableNativeFx(second)
    const edges=routingPlan(p.inserts,[1,3])
    expect(orderedInserts(edges).at(-1)).toBe(0)
    const live=mixerDelays(p,edges,44100,true)
    expect(live.slot).toBeGreaterThan(0)
    expect(live.route(1,0)).toBe(live.slot)
    expect(live.route(3,0)).toBe(live.slot*2)
    expect(live.inputs[2]).toBe(live.slot)
    b.bypass=true
    expect(mixerDelays(p,edges,44100,true).route(1,0)).toBe(0)
    a.latency=10
    expect(mixerDelays(p,edges,44100,false).route(3,0)).toBe(441)
    a.latency=-10
    const hold=mixerDelays(p,edges,44100,false)
    expect(hold.inputs[1]).toBe(441)
    expect(hold.route(3,0)).toBe(0)
  })
  it('bypasses untrusted, muted or bypassed slots without opening a worker',async()=>{
    const {p,patch,fx}=fixture()
    const draw=vi.fn(async()=>buffer(16))
    const run=()=>renderNativeEffects(p,16,48000,undefined,undefined,draw)
    await run()
    enableNativeFx(patch)
    fx.enabled=false
    await run()
    fx.enabled=true
    p.inserts[1]!.bypass=true
    await run()
    expect(draw).toHaveBeenCalledTimes(3)
    expect(command).not.toHaveBeenCalled()
  })
  it('aligns algorithmic lookahead on parallel tracks, returns and detector feeds in both paths',()=>{
    const {p,patch}=fixture()
    enableNativeFx(patch)
    const one=p.inserts[1]!,two=p.inserts[2]!,shared={enabled:true,mix:1,amount:.5}
    one.sends=[{insert:2,amount:0}]
    one.effects[1]={...shared,type:'limiter',params:{native:1,limitAttack:10}}
    one.effects[2]={...shared,type:'grossbeat'}
    two.effects[0]={...shared,type:'pitcher'}
    two.effects[1]={...shared,type:'multicomp',params:{fir:1}}
    two.effects[2]={...shared,type:'soundgoodizer',params:{mode:1}}
    two.effects[3]={...shared,type:'maximus',params:{ahead:0,masterAttack:0}}
    two.effects[4]={...shared,type:'grossbeat',enabled:false}
    const graph=routingPlan(p.inserts,[1,3])
    for(const live of [true,false]){
      const plan=mixerDelays(p,graph,44100,live)
      expect(plan.inputs[2]).toBe(plan.slot+441+15)
      // Pitcher delays the wet path only. Its dry tap and parallel
      // branches do not receive a processing-latency adjustment.
      expect(plan.route(1,0)).toBe(52+88)
      expect(plan.route(3,0)).toBe(plan.slot+441+15+52+88)
    }
    two.bypass=true
    expect(mixerDelays(p,graph,44100,false).route(3,0)).toBe(456)
  })
  it('removes reported stereo latency across a block boundary and flushes the final frame',async()=>{
    const {p,patch}=fixture()
    enableNativeFx(patch)
    const frames=32773
    const carry=[0,0]
    const signal=buffer(frames)
    signal.getChannelData(0)[0]=1
    signal.getChannelData(1)[32767]=-.75
    signal.getChannelData(0)[frames-1]=.25
    command.mockImplementation(async (packet,bytes:Uint8Array)=>{
      if(packet.op==='stream')return new TextEncoder().encode('{"latency":1}').buffer
      if(packet.op==='end')return
      const input=new Float32Array(bytes.buffer)
      for(let ch=0;ch<2;ch++)for(let i=0;i<packet.frames;i++){
        const j=i+ch*packet.frames
        const next=input[j]!
        input[j]=.5*carry[ch]!
        carry[ch]=next
      }
      return input.buffer
    })
    const progress:number[]=[]
    const result=await renderNativeEffects(p,frames,48000,undefined,v=>progress.push(v),async({capture,wet},update)=>{
      update?.(1)
      return capture?signal:wet.get(patch.instance)!
    })
    expect(command.mock.calls.map(([h])=>h.op)).toEqual(['stream','block','block','end'])
    expect(result.getChannelData(0)[0]).toBe(.5)
    expect(result.getChannelData(1)[32767]).toBe(-.375)
    expect(result.getChannelData(0)[frames-1]).toBe(.125)
    expect(progress).toEqual([.5,1])
  })
  it('checks scratch bounds and aborts before starting an external process',async()=>{
    const {p,patch}=fixture()
    enableNativeFx(patch)
    const draw=vi.fn(async()=>buffer(16))
    await expect(renderNativeEffects(p,1e8,48000,undefined,undefined,draw)).rejects.toThrow(/shorter/)
    const controller=new AbortController()
    controller.abort()
    await expect(renderNativeEffects(p,16,48000,controller.signal,undefined,draw)).rejects.toThrow()
    expect(draw).not.toHaveBeenCalled()
    expect(command).not.toHaveBeenCalled()
  })
})
