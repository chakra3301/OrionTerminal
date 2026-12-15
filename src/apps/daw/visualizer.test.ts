import { describe, expect, it } from 'vitest'
import { cloneEffect, isValidEffect } from './fx'
import { exportFlp, importSequence, openFlSource, exportFlEdits } from './formats'
import { readVisual, splitVisualList, writeVisual } from './formatsVisualizer'
import { emptyProject, makeChannel, type Effect } from './model'
import { stepNote } from './project'
import { changeMixer, fxTarget, targetValue } from './automation'
import { parseProject } from './persistence'
import { visualTimeline } from './visualTimeline'
import { makeVisual, visualLayer, visualApps, visualDimensions, vizKey, vizParameter, vizLetter, vizLayer, vizEnable, visualAvailable } from './visualizer'
import { VisualMeter } from './visualSound'
import { videoFile, type Movie } from './videoFile'

function visual():Effect{
  return {type:'visualizer',visual:makeVisual(),enabled:true,mix:1,amount:.5}
}
const sample=()=>{
  const p=emptyProject(),c=makeChannel('osc3','Tone',1)
  p.channels.push(c)
  p.patterns[0]!.notes=[stepNote(c.id,0,60,4,.8)]
  p.clips.push({id:'clip',track:0,start:0,length:16,pattern:p.patterns[0]!.id})
  p.inserts[0]!.effects[1]=visual()
  return p
}
const buffer=(s:string)=>{
  const data=new TextEncoder().encode(s),v=new DataView(new ArrayBuffer(data.length+4))
  v.setUint32(0,data.length,true)
  new Uint8Array(v.buffer,4).set(data)
  return v
}
describe('Visual layers',()=>{
  it('keeps the maximum layer ID, corner controls and enabling signals separate',()=>{
    const fx=visual()
    fx.visual!.layers.push({...visualLayer(99,visualApps[4]!),values:Array(36).fill(.36)})
    expect(vizLayer(vizParameter(99,35))).toBe(99)
    expect(vizLetter(0)).toBe('A')
    expect(vizLetter(26)).toBe('AA')
    expect(visualAvailable(fx,vizKey(vizEnable(99)))).toBe(true)
    expect(visualAvailable(fx,vizKey(vizParameter(99,35)))).toBe(true)
    expect(visualAvailable(fx,vizKey(vizParameter(99,36)))).toBe(false)
    expect(visualAvailable(fx,vizKey(vizParameter(96,0)))).toBe(false)
    expect(visualAvailable(fx,'v4')).toBe(false)
    const copy=cloneEffect(fx)
    copy.visual!.layers[0]!.values[1]=.444
    expect(fx.visual!.layers[0]!.values[1]).toBe(0)
    expect(isValidEffect(copy)).toBe(true)
  })
  it('preserves undisplayed sections, comma strings, raw file references and float values',()=>{
    const v=buffer('\uFEFF[General]\r\nLayerCount=1\r\nLayerOrder=8\r\n[AppSet8]\r\nApp=Peak Effects\\Linear\r\nFParamValues=0,0.611,0.03401,17\r\nKeepMe=yes\r\n[UserContent]\r\nText="A,B","a""b"\r\nImages="C:\\video\\t 1.mp4"\r\n')
    const fx=readVisual(v)!
    expect(fx.visual!.text).toEqual(['A,B','a"b'])
    expect(fx.visual!.media).toEqual([{name:'t 1.mp4'}])
    expect(writeVisual(fx)).toEqual(new Uint8Array(v.buffer))
    fx.params={[vizKey(vizParameter(8,1))]:.626}
    const next=writeVisual(fx),text=new TextDecoder().decode(next.subarray(4))
    expect(text).toContain('KeepMe=yes')
    expect(text).toContain('C:\\video\\t 1.mp4')
    expect(readVisual(new DataView(next.buffer))!.visual!.layers[0]!.values).toEqual([0,.626,.03401,17])
    expect(splitVisualList('A,,"B, C"')).toEqual(['A','','B, C'])
  })
  it('rejects invalid layer addresses, executable embeds, bad lengths and duplicate layers',()=>{
    expect(readVisual(buffer('[General]\nLayerCount=1\nLayerOrder=100\n[AppSet100]\n'))).toBeUndefined()
    const b=buffer('[General]\nLayerCount=0\n')
    b.setUint32(0,0,true)
    expect(readVisual(b)).toBeUndefined()
    const f=visual()
    f.visual!.media.push({name:'svg',data:'data:image/svg+xml;base64,WA=='})
    expect(isValidEffect(f)).toBe(false)
    f.visual!.media=[]
    f.visual!.layers.push(f.visual!.layers[0]!)
    expect(isValidEffect(f)).toBe(false)
    expect(()=>writeVisual(f)).toThrow()
  })
  it('shares source and exchange state while keeping IDs stable after changing order',()=>{
    const p=sample(),fx=p.inserts[0]!.effects[1]!
    const k=vizKey(vizParameter(1,3))
    const target={insert:0,target:fxTarget(1,'visualizer',k)}
    changeMixer(p,target,.326)
    fx.visual!.layers.reverse()
    p.automation.push({id:'color',...target,points:[{step:0,value:.25},{step:8,value:.75}]})
    expect(targetValue(p,target)).toBeCloseTo(.326)
    const {project,source}=openFlSource(exportFlp(p),'visual.flp')
    const f=project.inserts[0]!.effects[1]!
    expect(project.automation[0]?.target).toBe(target.target)
    expect(f.visual!.layers.map(l=>l.id)).toEqual([4,3,2,1,0])
    expect(targetValue(project,target)).toBeCloseTo(.326)
    f.visual!.text.push('A new line','🎹 ♯')
    changeMixer(project,target,.84)
    changeMixer(project,{insert:0,target:fxTarget(1,'visualizer','v0')},.4)
    const round=parseProject(importSequence(exportFlEdits(source,project),'edited.flp').project)
    expect(targetValue(round,target)).toBeCloseTo(.84)
    expect(round.inserts[0]!.effects[1]!.visual!.text).toEqual(f.visual!.text)
    expect(round.inserts[0]!.effects[1]!.params?.v0).toBeCloseTo(.4)
  })
  it('reads automation from the active pattern or song and applies controller links last',()=>{
    const p=sample(),fx=p.inserts[0]!.effects[1]!
    const tag=vizParameter(1,0)
    const target=fxTarget(1,'visualizer',vizKey(tag))
    p.automation=[{id:'c',insert:0,target,points:[{step:0,value:.1},{step:8,value:.9}]}]
    const line=visualTimeline(fx,0,1,p)
    expect(line.sample(line.time(4)).params[tag]).toBeCloseTo(.5)
    const pat=p.patterns[0]!
    const isolated=visualTimeline(fx,0,1,p,'pattern',pat.id)
    expect(isolated.sample(0).params[tag]).toBe(.36)
    pat.events=[{id:'c',insert:0,target,points:[{step:0,value:.745}]}]
    p.controllers=[{insert:0,target,source:2,slot:1,output:'peak'}]
    const mode=visualTimeline(fx,0,1,p,'pattern',pat.id)
    expect(mode.sample(0).params[tag]).toBe(.745)
    expect(mode.sample(0,()=>.235).params[tag]).toBeCloseTo(.235)
  })
  it('accepts a portrait canvas and stays within the export bound',()=>{
    expect(visualDimensions({...makeVisual(),aspect:'9:16',width:1080})).toEqual({width:1080,height:1920})
    expect(visualDimensions({...makeVisual(),width:7680})).toEqual({width:1920,height:1080})
  })
  it('detects bass in antiphase stereo without phantom activity in silence',()=>{
    const meter=new VisualMeter(),left=new Float32Array(4096),right=left.slice()
    const data={left,right,rate:48000}
    expect(meter.read(data,2048,0).bass).toBe(0)
    for(let i=0;i<4096;i++){left[i]=Math.sin(2*Math.PI*93.75*i/48000)*.55;right[i]=-left[i]!}
    const state=meter.read(data,2048,.01)
    expect(state.bass).toBeGreaterThan(.5)
    expect(state.high).toBeLessThan(.001)
    expect(state.wave.every(x=>x===0)).toBe(true)
    left.fill(0);right.fill(0)
    expect(meter.read(data,2048,0).peak).toBe(0)
  })
})
describe('MP4 sample tables',()=>{
  it('maps every video and audio sample to its bytes after the movie header and edit list',async()=>{
    const packet=(n:number)=>({timestamp:n,key:true,data:new Uint8Array([n+1,n+8])})
    const m:Movie={width:320,height:240,bitrate:192000,video:[packet(0),packet(10000)],audio:[packet(1),packet(2)],
      frames:960,priming:1024,avc:new Uint8Array([1,66,0,31])}
    const bytes=new Uint8Array(await new Promise<ArrayBuffer>((resolve,reject)=>{
      const reader=new FileReader()
      reader.onerror=reject
      reader.onload=()=>resolve(reader.result as ArrayBuffer)
      reader.readAsArrayBuffer(videoFile(m))
    }))
    const dv=new DataView(bytes.buffer)
    const text=new TextDecoder('latin1').decode(bytes)
    expect(text.slice(4,12)).toBe('ftypisom')
    expect(text.indexOf('moov')).toBeLessThan(text.indexOf('mdat'))
    expect(dv.getUint32(text.indexOf('elst')+16)).toBe(1024)
    for(const [i,samples] of [m.video,m.audio].entries()){
      const table=i===0?text.indexOf('stco'):text.lastIndexOf('stco')
      for(const [j,p] of samples.entries()){
        const address=dv.getUint32(table+12+j*4)
        expect(bytes.slice(address,address+2)).toEqual(p.data)
      }
    }
    expect(()=>videoFile({...m,audio:[]})).toThrow()
    expect(()=>videoFile({...m,video:[packet(0),packet(0)]})).toThrow()
  })
})
