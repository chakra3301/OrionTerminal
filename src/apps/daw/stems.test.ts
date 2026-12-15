// @vitest-environment node
import {describe,expect,it} from 'vitest'
import {emptyProject} from './model'
import {addChannel,stepNote} from './project'
import {branch,emptyRack} from './routingLayers'
import {addSidechain} from './audioRouting'
import {mixerTracks,stemBatchSize,stemName} from './stems'
import {renderAudio,renderDefaults,renderSize} from './bounce'

const score=()=>{
  const p=emptyProject()
  const src=addChannel(p,'sine','Key')
  const voice=addChannel(p,'sine','String')
  const layer=addChannel(p,'sine','Layer')
  const a=p.patterns[0]!
  a.notes=[stepNote(src.id,0,57,1),stepNote(layer.id,2,69,2)]
  p.layers=[{...emptyRack(layer.id),thru:false,branches:[branch(voice.id)]}]
  p.clips=[{id:'clip',track:0,start:0,pattern:a.id,length:16}]
  addSidechain(p.inserts,1,2,0)
  p.inserts[2]!.sends=[{insert:4,amount:.7}]
  p.inserts[4]!.route=8
  return {p,src,voice,layer,a}
}
describe('Split mixer tracks',()=>{
  it('taps the active inserts, layer destinations, returns and master once',()=>{
    const {p,layer,a}=score()
    expect(mixerTracks(p,'song',a.id)).toEqual([0,1,2,4,8])
    expect(mixerTracks(p,'pattern',a.id,{start:0,end:2})).toEqual([0,1])
    expect(mixerTracks(p,'song',a.id,{start:3,end:4})).toEqual([0,2,4,8])
    expect(mixerTracks(p,'pattern',a.id,{start:5,end:8})).toEqual([])
    layer.solo=true
    expect(mixerTracks(p,'pattern',a.id)).toEqual([0,2,4,8])
    p.inserts[4]!.muted=true
    expect(mixerTracks(p,'pattern',a.id)).toEqual([0,2])
    p.mutedTracks=[0]
    expect(mixerTracks(p,'song',a.id)).toEqual([])
  })
  it('preserves detector signals before send gain and excludes silent returns',()=>{
    const {p,a}=score()
    p.inserts[2]!.sends![0]!.amount=0
    expect(mixerTracks(p,'pattern',a.id)).toEqual([0,1,2])
    p.inserts[2]!.solo=true
    expect(mixerTracks(p,'pattern',a.id)).toEqual([0,1,2])
    p.inserts[1]!.muted=true
    expect(mixerTracks(p,'pattern',a.id)).toEqual([0,2])
    p.inserts[0]!.muted=true
    expect(mixerTracks(p,'pattern',a.id)).toEqual([2])
  })
  it('rejects empty/cancelled and oversized exports before allocating an audio graph',async()=>{
    const {p,a}=score()
    const job=new AbortController(),settings={...renderDefaults,split:true}
    const run=()=>renderAudio(p,'song',a.id,undefined,settings,job.signal,()=>{})
    p.clips[0]!.length=4000
    await expect(run()).rejects.toThrow(/256 MiB/)
    p.clips=[]
    await expect(run()).rejects.toThrow(/No active/)
    job.abort()
    await expect(run()).rejects.toMatchObject({name:'AbortError'})
  })
  it('bounds batch size and names, including path separators and non-ASCII characters',()=>{
    const {p}=score()
    p.inserts[2]!.name='/../../Bäck\\Beat'
    expect(stemName(p,2,'wav')).toBe('002 _.._.._Bäck_Beat.wav')
    expect(stemBatchSize(48000)).toBe(8)
    expect(stemBatchSize(48000*500)).toBe(1)
    expect(renderSize(1,{...renderDefaults,channels:1,rate:44101})).toBe(44101*3+45)
  })
})
