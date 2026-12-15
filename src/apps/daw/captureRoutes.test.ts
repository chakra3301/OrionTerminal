// @vitest-environment node
import {describe,expect,it} from 'vitest'
import {unzipSync} from 'fflate'
import {CaptureBuffer,readout,startCapture} from './capture'
import {channelPins,inputArchive,multiPlan,nextArmed,splitInputs,suggestedRoutes} from './captureRoutes'
import {routeTakes} from './capturePlacement'
import {capturePlan,splitTake,takeCapacity,type CaptureRoute} from './takePlan'
import {monitorDefaults} from './pitchMonitor'
import {emptyProject,uid} from './model'
import {parseProject} from './persistence'
import {starter} from './templates'

const routes:CaptureRoute[]=[{first:2,channels:2,bus:2},{first:0,channels:1,bus:3}]
const source=(duration:number,complete=true)=>({
  audio:{sample:'data:application/octet-stream;base64,AAAA',filename:'Input.wav',duration,peaks:[.5]},
  complete,id:uid(),pattern:uid(),
})
describe('Multitrack capture',()=>{
  it('keeps Shift-arm order, isolates on a plain click and prevents a multitrack master feed',()=>{
    expect(nextArmed([1,3],2,true)).toEqual([1,3,2])
    expect(nextArmed([2,1],1,true)).toEqual([2])
    expect(nextArmed([2,3],2)).toEqual([2])
    expect(nextArmed([2],2)).toEqual([])
    expect(nextArmed([2],0,true)).toEqual([0])
    expect(nextArmed([0],2,true)).toEqual([2])
  })
  it('checks physical pins, unique inserts, device width and monitoring before opening any device',async()=>{
    expect(channelPins(routes,4)).toEqual([2,3,0])
    expect(()=>channelPins(routes,3)).toThrow(/device/)
    expect(()=>channelPins([routes[0]!,{...routes[1]!,first:3}])).toThrow(/twice/)
    for(const bus of [0,2,501])expect(()=>channelPins([routes[0]!,{...routes[1]!,bus}])).toThrow(/insert/)
    expect(()=>channelPins(Array.from({length:9},(_,i)=>({first:i*2,channels:2,bus:i+1})))).toThrow(/16/)
    const p=starter('tracking')
    expect(suggestedRoutes(p,[]).map(r=>r.bus)).toEqual([2,3])
    expect(suggestedRoutes(p,[5,6],2).map(r=>r.first)).toEqual([0,2])
    const plan=multiPlan(p,capturePlan(p,'passes',undefined,0,1,2),routes,4)
    expect(plan.print).toBeUndefined()
    expect(plan.limit).toBe(takeCapacity(p,2))
    await expect(startCapture({device:'',first:2,channels:2,bits:16,offset:0,beats:0,plan,monitor:monitorDefaults},readout(),()=>{})).rejects.toThrow(/dry/)
  })
  for(const bits of [16,24] as const)it('keeps every '+bits+' bit sample through chunking, synchronized trimming, looping and ZIP recovery',async()=>{
    const n=177777
    const buf=new CaptureBuffer(48000,3,bits)
    const data=[.125,-.5,.875].map(a=>new Float32Array(n+3).fill(a))
    expect(()=>buf.appendPlanes(data.slice(1))).toThrow(/sync/)
    buf.appendPlanes(data)
    buf.mark(3)
    expect(buf.poll().levels).toEqual([8192,32768,57343])
    expect(buf.poll().levels).toEqual([0,0,0])
    const raw=new File([buf.wave()],'Original.wav')
    const files=await splitInputs(raw,routes)
    const archive=unzipSync(new Uint8Array(await (await inputArchive(raw,routes)).arrayBuffer()))
    expect(Object.keys(archive)).toEqual(files.map(f=>f.name))
    const takes:number[][]=[]
    for(const [i,f] of files.entries()) {
      const width=bits/8
      const chans=routes[i]!.channels
      const view=new DataView(await f.arrayBuffer())
      expect(view.byteLength).toBe(44+n*width*chans+n*width*chans%2)
      expect(view.getUint16(22,true)).toBe(chans)
      expect(view.getUint32(40,true)).toBe(n*width*chans)
      expect(Buffer.compare(Buffer.from(view.buffer),archive[f.name]!)).toBe(0)
      for(let j=0;j<chans;j++)for(const frame of [0,1,116508,116509,n-1]){
        const k=44+(frame*chans+j)*width
        const value=width===2?view.getInt16(k,true):view.getInt16(k+1,true)*256+view.getUint8(k)
        expect(value).toBe((i?.875:j?-.5:.125)*2**(bits-1))
      }
      const slices=await splitTake(f,{mode:'passes',seconds:1.01111})
      takes.push(await Promise.all(slices.map(async s=>new DataView(await s.file.slice(0,44).arrayBuffer()).getUint32(40,true)/chans/width)))
    }
    expect(takes[0]).toEqual(takes[1])
    expect(takes[0]!.reduce((a,b)=>a+b,0)).toBe(n)
    await expect(splitInputs(raw,suggestedRoutes(emptyProject(),[1,2]))).rejects.toThrow(/PCM/)
  })
  it('places the last complete pass on linked tracks, retaining all sources as muted lanes',()=>{
    const p=starter('tracking')
    const plan=multiPlan(p,capturePlan(p,'passes',{start:0,end:16},0,1),routes,4)
    const inputs=routes.map(route=>({route,passes:[source(2.00001),source(2.00001),source(.4,false)]}))
    const result=routeTakes(p,0,plan,inputs)
    result.apply(p)
    const saved=parseProject(p)
    const comps=saved.clips.filter(c=>c.takeLane===0)
    expect(comps.map(c=>c.track)).toEqual([1,2])
    expect(comps[0]!.group).toBeTruthy()
    expect(comps[1]!.group).toBe(comps[0]!.group)
    expect(comps.map(c=>c.pattern)).toEqual(inputs.map(i=>i.passes[1]!.pattern))
    expect(comps.every(c=>!c.muted&&c.length===16&&c.start===0)).toBe(true)
    expect(saved.clips.filter(c=>c.takeLane&&c.muted)).toHaveLength(6)
    expect(saved.channels.slice(-6).map(c=>c.insert)).toEqual([2,2,2,3,3,3])
  })
  it('reserves sparse free rows for active takes before allocating any source lanes',()=>{
    const p=emptyProject()
    p.mutedTracks=Array.from({length:500},(_,i)=>i).filter(i=>i!==3&&i!==4)
    const inputs=routes.map(route=>({route,passes:[source(2),source(2)]}))
    const result=routeTakes(p,0,{mode:'passes',routes},inputs)
    expect(result.tracks).toEqual([3,4])
    result.apply(p)
    expect(p.clips.filter(c=>!c.muted).map(c=>c.track)).toEqual([3,4])
  })
})
