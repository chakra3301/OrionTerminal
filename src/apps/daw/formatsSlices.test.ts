import { describe, expect, it } from 'vitest'
import { exportFlp, exportFst, importSequence } from './formats'
import { emptyProject, makeChannel } from './model'
import { attachSliceAudio, cloneSlices, isSlicePatch, readSlices, resolveSlices, sliceCues, sliceVoice, waveRate, writeSlices } from './formatsSlices'
import { parseProject } from './persistence'
import { FlAutomation } from './formatsFlAutomation'
import { transfer } from './controllerBus'

const le=(n:number)=>[n&255,n>>>8&255,n>>>16&255,n>>>24]
const text=(s:string)=>[...new TextEncoder().encode(s)]
const chunk=(id:string,data:number[])=>[...text(id),...le(data.length),...data,...data.length%2?[0]:[]]
function loop() {
  const cue=(id:number,start:number)=>[...le(id),...le(start),...text('data'),...le(0),...le(0),...le(start)]
  const wave=[...text('WAVE'),...chunk('fmt ',[1,0,1,0,...le(8000),...le(16000),2,0,16,0]),
    ...chunk('data',Array(1600).fill(0)),...chunk('cue ',[...le(2),...cue(7,400),...cue(2,0)]),
    ...chunk('LIST',[...text('adtl'),...chunk('labl',[...le(7),...text('Part B\0')])])]
  return Uint8Array.from([...text('RIFF'),...le(wave.length),...wave])
}
function deck(embedded:boolean) {
  const path=text('../Hidden/loop.wav')
  const bytes=embedded?loop():[]
  const input=Uint8Array.from([...le(6),...Array(91).fill(0),+!embedded,path.length,...path,...le(bytes.length),...bytes])
  return readSlices('Slicex',input)!
}
describe('Sliced loops',()=>{
  it('converts a first-deck XY pitch link without taking over an occupied wheel',()=>{
    const p=emptyProject(),c=makeChannel('sample','Deck',1)
    c.slices=deck(true).patch
    p.channels.push(c)
    p.inserts[1]!.effects[5]={type:'xyctrl',amount:.5,mix:1,enabled:true}
    const links=new FlAutomation(),d=new DataView(new ArrayBuffer(20))
    d.setUint16(0,0x8000,true)
    d.setUint16(2,0x2045,true)
    d.setUint16(8,0x8005,true)
    links.link(d)
    links.connect(p,new Set(),new Map([[0,{channel:c}]]))
    const dial=p.controllers![0]!
    expect(dial).toMatchObject({target:'ch:'+c.id+':bend',source:1,slot:5,output:'x'})
    expect([0,.5,1].map(transfer(dial))).toEqual([.375,.5,.625])
    const q=importSequence(exportFlp(p),'deck.flp').project
    expect(q.controllers?.[0]?.mapping).toBe(dial.mapping)
    d.setUint16(8,4,true)
    d.setUint16(0,0x8001,true)
    links.link(d)
    links.connect(p,new Set(),new Map([[0,{channel:c}]]))
    expect(p.controllers).toHaveLength(1)
    expect(p.controllers![0]!.output).toBe('y')
  })
  it('maps RIFF cue IDs to sorted source frames, respecting original rate and reverse',()=>{
    const {patch,wave,file,duration}=deck(true)
    expect(file).toBe('loop.wav')
    expect(waveRate(wave!)).toBe(8000)
    expect(duration).toBe(.1)
    expect(patch.regions).toEqual([
      {name:'',start:0,key:60,reverse:false},
      {name:'Part B',start:400,key:61,reverse:false},
    ])
    const c=makeChannel('sample','Loop',1)
    c.slices=cloneSlices(patch)
    c.slices.regions[1]!.reverse=true
    attachSliceAudio(c,wave!,duration!)
    expect(sliceVoice(c,61,.1)).toMatchObject({sampleStart:.5,sampleEnd:1,reverse:true})
    expect(sliceVoice(c,60,.1)).toMatchObject({sampleStart:0,sampleEnd:.5,reverse:false})
    expect(sliceVoice(c,59,.1)).toBeUndefined()
    c.slices.toEnd=true
    expect(sliceVoice(c,60,.1)?.sampleEnd).toBe(1)
    expect(patch.regions[1]!.reverse).toBe(false)
  })
  it('defers external marker extraction until relink and exports a Fruity Slicer preset with explicit keys',()=>{
    const {patch,file}=deck(false)
    expect(patch.regions).toEqual([])
    const p=emptyProject()
    const c=makeChannel('sample','Loop',1)
    p.channels.push(c)
    c.slices=patch
    c.source=file
    resolveSlices(c,sliceCues(loop()))
    patch.regions[1]!.key=88
    patch.regions[1]!.reverse=true
    patch.regions[1]!.name='Tête'
    patch.fit=2
    patch.tune=-3
    patch.fadeIn=32
    patch.fadeOut=4
    for(const b of [exportFlp(p),exportFst(p,c.id)]) {
      const back=parseProject(importSequence(b,'example').project)
      expect(back.channels[0]).toMatchObject({source:'loop.wav',voice:'sample',slices:{
        plugin:'Fruity Slicer',regions:patch.regions,fit:2,tune:-3,fadeIn:32,fadeOut:4,rate:8000,
      }})
    }
  })
  it('rejects oversized or malformed marker tables and descending boundaries',()=>{
    const {patch}=deck(true)
    const b=writeSlices(patch,'x')
    const view=new DataView(b.buffer)
    view.setUint32(34,0xffff_ffff,true)
    expect(readSlices('Fruity Slicer',b)).toBeUndefined()
    const wav=loop()
    const cue=new TextDecoder().decode(wav).indexOf('cue ')
    new DataView(wav.buffer).setUint32(cue+8,100000,true)
    expect(sliceCues(wav)).toBeUndefined()
    patch.regions.reverse()
    expect(isSlicePatch(patch)).toBe(false)
    expect(()=>writeSlices(patch,'loop.wav')).toThrow()
  })
})
