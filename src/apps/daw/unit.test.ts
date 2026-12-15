// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { emptyProject, makeChannel } from './model'
import { stepNote } from './project'
import { pcm16 } from './audioPlan'
import { isStoredPatch, presetValues, readPreset, serializePreset } from './unitPresets'
import type { Unit } from './unit'
import { addUnitRender, fromSlider, programs, readValue, toSlider, unitNotes, unitRate, unitRequest, unitStats, type Parameter } from './unit'

function session() {
  const project=emptyProject()
  const channel=makeChannel('keys','Piano',1)
  const bass=makeChannel('bass','Bass',2)
  const pattern=project.patterns[0]!
  project.channels=[channel,bass]
  project.bpm=120
  project.swing=.5
  pattern.notes=[stepNote(channel.id,1,64,1,.5),stepNote(bass.id,4,45,2,1),
    stepNote(channel.id,15,72,4,.01),{...stepNote(channel.id,0,60),muted:true}]
  return {project,pattern,channel}
}

describe('Audio Unit bridge',()=>{
  it('packages sparse control values by plugin identity and class, excluding any project permissions',async()=>{
    const unit:Unit={name:'Instrument',id:'v3:'+'ab'.repeat(32),classIndex:2,format:'VST3',kind:'instrument',
      version:'1',v3:false,gm:false}
    const patch={name:'Warm',preset:3,params:[[2,48.2],[1,.3]] as [number,number][],state:'ac'.repeat(32)+':AQI=',
      midi:{channel:13,release:true,pressure:false,sendRange:true},fixedBlock:512}
    const file=await serializePreset(unit,patch).text()
    const copy=readPreset(unit,file)
    expect(copy).toEqual(patch)
    expect(presetValues(copy,[{id:2,name:'Tune',min:0,max:40,unit:'Hz',value:0,initial:0,integer:true,log:false}])).toEqual({2:40})
    expect(()=>readPreset({...unit,classIndex:1},file)).toThrow(/class/)
    expect(()=>readPreset({...unit,id:'cp:'+'ab'.repeat(32)},file)).toThrow(/matching/)
    for(const bad of [{params:[[0,1],[0,1]]},{params:[[4,NaN]]},{params:[{}]},{params:[[4,0,1]]},
      {state:'external'},{preset:256},{program:128},{fixedBlock:127},{midi:{channel:16}},{trust:true},{outputs:[]}])
      expect(isStoredPatch(unit,{...patch,...bad})).toBe(false)
  })
  it('passes the same channel and expression mapping to auditions and MIDI capture',()=>{
    const t=session()
    const options={channel:-1,release:true,pressure:true,sendRange:true}
    Object.assign(t.pattern.notes[0]!,{release:.7,modX:0,color:7})
    expect(unitNotes(t,'channel',unitRate,60,options)[0]?.slice(2)).toEqual([64,64,7,89,0])
    expect(unitNotes(t,'test',unitRate,60,{...options,channel:15})[0]?.slice(2)).toEqual([60,107,15,64,64])
  })
  it('sends JSON, a separator and unmodified binary audio',()=>{
    const audio=Uint8Array.of(82,73,70,70,0,0,255,8)
    const fields={op:'render',params:[[1,.1],[5,127]]}
    const data=unitRequest(fields,audio)
    const at=data.indexOf(0)
    expect(JSON.parse(new TextDecoder().decode(data.slice(0,at)))).toEqual(fields)
    expect(data.slice(at+1)).toEqual(audio)
    expect(()=>unitRequest('a'.repeat(1024*1024))).toThrow(/too large/)
  })

  it('applies swing, rounds MIDI velocity and ends held notes at the pattern boundary',()=>{
    const t=session()
    const frames=2*unitRate
    expect(unitNotes(t,'channel',frames,60)).toEqual([
      [Math.round(1.25*unitRate/8),Math.round(2.25*unitRate/8),64,64],
      [Math.round(15.25*unitRate/8),frames,72,1],
    ])
    expect(unitNotes(t,'pattern',frames,60)).toHaveLength(3)
    t.channel.muted=true
    expect(unitNotes(t,'pattern',frames,60)).toEqual([[22050,33075,45,127]])
    expect(unitNotes(t,'test',frames,54)).toEqual([[0,Math.round(.85*unitRate),54,107]])
  })

  it('limits dense MIDI requests before invoking the native process',()=>{
    const t=session()
    t.pattern.notes=Array.from({length:8193},(_,i)=>stepNote(t.channel.id,i/1000,60))
    expect(()=>unitNotes(t,'channel',unitRate*2,60)).toThrow(/8,192/)
  })

  it('maps logarithmic and integer plugin values to useful slider ranges',()=>{
    const p:Parameter={id:0,name:'Cutoff',unit:'Hz',min:10,max:1000,value:100,initial:100,integer:false,log:true}
    expect(toSlider(p,100)).toBeCloseTo(.5)
    expect(fromSlider(p,.5)).toBeCloseTo(100)
    const toggle={...p,min:0,max:1,choices:['Off','On'],integer:true,log:false}
    expect(fromSlider(toggle,.51)).toBe(1)
    expect(readValue(toggle,0)).toBe('Off')
    expect(programs).toHaveLength(128)
  })

  it('measures stereo peak levels and adds a playable sample without editing the source',async()=>{
    const {project,channel,pattern}=session()
    const left=new Float32Array(44100),right=new Float32Array(44100)
    right[53]=-1
    const stats=unitStats(await pcm16(left,right,unitRate).arrayBuffer())
    expect(stats.peak).toBe(1)
    expect(stats.peaks[0]).toBe(1)
    expect(stats.duration).toBe(1)
    addUnitRender(project,{sample:'data:audio/wav;base64,QQ==',duration:1,peaks:stats.peaks},'Rendered','sample','new')
    expect(project.channels.at(-1)).toMatchObject({id:'sample',voice:'sample',sampler:{mode:'stretch',sourceBpm:120}})
    expect(project.patterns.at(-1)).toMatchObject({id:'new',length:8,notes:[{channel:'sample',length:8}]})
    expect(channel.voice).toBe('keys')
    expect(pattern.notes).toHaveLength(4)
  })
})
