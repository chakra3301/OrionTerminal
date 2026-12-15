// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest'
import { emptyProject, makeChannel } from './model'
import { compileScore } from './audioPlan'
import { stepNote } from './project'
import { cloneNative, enableNative, enableNativeFx, isNativeFx, isNativePatch, nativeEnabled, nativeFxEnabled, resetNative, sameNative } from './unitNative'
import { assignReturn, readRoutes } from './unitRoutes'
import { NativeStreams, NativeTimeline, previewNative } from './unitStream'
import { NativeFxTime } from './unitEffects'
import { bindUnitClock } from './unitClock'
import type { Mixer } from './audioMixer'

const command=vi.hoisted(()=>vi.fn())
vi.mock('./unitTransport',()=>({unitCommand:command}))
const moduleId='v3:'+'ab'.repeat(32)
const patch={id:moduleId,name:'Test',classIndex:1,params:[[17,40]] as [number,number][]}
function fixture(){
  const p=emptyProject()
  p.bpm=120
  const c=makeChannel('native','Test',1)
  c.native=cloneNative(patch)
  p.channels.push(c)
  const a=p.patterns[0]!
  a.notes.push(stepNote(c.id,1,60,2,1),stepNote(c.id,3,61,1,.5))
  p.clips.push({id:'clip',track:1,pattern:a.id,start:0,length:16})
  return {p,c,a,score:compileScore(p,'song',a.id)}
}
afterEach(()=>{command.mockReset();resetNative()})

describe('guarded native channels',()=>{
  it('uses the same root and fine pitch in project playback and note previews',async()=>{
    const {p,c,score}=fixture()
    c.sampler={root:64,fine:75}
    c.tune=2
    const events=new NativeTimeline(c,48000,score,false,0,p).events(20000)
    expect(events).toContainEqual([0,224,0,56])
    expect(events).toContainEqual([6000,144,59,127])
    expect(events).toContainEqual([18000,128,59,0])
    enableNative(c.native!)
    const ctx={sampleRate:48000,currentTime:0,createBuffer:(_:number,n:number)=>({
      duration:n/48000,getChannelData:()=>new Float32Array(n),
    }),createBufferSource:()=>({connect(){},disconnect(){},start(){},stop(){}})}
    command.mockImplementation(async packet=>packet.op==='stream'?
      new TextEncoder().encode('{"latency":0}').buffer:new ArrayBuffer((packet.frames??0)*8))
    vi.useFakeTimers()
    try {
      const preview=previewNative(c,60,1,.01,120,{context:ctx} as unknown as AudioNode)
      for(let i=0;i<34;i++){ctx.currentTime+=.03;await vi.advanceTimersByTimeAsync(30)}
      await preview
      expect(command.mock.calls[1]![0].events).toEqual([[0,224,0,56],[0,144,59,127],[480,128,59,0]])
    }finally{vi.useRealTimers()}
  })
  it('enables fixed processing only at supported sizes on CLAP and VST3',()=>{
    for(const id of [moduleId,'cp:'+'dd'.repeat(32)]){
      for(const fixedBlock of [128,256,512]){
        const fixed={...patch,id,fixedBlock}
        expect(isNativePatch(fixed)).toBe(true)
        expect(isNativeFx({...fixed,instance:'instance-1'})).toBe(true)
        expect(sameNative(fixed,cloneNative(fixed))).toBe(true)
        expect(sameNative(fixed,{...patch,id})).toBe(false)
      }
      for(const fixedBlock of [64,255,513,1024,128.5,'128',null])
        expect(isNativePatch({...patch,id,fixedBlock})).toBe(false)
    }
    expect(isNativePatch({...patch,id:'61756d75646c73206170706c',classIndex:undefined,fixedBlock:256})).toBe(false)
  })
  it('routes by note color, pressure and release, including held notes at a seek',()=>{
    const {p,c,a}=fixture()
    c.native!.midi={channel:-1,release:true,pressure:true,sendRange:false}
    c.bendRange=12
    Object.assign(a.notes[0]!,{color:15,release:.25,modX:.75})
    Object.assign(a.notes[1]!,{color:2,release:1,modX:0})
    const stream=new NativeTimeline(c,48000,compileScore(p,'song',a.id),false,0,p)
    const first=stream.events(18001)
    expect(first).toEqual([[0,239,0,64],[0,226,0,64],[6000,159,60,127],[6000,175,60,95],
      [18000,143,60,32],[18000,146,61,64],[18000,162,61,0]])
    stream.seek(9)
    const reset=stream.events(10)
    expect(reset).toContainEqual([0,130,61,127])
    expect(reset).toContainEqual([0,178,123,0])
    expect(reset).toContainEqual([0,191,120,0])
    const copy=cloneNative(c.native!)
    expect(isNativePatch(copy)).toBe(true)
    copy.midi!.channel=1
    expect(sameNative(c.native,copy)).toBe(false)
    expect(c.native!.midi.channel).toBe(-1)
    for(const value of [{channel:16},{channel:1.5},{channel:-2},{sendRange:1},{pressure:'On'},{path:'x'}])
      expect(isNativePatch({...copy,midi:{...copy.midi,...value}})).toBe(false)
    expect(isNativeFx({...copy,instance:'instance-1'})).toBe(false)
  })
  it('keeps a bounded, distinct, ordered set of sparse outputs with independent copies',()=>{
    const outputs=assignReturn(assignReturn([],12,4),1,2)
    expect(outputs).toEqual([{bus:1,insert:2},{bus:12,insert:4}])
    const multi={...patch,outputs}
    expect(isNativePatch(multi)).toBe(true)
    expect(readRoutes({parameters:[],presets:[],outputs:[{name:'L/R',channels:2},{name:'Mono',channels:1}]},multi).outputs)
      .toEqual([{bus:1,insert:2}])
    const copy=cloneNative(multi)
    expect(sameNative(multi,copy)).toBe(true)
    copy.outputs![1]!.insert=0
    expect(sameNative(multi,copy)).toBe(false)
    for(const invalid of [[...outputs].reverse(),[outputs[0],outputs[0]],Array.from({length:8},(_,i)=>({bus:i+1,insert:2})),
      [{bus:0,insert:1}],[{bus:32,insert:1}],[{bus:1,insert:-1}],[{bus:1,insert:501}],[null]])
      expect(isNativePatch({...patch,outputs:invalid})).toBe(false)
  })
  it('ignores static and automated master pitch only on opted out instruments',()=>{
    const {p,c,a}=fixture()
    p.masterPitch=12
    c.bend=1
    c.ignoreMasterPitch=true
    p.automation=[{id:'master',target:'masterPitch',insert:0,points:[{step:0,value:.2},{step:12,value:1}]}]
    const plan=new NativeTimeline(c,48000,compileScore(p,'song',a.id),false,0,p)
    expect(plan.events(512)).toEqual([[0,224,0,96]])
  })
  it('routes six planar channels from one stream at a common time with separate stereo destinations',async()=>{
    const {p,c,score}=fixture()
    c.native!.outputs=[{bus:1,insert:2},{bus:4,insert:3}]
    c.native!.fixedBlock=512
    enableNative(c.native!)
    const audio:number[][]=[]
    const ctx={sampleRate:48000,currentTime:0,createBuffer:(_:number,n:number)=>{
      const channels=[new Float32Array(n),new Float32Array(n)]
      return {duration:n/48000,getChannelData:(i:number)=>channels[i]}
    },createBufferSource:()=>({
      buffer:null as AudioBuffer|null,bus:-1,connect(id:number){this.bus=id},disconnect(){},stop(){},
      start(t:number){audio.push([this.bus,t,this.buffer!.getChannelData(0)[10]!,this.buffer!.getChannelData(1)[10]!])},
    })}
    const mixer={input:()=>123,nativeInput:(_id:string,bus:number)=>bus}
    const streams=new NativeStreams(ctx as unknown as BaseAudioContext,mixer as unknown as Mixer)
    command.mockImplementation(async packet=>packet.op==='stream'?
      new TextEncoder().encode('{"latency":17,"pairs":3}').buffer:
      Float32Array.from({length:(packet.frames??0)*6},(_,i)=>Math.floor(i/packet.frames)).buffer)
    await streams.prepare(p,score,0,false)
    await streams.render(score,.1,.2)
    streams.close()
    expect(command.mock.calls[0]![0]).toMatchObject({outputBuses:[0,1,4],fixedBlock:512})
    expect(audio).toEqual([[123,.1,0,1],[1,.1,2,3],[4,.1,4,5]])
  })
  it('accepts only installed IDs, structured public controls and valid MIDI programs',()=>{
    expect(isNativePatch(patch)).toBe(true)
    expect(isNativePatch({...patch,id:'61756d75646c73206170706c',classIndex:undefined,program:127})).toBe(true)
    const duplicate=[...patch.params,...patch.params]
    for(const fields of [{id:'file:///Plugin.vst3'},{id:'617566786c7061736170706c'},{classIndex:256},
      {program:12},{params:duplicate},{params:[[17,Infinity]]},{params:[[0x100000000,1]]},{raw:[]},{op:'stream'}])
      expect(isNativePatch({...patch,...fields})).toBe(false)
    const copy=cloneNative(patch)
    copy.params[0]![1]=88
    expect(patch.params[0]![1]).toBe(40)
  })
  it('enables only the chosen module class or effect instance for the current session',()=>{
    const fx={...patch,instance:'instance-01'}
    expect(isNativeFx(fx)).toBe(true)
    expect(isNativePatch(fx)).toBe(false)
    expect(isNativeFx(patch)).toBe(false)
    enableNativeFx(fx)
    expect(nativeFxEnabled({...fx,instance:'instance-02'})).toBe(false)
    expect(nativeEnabled(patch)).toBe(false)
    enableNative(patch)
    expect(nativeEnabled({...patch,classIndex:2})).toBe(false)
    expect(nativeEnabled(cloneNative(patch))).toBe(true)
    resetNative()
    expect(nativeEnabled(patch)).toBe(false)
    expect(nativeFxEnabled(fx)).toBe(false)
  })
  it('refuses to silently omit a used, inactive instrument but ignores muted channels',async()=>{
    const {p,c,score}=fixture()
    const streams=()=>new NativeStreams({} as BaseAudioContext,{} as Mixer)
    await expect(streams().prepare(p,score,0,false)).rejects.toThrow(/before playing or exporting/)
    c.muted=true
    await streams().prepare(p,score,0,false)
    expect(command).not.toHaveBeenCalled()
  })
  it('preserves sample offsets across a split block with same-frame note-off before note-on',()=>{
    const {p,c,score}=fixture()
    const plan=new NativeTimeline(c,48000,score,false,0,p)
    expect(plan.events(6000)).toEqual([[0,224,0,64]])
    expect(plan.events(12000)).toEqual([[0,144,60,127]])
    expect(plan.events(6500)).toEqual([[0,128,60,0],[0,144,61,64],[6000,128,61,0]])
  })
  it('chases a sliced clip, follows bend automation and resets held keys on a seek',()=>{
    const {p,c,a}=fixture()
    p.clips[0]!.offset=2
    p.automation.push({id:'bend',insert:1,target:`ch:${c.id}:bend`,points:[
      {step:0,value:.5},{step:1,value:.5+2/96},
    ]})
    const plan=new NativeTimeline(c,48000,compileScore(p,'song',a.id),false,0,p)
    const first=plan.events(3000)
    expect(first.find(e=>e[1]===144)).toEqual([0,144,60,127])
    expect(first.at(-1)![3]).toBeGreaterThan(80)
    plan.seek(10)
    expect(plan.events(240)).toContainEqual([0,128,60,0])
  })
  it('widens the wheel range for a simultaneous master and channel pitch change',()=>{
    const {p,c,score}=fixture()
    p.masterPitch=12
    c.bend=2
    const plan=new NativeTimeline(c,48000,score,false,0,p)
    const first=plan.events(240)
    expect(first).toContainEqual([0,176,6,14])
    expect(first.at(-1)).toEqual([0,224,127,127])
    p.masterPitch=0
    c.bend=-1
    plan.update(c,score,false,p)
    const reset=plan.events(240)
    expect(reset).toContainEqual([0,176,6,2])
    expect(reset.at(-1)).toEqual([0,224,0,32])
  })
  it('keeps native tempo and note positions synchronized over a short ramp loop',()=>{
    const {p,c,a}=fixture()
    p.ppq=96
    p.automation=[{id:'tempo',target:'tempo',insert:0,points:[{step:0,value:50/512},{step:4,value:170/512}]}]
    const score=compileScore(p,'song',a.id,{start:0,end:4})
    const plan=new NativeTimeline(c,48000,score,true,0,p)
    const {transport}=plan.position(32768)
    expect(transport).toHaveLength(64)
    for(const [i,row] of transport.entries()){
      const t=i*512/48000%score.cycles.duration
      const step=score.clock.step(t)
      expect(row[0]).toBeCloseTo(score.clock.bpm(step),7)
      expect(row[1]).toBeCloseTo(step/4,7)
      expect(row[2]).toBeCloseTo(t,7)
      expect(row.slice(7)).toEqual([0,1,0,score.cycles.duration])
    }
    const onsets=plan.events(48000).filter(e=>e[1]===144).map(e=>e[0])
    expect(onsets).toEqual([1,3,5,7].map(x=>Math.round(score.cycles.time(x)*48000)).filter(x=>x<48000))
  })
  it('reports the same bar, meter and project time to inserts and instruments after a seek',()=>{
    const {p,c,a}=fixture()
    p.signature={numerator:3,denominator:4}
    p.markers=[{id:'odd',color:'#7b7771',step:6,name:'Odd meter',signature:{numerator:7,denominator:8}}]
    const score=compileScore(p,'song',a.id)
    const ctx={} as BaseAudioContext
    bindUnitClock(ctx,score,false)
    const fx=new NativeFxTime(p.bpm,ctx)
    fx.schedule(5.95,1,score.clock)
    const plan=new NativeTimeline(c,48000,score,false,5.95,p)
    const rows=plan.position(1300).transport
    expect(rows[0]!.slice(3)).toEqual([3,4,0,0])
    expect(rows[1]!.slice(3)).toEqual([7,8,1.5,1])
    const insert=fx.transport(1,1300,48000)!
    expect(insert).toHaveLength(rows.length)
    for(const [i,row] of rows.entries())for(const [j,v] of row.entries())
      expect(insert[i]![j]).toBeCloseTo(v,8)
  })
  it('discards reported latency once and queues aligned float stereo at exact export boundaries',async()=>{
    const {p,c,score}=fixture()
    enableNative(c.native!)
    const queued:number[]=[]
    const ctx={sampleRate:48000,currentTime:0,
      createBuffer:(_:number,n:number)=>({duration:n/48000,getChannelData:()=>new Float32Array(n)}),
      createBufferSource:()=>({connect(){},disconnect(){},stop(){},start(t:number){queued.push(t)}})}
    const streams=new NativeStreams(ctx as unknown as BaseAudioContext,{input:()=>({})} as unknown as Mixer)
    command.mockImplementation(async packet=>packet.op==='stream'?
      new TextEncoder().encode('{"latency":200}').buffer:new ArrayBuffer((packet.frames??0)*8))
    await streams.prepare(p,score,0,false)
    await streams.render(score,0,1)
    streams.close();streams.close()
    const packets=command.mock.calls.map(a=>a[0])
    expect(packets.map(q=>q.op)).toEqual(['stream','block','block','block','end'])
    expect(packets[0]).toMatchObject({id:moduleId,classIndex:1,params:[[17,40]],rate:48000})
    expect(packets[1].frames).toBe(200)
    expect(packets[2].events).toContainEqual([5800,144,60,127])
    expect(queued).toEqual([0,32768/48000])
  })
})
