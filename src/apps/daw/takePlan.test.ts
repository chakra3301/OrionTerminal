// @vitest-environment node
import {describe,expect,it} from 'vitest'
import {CaptureBuffer} from './capture'
import {emptyProject} from './model'
import {addChannel} from './project'
import {capturePlan,splitTake,takeCapacity,takeSlices} from './takePlan'

describe('Playlist recording',()=>{
  it('uses the selection over bar length and integrates tempo in the selected range',()=>{
    const p=emptyProject()
    p.bpm=120
    p.signature={numerator:7,denominator:8}
    expect(capturePlan(p,'punch',undefined,7,1,2)).toEqual({
      mode:'punch',region:{start:0,end:14},seconds:1.75,limit:1,print:2,
    })
    p.automation=[{id:'tempo',insert:0,target:'tempo',points:[
      {step:0,value:(120-10)/512,shape:'hold'},{step:4,value:(60-10)/512},
    ]}]
    const plan=capturePlan(p,'passes',{start:2,end:8},9,4)
    expect(plan.seconds).toBeCloseTo(1.25,9)
    expect(plan.region).toEqual({start:2,end:8})
    expect(()=>capturePlan(p,'passes',{start:1,end:1.01},0,1)).toThrow(/milliseconds/)
    expect(capturePlan(p,'linear',undefined,0,2)).toEqual({mode:'linear'})
    p.channels=Array.from({length:512},()=>addChannel(emptyProject(),'hat','Hit'))
    expect(()=>capturePlan(p,'passes',undefined,0,1)).toThrow(/channel/)
  })
  it('reserves space for the comp and checks all project limits before audio capture',()=>{
    const p=emptyProject()
    p.clips=Array(99997).fill({start:0,length:1})
    expect(takeCapacity(p)).toBe(2)
    p.clips.length=99998
    expect(takeCapacity(p)).toBe(1)
    p.alternates=Array(4).fill({clips:Array(100000),automation:[]})
    expect(takeCapacity(p)).toBe(1)
    p.alternates.push(p.alternates[0]!)
    for(const mode of ['punch','linear','passes'] as const)
      expect(()=>capturePlan(p,mode,undefined,0,1)).toThrow(/channel/)
    p.clips=[]
    delete p.alternates
    expect(()=>capturePlan(p,'passes',{start:-1,end:1},0,1)).toThrow(/region/)
    expect(()=>capturePlan(p,'linear',undefined,0,1,0)).toThrow(/insert/)
    p.patterns=Array(1).fill({notes:Array(250000)})
    expect(takeCapacity(p)).toBe(0)
  })
  it('rejects malformed frame strides before slicing a recording',async()=>{
    const buffer=new CaptureBuffer(44100,2,24)
    buffer.append(new Float32Array(600),new Float32Array(600))
    const bytes=await new File([buffer.wave()],'x.wav').arrayBuffer()
    new DataView(bytes).setUint16(32,2,true)
    await expect(splitTake(new File([bytes],'bad.wav'),{mode:'punch',seconds:1})).rejects.toThrow(/length/)
  })
  it('derives boundaries from the original clock over 500 passes',()=>{
    const seconds=4*60/137
    const plan={mode:'passes' as const,seconds}
    const rate=44100
    const end=Math.round(seconds*rate*500)
    const rows=takeSlices(end+20,rate,plan)
    expect(rows).toHaveLength(500)
    expect(rows.at(-1)!.stop).toBe(end)
    expect(rows.every((r,i)=>r.complete&&(!i||r.first===rows[i-1]!.stop))).toBe(true)
    const first=rows[0]!.stop
    expect(takeSlices(first+8,rate,plan)).toHaveLength(1)
    expect(takeSlices(first+rate,rate,plan).at(-1)!.complete).toBe(false)
    expect(takeSlices(first*4,rate,{mode:'punch',seconds})).toEqual([rows[0]])
    expect(takeSlices(20,rate,{mode:'linear'})).toEqual([{first:0,stop:20,complete:true}])
    expect(()=>takeSlices(0,rate,plan)).toThrow(/empty/)
  })
  it.each([[1,24],[2,16],[2,24]] as const)('preserves PCM and pads odd WAV chunks at %i channels, %i bits',async(channels,bits)=>{
    const rate=48000,n=1201
    const capture=new CaptureBuffer(rate,channels,bits)
    const pcm=Float32Array.from({length:2*n+500},(_,i)=>.62*Math.sin(i*.115))
    capture.append(pcm,pcm.map(v=>-v))
    const file=new File([capture.wave()],'Guitar.wav')
    const original=new Uint8Array(await file.arrayBuffer())
    const split=await splitTake(file,{mode:'passes',seconds:n/rate})
    expect(split.map(r=>r.complete)).toEqual([true,true,false])
    expect(split[1]!.file.name).toBe('Guitar · Take 2.wav')
    let offset=44
    const stride=channels*bits/8
    for(const [i,{file}] of split.entries()){
      const view=new DataView(await file.arrayBuffer())
      const bytes=(i<2?n:500)*stride
      expect(view.getUint32(4,true)).toBe(file.size-8)
      expect(view.getUint32(40,true)).toBe(bytes)
      expect(file.size%2).toBe(0)
      expect(new Uint8Array(view.buffer,44,bytes)).toEqual(original.subarray(offset,offset+bytes))
      offset+=bytes
    }
    await expect(splitTake(new File(['bad'],'a.wav'),{mode:'punch',seconds:1})).rejects.toThrow(/header/)
  })
})
