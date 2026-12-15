import { describe, expect, it } from 'vitest'
import { exportFlp, exportFsc, exportFst, exportMidi, importSequence } from './formats'
import { defaultFlex } from './flex'
import { cloneOsc3, defaultOsc3 } from './synth'
import { emptyProject, makeChannel, makePattern, uid } from './model'
import { compileScore, valueAt } from './audioPlan'
import { projectedPoints } from './automation'
import { readDx10 } from './formatsDx10'
import { isFmSettings } from './fm'
import { readMini, writeMini } from './formatsMini'

const le = (n: number) => [n & 255, n >>> 8 & 255, n >>> 16 & 255, n >>> 24]
const utf16 = (text: string) => [...text + '\0'].flatMap(c => [c.charCodeAt(0), 0])
function fl(version: string, data: number[], mode = 0) {
  const encoded = [...new TextEncoder().encode(version),0]
  const events = [199,encoded.length,...encoded,...data]
  return Uint8Array.from([70,76,104,100,6,0,0,0, mode,0,1,0,96,0, 70,76,100,116, ...le(events.length), ...events])
}
const note = [12,0,0,0,0,64,0,0,48,0,0,0,67,0,0,0,120,0,64,0,32,96,128,128]
const midi = (events: number[]) => Uint8Array.from([
  77,84,104,100, 0,0,0,6, 0,0,0,1,0,96, 77,84,114,107, ...le(events.length).reverse(), ...events,
])

function score() {
  const p = emptyProject()
  p.name = 'Étoiles'
  p.bpm = 118.25
  p.swing = 0.25
  const a = makeChannel('keys', 'Clavier', 2)
  const b = makeChannel('kick', 'Kick', 1)
  p.channels.push(a,b)
  const pat = p.patterns[0]!
  pat.notes = [
    {id: uid(), channel: a.id, start: 1, pitch: 67, velocity: .75, length: 2, pan: -.5},
    {id: uid(), channel: b.id, start: 0, pitch: 60, velocity: .875, length: 1},
  ]
  p.patterns.push(makePattern(2, 32))
  p.clips.push({id: uid(), start: 4, length: 20, offset: 2, pattern: pat.id, track: 3})
  return p
}

describe('FL Studio project and score import', () => {
  it('keeps held pattern events in source time, independent of Playlist trims and repeats',()=>{
    const controls=[48,0,3200, 96,0,6400, 120,0,6400, 0,0x40000005,120000, 48,0x40000005,240000]
    const row=[0,80,1,80,...le(576),243,1,...Array(10).fill(0),...le(72),...le(648)]
    const data=fl('20.9.0',[
      65,1,0,223,60,...controls.flatMap(le),224,24,...note,64,0,0,21,0,
      99,0,0,233,32,...le(0),...row,
    ])
    const {project}=importSequence(data,'events.flp')
    expect(project.automation).toEqual([])
    const events=project.patterns[0]!.events!
    const lane=events[0]!
    expect(lane.target).toBe('ch:'+project.channels[0]!.id+':volume')
    expect(lane.points).toEqual([{step:2,value:.2,shape:'hold'},{step:4,value:.4,shape:'hold'},{step:5,value:.4,shape:'hold'}])
    expect(lane.clips).toBeUndefined()
    expect(events[1]).toMatchObject({target:'tempo',insert:0,points:[
      {step:0,value:110/512,shape:'hold'},{step:2,value:230/512,shape:'hold'},
    ]})
    const back=importSequence(exportFlp(project),'round.flp').project
    expect(back.automation).toEqual([])
    expect(back.clips[0]).toMatchObject({offset:3,length:24})
    const restored=back.patterns[0]!.events!
    expect(restored.find(a=>a.target==='tempo')?.points).toEqual(events[1]!.points)
    expect(restored.find(a=>a.target.endsWith(':volume'))?.points).toEqual(lane.points)
    expect(()=>importSequence(fl('20.9.0',[223,1,0]),'bad.flp')).toThrow(/control/)
  })
  it('keeps pattern controllers independent of song automation, including endpoints, curves, pitch and mixer addresses',()=>{
    const p=score(),pat=p.patterns[0]!
    const c=makeChannel('flex','Pad',1)
    c.flex=defaultFlex()
    p.channels.push(c)
    p.ppq=96
    p.inserts[1]!.effects[0]={type:'balance',amount:.5,mix:1,enabled:true}
    p.automation=[{id:'song',insert:1,target:'pan',points:[{step:0,value:.5}]}]
    const hold=[{step:1,value:.25,shape:'hold' as const},{step:pat.length,value:.75,shape:'hold' as const}]
    pat.events=[
      {id:'e0',insert:1,target:'pan',points:hold},
      {id:'e1',insert:1,target:'fx:0:balance:volume',points:hold},
      {id:'e2',insert:1,target:'eq:1:gain',points:hold},
      {id:'e3',insert:1,target:`ch:${c.id}:flex36`,points:hold},
      {id:'e4',insert:1,target:`ch:${c.id}:flex39`,points:hold},
      {id:'e5',insert:1,target:`ch:${c.id}:bend`,points:hold},
      {id:'e6',insert:0,target:'masterPitch',points:[{step:2,value:0},{step:3,value:1}]},
    ]
    const back=importSequence(exportFlp(p),'pattern.flp').project
    expect(back.automation).toHaveLength(1)
    const events=back.patterns[0]!.events!
    expect(events).toHaveLength(7)
    for(const event of events) {
      if(event.target==='masterPitch') {
        expect(event.points).toHaveLength(25)
        expect(event.points[12]).toEqual({step:2.5,value:.5,shape:'hold'})
      } else expect(event.points).toEqual(hold)
    }
  })
  it('round trips exactly 43 normalized MiniSynth parameters and rejects nonfinite or truncated data',()=>{
    const p=emptyProject()
    const c=makeChannel('mini','Lead',1)
    c.mini=Array.from({length:43},(_,i)=>i/64)
    p.channels.push(c)
    for(const file of [exportFlp(p),exportFst(p,c.id)]){
      const {project}=importSequence(file,'test')
      expect(project.channels[0]).toMatchObject({voice:'mini',mini:c.mini,source:'MiniSynth'})
    }
    const data=writeMini(c.mini)
    expect(readMini(new DataView(data.buffer,0,data.length-1))).toBeUndefined()
    const bad=new DataView(data.buffer)
    bad.setFloat32(42,NaN,true)
    expect(readMini(bad)).toBeUndefined()
  })
  it('converts both DX10 revisions to editable FM operators, rejecting corrupt state',()=>{
    const name=utf16('Fruity DX10')
    const state=[1,0,65536,32768,32768,32768,65536,16384,32768,32768,32768,0,0,0,0,
      16384,0,32768,32768,0,0,0,-1].flatMap(le)
    const p=importSequence(fl('11.5.13',[201,name.length,...name,213,state.length,...state],48),'FM.fst').project
    const c=p.channels[0]!
    expect(c).toMatchObject({source:'Fruity DX10',voice:'fm',attack:0,tune:-12})
    expect(isFmSettings(c.fm)).toBe(true)
    expect(c.fm!.operators.slice(0,3)).toMatchObject([{sustain:1},{ratio:5.125},{ratio:1}])
    const bytes=new Uint8Array(460)
    bytes.set(state)
    const data=new DataView(bytes.buffer)
    expect(readDx10(data)).toBeUndefined()
    data.setInt32(0,2,true)
    expect(readDx10(data)?.fm).toEqual(c.fm)
    data.setInt32(4,-1,true)
    expect(readDx10(data)).toBeUndefined()
  })
  it('reads an extended event, merges repeated pattern IDs and uses PPQ timing', () => {
    const bytes = fl('26.1.0', [
      172,1,1,0,192,4, 0,0,5,0, 156,...le(135250),
      65,7,0, 224,24,...note, 64,0,0, 21,2, 201,8,...utf16('DX7'),
      65,7,0,193,8,...utf16('Pad'),
    ])
    const {project, warnings} = importSequence(bytes, 'title.flp')
    expect(project.bpm).toBe(135.25)
    expect(project.patterns).toHaveLength(1)
    expect(project.patterns[0]).toMatchObject({name: 'Pad', notes: [
      {start: .5, length: 2, velocity: .75, pan: -.5, channel: project.channels[0]!.id, pitch: 67},
    ]})
    expect(project.channels[0]?.source).toBe('DX7')
    expect(warnings.join(' ')).toContain('substitute')
  })
  it('reads legacy 20-byte notes and turns zero-length steps into single triggers', () => {
    const old = [...note.slice(0,8),0,0,0,0,72,120,64,0,64,100,128,128]
    const {project} = importSequence(fl('4.5.2',[65,0,0,224,20,...old],16), 'Legacy.fsc')
    expect(project.patterns[0]!.notes[0]).toMatchObject({pitch: 72, pan: 0, velocity: 100/128, length: 1})
  })
  it('imports supported 3x Osc channel settings from an FST and an FLP', () => {
    const name = utf16('3x Osc')
    const dials = [-32,2,-12,-5,32,4,64, 0,1,0,0,0,0,32, 32,0,12,0,0,0,16]
    const state = [...le(12), ...dials.flatMap(le), 1,0,0,1]
    const plugin = [201,name.length,...name,213,state.length,...state]
    for (const data of [fl('20.9.0',plugin,32), fl('20.9.0',[64,0,0,21,2,...plugin])]) {
      const {project} = importSequence(data,'oscillator')
      expect(project.channels[0]).toMatchObject({voice:'osc3', source:'3x Osc',attack:0,release:.01,cutoff:20000,osc3:{
        am:true, phaseRandom:.25, oscillators:[
          {wave:'Square', pan:-.5, coarse:-12, fine:-5, phase:90, detune:4, invert:true, level:.5},
          {wave:'Triangle', level:.5}, {wave:'Sine', level:.25},
        ],
      }})
    }
    expect(() => importSequence(fl('20.9.0',[201,8,...utf16('DX7')],32),'other.fst')).toThrow(/3x Osc/)
  })
  it('reads named Playlist lanes, insert trim, pan and explicit sends', () => {
    const parameter = (address:number,value:number) => [0,0,0,0,...le(address),...le(value)]
    const levels = [
      ...parameter(0x20001fc0,12800), ...parameter(0x20401fc0,6400),
      ...parameter(0x20401fc1,-3200), ...parameter(0x20401f40,3200), ...parameter(0x20401f42,12800),
    ]
    const {project} = importSequence(fl('20.9.0',[
      64,0,0,22,1,99,0,0,233,0,
      238,13,...le(4),...le(0x332211),0,0,0,0,0,239,8,...utf16('Vox'),
      236,0,204,8,...utf16('Wet'),236,0,235,3,1,0,1,236,0,235,1,1,236,0,
      225,levels.length,...levels,
    ]),'x.flp')
    expect(project.mutedTracks).toContain(3)
    expect(project.tracks?.[3]).toEqual({name:'Vox',color:'#112233'})
    expect(project.inserts[1]).toMatchObject({
      name:'Wet', volume:.5, pan:-.5, route:2, sends:[{insert:0,amount:.25}],
    })
    expect(project.inserts[2]?.route).toBe(0)
  })
  it('reads legacy oscillator tuning from 2.5.4 presets only', () => {
    const name = utf16('3x Osc').filter((_,i) => i%2===0)
    const state = [0,-3,4,32, 1,-8,16,0, 2,12,-7].flatMap(le)
    const events = [201,name.length,...name,213,state.length,...state]
    const {project} = importSequence(fl('2.5.4',events,48),'early.fst')
    expect(project.channels[0]?.osc3?.oscillators).toMatchObject([
      {coarse:-3, fine:4, level:.75}, {coarse:-8, fine:16, level:.25}, {coarse:12, fine:-7, level:0},
    ])
    expect(() => importSequence(fl('2.5.4',events),'early.flp')).toThrow(/version/)
  })
  it.each([[32,0,'20.9.0'],[60,0,'21.1.0'],[80,2,'25.1.0']] as const)(
    'loads %i-byte Playlist items, reversed tracks, offsets and mute flags', (width, flags, version) => {
      const item = [...le(96),0,80,1,80,...le(384),243,1,0,0,120,0,64,32,64,100,128,128,...le(48),...le(432)]
      const {project} = importSequence(fl(version,[
        169,...le(flags), 65,1,0,224,24,...note, 64,0,0,21,2,99,0,0,233,width,
        ...item,...Array(width-32).fill(0),
      ]),'pattern.flp')
      expect(project.clips[0]).toMatchObject({start: 4, length: 16, offset: 2, muted: true, track: 0, pattern: project.patterns[0]!.id})
    })
  it('retains sample basenames only and represents audio clips with editable trigger notes', () => {
    const path = utf16('Z:\\Library\\Drums\\My Kick.wav')
    const item = [...le(0),0,80,0,0,...le(384),241,1,...Array(18).fill(0)]
    const {project, warnings} = importSequence(fl('20.9.0',[
      64,0,0,21,4,196,path.length,...path,99,0,0,233,32,...item,
    ]),'audio.flp')
    expect(project.channels[0]).toMatchObject({voice: 'kick', source: 'My Kick.wav'})
    expect(project.clips[0]).toMatchObject({start: 0, length: 16, track: 2})
    expect(project.patterns[0]?.notes[0]).toMatchObject({channel: project.channels[0]!.id, pitch: 60})
    expect(warnings.join(' ')).toContain('Relink')
  })
  it('retains empty pattern blocks in Playlist templates', () => {
    const item = [0,80,7,80,...le(384),243,1,...Array(18).fill(0)]
    const {project} = importSequence(fl('20.9.0',[
      99,0,0,233,64,...le(0),...item,...le(384),...item,
    ]),'template.flp')
    expect(project.patterns).toHaveLength(1)
    expect(project.patterns[0]).toMatchObject({name:'Pattern 7',notes:[]})
    expect(project.clips.map(c => c.pattern)).toEqual(Array(2).fill(project.patterns[0]!.id))
  })
  it('imports source trim, reversal, normalization and channel pitch into an offset audio trigger', () => {
    const params = new Uint8Array(144)
    const view = new DataView(params.buffer)
    params[80] = 1
    view.setFloat64(128,.25,true)
    view.setFloat64(136,.5,true)
    const {project} = importSequence(fl('20.9.0',[
      156,...le(120000),64,0,0,21,4,70,2,0,135,...le(54),215,144,1,...params,
      219,12,...le(6400),...le(12800),...le(600),
      99,0,0,233,32,...le(0),0,80,0,0,...le(384),243,1,...Array(10).fill(0),...le(0x447a0000),...le(0),
    ]),'slice.flp')
    expect(project.channels[0]).toMatchObject({sampleStart:.25,sampleEnd:.625,sampler:{root:54},tune:6,reverse:true,normalize:true})
    expect(project.clips[0]).toMatchObject({offset:4,length:16})
    expect(project.patterns[0]!.notes[0]).toMatchObject({start:0,length:20})
  })
  it('maps enabled volume envelopes and resolves editable layer triggers to playable child notes', () => {
    const envelope = [0,-1,100,65536,0,0,128,100].flatMap(le)
    const {project} = importSequence(fl('20.9.0',[
      65,1,0,224,24,...note,64,0,0,21,3,94,1,0,94,2,0,
      64,1,0,21,0,218,0,218,32,...envelope,64,2,0,21,0,
    ]),'layer.flp')
    const parent=project.patterns[0]!
    expect(parent.notes.map(n=>n.channel)).toEqual([project.channels[0]!.id])
    const hits=compileScore(project,'pattern',parent.id).patterns.get(parent.id)!.entries
    expect(hits.map(e=>e.note.channel)).toEqual(project.channels.slice(1).map(c=>c.id))
    // The native knob reaches 64 seconds, above Orion's 30-second limit.
    expect(project.channels[1]).toMatchObject({attack:30,release:0})
  })
  it('preserves rack cut groups and maps drum plugin pitches to pad voices at their natural rates',()=>{
    const kick=note.slice(), snare=note.slice()
    kick[12]=36
    snare[12]=38
    const {project}=importSequence(fl('20.9.0',[
      65,1,0,224,48,...kick,...snare,64,0,0,21,2,201,8,...utf16('FPC'),132,...le(0x00030002),
    ]),'pad.flp')
    expect(project.channels).toMatchObject([{voice:'sample',sampler:{cut:2,cutBy:3}}])
    expect(project.channels[0]!.drum!.pads.slice(0,2)).toMatchObject([
      {pitch:36,layers:[{voice:'kick'}]}, {pitch:38,layers:[{voice:'snare'}]},
    ])
    expect(project.patterns[0]!.notes.map(n=>n.pitch)).toEqual([36,38])
  })
  it('reads clip gain, fade times and tempo-linked audio source offsets',()=>{
    const params=new Uint8Array(112)
    params[108]=5
    const {project}=importSequence(fl('21.0.0',[
      156,...le(120000),64,0,0,21,4,215,112,...params,
      99,0,0,233,60,...le(0),0,80,0,0,...le(384),243,1,...Array(10).fill(0),
      ...le(0x447a0000),...le(0x44fa0000),0,0,0,0,
      ...le(0x42fa0000),...le(0),...le(0x437a0000),...le(0),...le(0x3f000000),...le(0),
    ]),'beat.flp')
    expect(project.channels[0]!.sampler).toMatchObject({mode:'stretch',time:2,sourceBpm:120})
    expect(project.clips[0]).toMatchObject({start:0,offset:16,fadeIn:1,fadeOut:2,gain:.5})
  })
  it('resolves mixer automation by address, with curve shapes, clip offsets, hold and muted placements', () => {
    const envelope = new Uint8Array(21+24*3)
    const data = new DataView(envelope.buffer)
    data.setUint32(9,4,true)
    data.setUint32(13,3,true)
    data.setUint32(17,3,true)
    data.setFloat64(45,2,true)
    data.setFloat64(53,1,true)
    data.setFloat32(61,.25,true)
    data.setFloat64(69,1,true)
    data.setUint8(89,2)
    const clip = [0,80,1,0,...le(192),243,1,...Array(10).fill(0),...le(0x3f800000),...le(0x40400000)]
    const link = (id:number) => [227,12,...le(65536),...le(0),...le(0x70800000+id)]
    const {project} = importSequence(fl('25.0.0',[
      ...link(0x1fc0), ...link(0x1fc1),
      216,12,...le(0),...le(0x70801fc0),...le(4000),
      64,0,0,21,0,64,1,0,21,5,219,8,...le(3200),...le(9600),234,envelope.length,...envelope,
      99,0,0,233,120,...le(96),...clip,...Array(28).fill(0),
      ...le(384),...clip.slice(0,15),32,...clip.slice(16),...Array(28).fill(0),
    ]),'automation.flp')
    expect(project.automation.map(a => [a.insert,a.target])).toEqual([[2,'volume'],[2,'pan']])
    expect(project.automation[0]!.clips).toMatchObject([
      {track:0,start:4,offset:4,length:8,muted:false},{track:0,start:16,offset:4,length:8,muted:true},
    ])
    const points = projectedPoints(project,project.automation[0]!)
    expect(valueAt(points,1)).toBe(.25)
    expect(valueAt(points,4)).toBeGreaterThan(.5)
    expect(valueAt(points,11)).toBe(.75)
    expect(valueAt(points,12)).toBe(.25)
    expect(points.at(-1)?.step).toBe(12)
    expect(project.channels).toHaveLength(1)
  })
  it('rejects partial notes, oversized varints and truncated chunks', () => {
    expect(() => importSequence(fl('20.9.0',[224,1,0]),'x.flp')).toThrow(/note/)
    expect(() => importSequence(fl('20.9.0',[224,255,255,255,255,255]),'x.flp')).toThrow(/variable/)
    expect(() => importSequence(fl('20.9.0',[64,0,0]).slice(0,-1),'x.flp')).toThrow(/Truncated/)
  })
})

describe('FL score interchange', () => {
  it('keeps named pattern and arrangement markers in their corresponding scope',()=>{
    const p=score()
    const pat=p.patterns[0]!.id
    p.markers=[
      {id:uid(),name:'Bar 2',step:16,color:'#123456'},
      {id:uid(),name:'Lead in',step:1.5,color:'#234567',pattern:pat},
    ]
    const flp=importSequence(exportFlp(p),'markers.flp').project
    expect(flp.markers).toMatchObject([{name:'Bar 2',step:16},{name:'Lead in',step:1.5,pattern:flp.patterns[0]!.id}])
    const fsc=importSequence(exportFsc(p,pat,p.channels[0]!.id),'markers.fsc').project
    expect(fsc.markers).toMatchObject([{name:'Lead in',step:1.5,pattern:fsc.patterns[0]!.id}])
    const mid=importSequence(exportMidi(p,'song','',{start:5,end:24}),'markers.mid').project
    expect(mid.markers).toMatchObject([{name:'Bar 2',step:11}])
  })
  it('writes editable 3x Osc control blocks in FST and FLP with relative mix levels', () => {
    const p = score()
    const ch = p.channels[0]!
    expect(() => exportFst(p,ch.id)).toThrow(/Three Oscillator/)
    ch.voice = 'osc3'
    ch.osc3 = cloneOsc3(defaultOsc3)
    Object.assign(ch.osc3.oscillators[0]!,{wave:'Square',level:1,coarse:6,invert:true})
    Object.assign(ch.osc3.oscillators[1]!,{wave:'Saw',level:.5,phase:90,detune:-25})
    Object.assign(ch.osc3.oscillators[2]!,{wave:'Noise',level:.5,pan:.5})
    const preset = exportFst(p,ch.id)
    expect(new DataView(preset.buffer).getUint16(8,true)).toBe(48)
    for (const data of [preset,exportFlp(p)]) {
      const {project} = importSequence(data,'patch')
      const c = project.channels[0]!
      expect(c).toMatchObject({voice:'osc3',name:ch.name,osc3:{oscillators:[
        {wave:'Square',coarse:6,invert:true}, {wave:'Saw',phase:90,detune:-25}, {wave:'Noise',pan:.5},
      ]}})
      expect(c.osc3!.oscillators[0]!.level).toBeCloseTo(.5,2)
      expect(c.osc3!.oscillators[1]!.level).toBeCloseTo(.25,2)
      expect(c.osc3!.oscillators[2]!.level).toBe(.25)
    }
  })
  it('isolates one channel in an FSC and renumbers it to rack channel zero', () => {
    const p = score()
    const data = exportFsc(p,p.patterns[0]!.id,p.channels[1]!.id)
    expect(new DataView(data.buffer).getUint16(8,true)).toBe(16)
    const {project} = importSequence(data, 'selected.fsc')
    expect(project.channels).toHaveLength(1)
    expect(project.patterns[0]!.notes).toMatchObject([{pitch: 60, start: 0, velocity: .875}])
    expect(() => exportFsc(p,p.patterns[1]!.id,p.channels[1]!.id)).toThrow(/notes/)
  })
  it('encodes new FLP scores with names, note timing, channel assignments and Playlist relationships', () => {
    const p = score()
    p.triggerPatterns=true
    p.channels[0]!.sample = 'omit-me'
    p.channels[0]!.source = '/tmp/path/to/source.wav'
    p.channels[1]!.muted = true
    p.patterns[0]!.notes[0]!.muted = true
    p.inserts[2]!.volume = .875
    p.inserts[2]!.pan = .25
    p.inserts[2]!.name = 'Drum bus'
    p.inserts[2]!.route = 4
    p.inserts[2]!.sends = [{insert:5,amount:.5}]
    p.inserts[4]!.muted = true
    p.channels[0]!.reverse = true
    p.channels[0]!.tune = 3.24
    p.mutedTracks = [3]
    p.tracks = {3:{name:'Keys',color:'#334455'}}
    const data = exportFlp(p)
    expect(new TextDecoder().decode(data)).not.toContain('omit-me')
    const {project} = importSequence(data, 'copy.flp')
    expect(project).toMatchObject({name: p.name, bpm: p.bpm, swing: p.swing})
    expect(project.channels.map(c => [c.name,c.insert,c.muted,c.color])).toEqual(p.channels.map(c => [c.name,c.insert,c.muted,c.color]))
    expect(project.channels[0]!.source).toBeUndefined()
    expect(project.patterns.map(p => p.length)).toEqual([16,32])
    expect(project.patterns[0]!.notes[1]).toMatchObject({pitch: 67, length: 2, start: 1, channel: project.channels[0]!.id, muted:true})
    expect(project.inserts[2]).toMatchObject({volume:.875,pan:.25,name:'Drum bus',route:4,sends:[{insert:5,amount:.5}]})
    expect(project.inserts[4]!.muted).toBe(true)
    expect(project.channels[0]).toMatchObject({reverse:true,tune:3.24})
    expect(project.mutedTracks).toEqual([3])
    expect(project.tracks).toEqual(p.tracks)
    expect(project.clips[0]).toMatchObject({pattern: project.patterns[0]!.id, track: 3, offset: 2, length: 20})
  })
})

describe('Standard MIDI files', () => {
  it('preserves tempo, time signature and wheel sensitivity through sustained notes and exports selections',()=>{
    const file=midi([
      0,255,88,4,7,3,24,8, 0,255,81,3,7,161,32,
      0,176,101,0, 0,176,100,0, 0,176,6,12,
      0,144,60,100, 24,224,127,127, 24,255,81,3,15,66,64, 24,224,0,64,
      24,128,60,0, 0,255,47,0,
    ])
    const p=importSequence(file,'meter.mid').project
    const back=importSequence(exportMidi(p,'song',''),'back.mid').project
    for(const song of [p,back]){
      expect(song.bpm).toBe(120)
      expect(song.signature).toEqual({numerator:7,denominator:8})
      expect(song.channels[0]?.bendRange).toBe(12)
      expect(song.patterns[0]?.notes[0]?.length).toBe(4)
      expect(song.automation[0]?.target).toBe('tempo')
      expect(song.automation[0]?.points.map(t=>[t.step,t.value*512+10,t.shape])).toEqual([[0,120,'hold'],[2,60,'hold']])
      expect(song.automation[1]?.points.map(t=>[t.step,t.value])).toEqual([[0,.5],[1,.625],[3,.5]])
    }
    const range=importSequence(exportMidi(p,'song','',{start:2.5,end:4}),'chase.mid').project
    expect(range.bpm).toBe(60)
    expect(range.patterns[0]?.notes[0]).toMatchObject({length:1.5,start:0})
    expect(range.automation[0]?.points.map(t=>[t.step,t.value])).toEqual([[0,.625],[.5,.5]])
  })
  it('approximates continuous tempo ramps and merges markers with conductor changes',()=>{
    const p=score()
    p.swing=0
    p.automation.push({id:'t',target:'tempo',insert:0,points:[
      {step:0,value:(120-10)/512},{step:8,value:(60-10)/512},{step:16,value:(180-10)/512},
    ]})
    p.markers=[{id:'m',name:'Change',step:7,color:'#ab836d'}]
    p.masterPitch=-5
    const back=importSequence(exportMidi(p,'song',''),'ramp.mid').project
    expect(back.markers![0]).toMatchObject({name:'Change',step:7})
    expect(back.patterns[0]!.notes).toMatchObject([{start:4,length:1},{start:19,length:2}])
    expect(back.channels[0]!.bend).toBeCloseTo(-5,3)
    const points=back.automation[0]!.points
    expect(points.length).toBeGreaterThan(200)
    let seconds=0
    for(let i=1;i<points.length;i++){
      const prev=points[i-1]!
      seconds+=15*(points[i]!.step-prev.step)/(10+512*prev.value)
    }
    expect(seconds).toBeCloseTo(2*Math.log(2)+Math.log(3),4)
  })
  it('keeps bank selects and instrument changes on separate rack channels across export', () => {
    const {project} = importSequence(midi([
      0,176,0,3, 0,176,32,5, 0,192,23, 0,144,60,127, 24,128,60,0,
      0,192,40, 0,144,64,96, 24,128,64,0, 0,255,47,0,
    ]),'bank.mid')
    const back=importSequence(exportMidi(project,'song',''),'bank.mid').project
    for (const p of [project,back]) {
      expect(p.channels.map(c=>[c.midiBank,c.midiProgram])).toEqual([[389,23],[389,40]])
    }
  })
  it('chases the selection start, clips sustained notes, rebases ticks and shortens EOT', () => {
    const p = score()
    p.swing = 0
    const data = exportMidi(p,'pattern',p.patterns[0]!.id,{start:1.5,end:2.5})
    const back = importSequence(data,'selection.mid').project
    expect(back.patterns[0]).toMatchObject({length:1,notes:[{start:0,length:1,pitch:67}]})
    expect(() => exportMidi(p,'pattern','',{start:8,end:7})).toThrow(/range/)
  })
  it('handles VLQs, running status, sustain, velocity-zero release and unequal chord durations', () => {
    const {project} = importSequence(midi([
      0,0xb0,64,127, 0,0x90,60,127, 12,64,80, 12,60,0,
      24,0xb0,64,0, 0x81,0,0x80,64,0, 0,255,47,0,
    ]),'song.mid')
    const notes = project.patterns[0]!.notes
    expect(notes).toHaveLength(2)
    expect(notes[0]).toMatchObject({start: 0, pitch: 60, length: 2, velocity: 1})
    expect(notes[1]!.length).toBeCloseTo(164/24)
  })
  it('round-trips melodic, percussion, pan, swing and tempo in PAT mode', () => {
    const p = score()
    const {project} = importSequence(exportMidi(p,'pattern',p.patterns[0]!.id), 'title.mid')
    expect(project.bpm).toBeCloseTo(p.bpm, 2)
    expect(project.channels.map(c => c.voice)).toEqual(['keys','kick'])
    expect(project.patterns[0]!.notes[0]).toMatchObject({pitch: 67, start: 1.125, length: 2, pan: -.5})
    expect(project.patterns[1]!.notes[0]?.pitch).toBe(36)
  })
  it('uses Playlist slices, repeats and mute/solo routing in SONG mode', () => {
    const p = score()
    p.swing = 0
    p.channels[0]!.solo = true
    const {project} = importSequence(exportMidi(p,'song',''), 'title.mid')
    expect(project.patterns[0]!.notes).toMatchObject([{start: 4, length: 1}, {start: 19, length: 2}])
    expect(project.channels).toHaveLength(1)
    p.mutedTracks.push(3)
    expect(() => exportMidi(p,'song','')).toThrow(/unmuted/)
  })
  it('exports only audible upstream instruments when a return is soloed', () => {
    const p = score()
    p.inserts[2]!.sends = [{insert:4,amount:.5}]
    p.inserts[4]!.solo = true
    const render = () => exportMidi(p,'pattern',p.patterns[0]!.id)
    const {project} = importSequence(render(),'solo.mid')
    expect(project.channels.map(c => c.voice)).toEqual(['keys'])
    p.patterns[0]!.notes[0]!.muted = true
    expect(render).toThrow(/unmuted/)
  })
  it('guards unsupported timing, unknown status, bad bytes, empty tracks and silent export', () => {
    const broken = midi([])
    broken[12] = 128
    expect(() => importSequence(broken, 'x.mid')).toThrow(/timing/)
    for (const track of [[0,64,1],[0,144,66,255],[0,255,47,0],[0,144,64]]) {
      expect(() => importSequence(midi(track), 'x.mid')).toThrow()
    }
    expect(() => exportMidi(emptyProject(),'song','')).toThrow()
  })
})
