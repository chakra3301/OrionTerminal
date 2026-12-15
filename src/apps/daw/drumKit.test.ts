import { describe, expect, it, vi } from 'vitest'
import { unzipSync } from 'fflate'
import { emptyProject, makeChannel } from './model'
import { cloneProject, stepNote } from './project'
import { parseProject } from './persistence'
import { constrainVoices } from './audioVoices'
import { exportFlZip, exportFlp, exportFsc, exportFst, exportMidi, importSequence } from './formats'
import { readFpc, writeFpc } from './formatsFpc'
import { findReferences, isMissing } from './library'
import {
  assignPad, createDrumKit, drumKey, drumLayer, drumReferences, drumSources, drumVoices, linkDrum, spreadLayers, validateDrumKit,
} from './drumKit'

function kitProject() {
  const project=emptyProject()
  const channel=Object.assign(makeChannel('sample','Pads',1),{drum:createDrumKit()})
  project.channels.push(channel)
  const pad=channel.drum.pads[0]!
  const pattern=project.patterns[0]!
  pattern.notes.push(stepNote(channel.id,0),stepNote(channel.id,4,38))
  return {project,channel,pad,pattern}
}
describe('Drum pads',()=>{
  it('swaps assignments, follows the keyboard bank, and preserves undo snapshots',()=>{
    const {project,channel,pad}=kitProject()
    const draft=cloneProject(project)
    expect(drumKey(channel,'KeyZ')).toBe(36)
    expect(drumKey(channel,'Digit1')).toBe(35)
    expect(drumKey(channel,'MetaLeft')).toBeUndefined()
    assignPad(channel.drum,0,38)
    expect(drumKey(channel,'KeyZ')).toBe(38)
    expect(drumKey(channel,'KeyX')).toBe(36)
    channel.drum.bank=1
    expect(drumKey(channel,'KeyZ')).toBe(64)
    pad.layers[0]!.volume=.33
    expect(draft.channels[0]!.drum!.pads[0]).toMatchObject({pitch:36,layers:[{volume:1}]})
    expect(parseProject(JSON.parse(JSON.stringify(project)))).toEqual(project)
  })
  it('selects velocity windows before pad gain, at both MIDI and FL note resolutions',()=>{
    const {channel,pad}=kitProject()
    pad.layers.push(drumLayer('clap'))
    spreadLayers(pad)
    pad.volume=.5
    pad.pan=-.25
    pad.tune=-12
    Object.assign(pad.layers[1]!,{pan:.5,tune:7,reverse:true})
    expect(drumVoices(channel,36,64/127)[0]!.channel.voice).toBe('kick')
    expect(drumVoices(channel,36,65/127)[0]!.channel.voice).toBe('clap')
    const loud=drumVoices(channel,36,65/128)
    expect(loud).toMatchObject([{pitch:60,velocity:65/128,pan:.25,channel:{voice:'clap',reverse:true,tune:-5}}])
    expect(loud[0]!.gain).toBeCloseTo(.18,2)
    expect(drumVoices(channel,36,1)).toHaveLength(1)
    pad.layers[0]!.max=127
    expect(drumVoices(channel,36,1)).toHaveLength(2)
    expect(drumVoices(channel,36,0)).toHaveLength(0)
    pad.muted=true
    expect(drumVoices(channel,36,.95)).toHaveLength(0)
    pad.solo=true
    expect(drumVoices(channel,38,.95)).toHaveLength(0)
    expect(drumSources(channel)).toHaveLength(17)
  })
  it('cuts open hats on the same instrument and preserves other racks and future notes',()=>{
    const {channel}=kitProject()
    const voices=[channel.id,'unrelated',channel.id].map((id,i)=>({
      channel:id,padCutBy:1,start:i,end:4,release:vi.fn(),
    }))
    const closed=drumVoices(channel,42,.8)[0]!
    constrainVoices(voices,channel,1.5,closed.channel.sampler?.cut)
    expect(voices[0]!.release).toHaveBeenCalledWith(1.5,.004)
    expect(voices.slice(1).every(v=>!v.release.mock.calls.length)).toBe(true)
  })
  it('validates data URLs and limits layers, pitches, duration and trim',()=>{
    const {channel,pad}=kitProject()
    const layer=pad.layers[0]!
    const sample='data:audio/wav;base64,UklGRg=='
    linkDrum(layer,{sample,duration:1,peaks:[0,1]})
    expect(validateDrumKit(channel.drum)).toBe(sample.length)
    for(const bad of [{sample:'file:///tmp/bad'},{duration:Infinity},{start:1},{end:0},{min:128},{max:0},{source:'../bad.wav'}]) {
      const previous={...layer}
      pad.layers[0]={...previous,...bad}
      expect(()=>validateDrumKit(channel.drum)).toThrow()
    }
    pad.layers=Array(33).fill(layer)
    expect(()=>validateDrumKit(channel.drum)).toThrow()
    pad.layers=[layer]
    pad.pitch=38
    expect(()=>validateDrumKit(channel.drum)).toThrow()
  })
})

describe('FPC exchanges',()=>{
  it('reads measured FPC thresholds and tuning in 128 steps per octave',()=>{
    const {channel,pad}=kitProject()
    pad.tune=-12
    pad.layers=[{...drumLayer('kick'),max:63},{...drumLayer('clap'),min:64,tune:12}]
    const bytes=writeFpc(channel)
    const view=new DataView(bytes.buffer)
    // Independent positional checks on the newly encoded TLV fields.
    expect(view.getInt32(4+12+12+7*4,true)).toBe(-128)
    const levels=[]
    for(let i=0;i<bytes.length-40;i++) {
      if(view.getUint32(i,true)===301&&view.getUint32(i+4,true)===28)
        levels.push([2,3,5].map(slot=>view.getInt32(i+12+4*slot,true)))
    }
    expect(levels.slice(0,2)).toEqual([[0,64,0],[64,127,128]])
    const kit=readFpc(bytes)!
    const hit=(n:number)=>drumVoices({...channel,drum:kit},36,n/128).map(h=>h.channel.tune)
    expect([61,62,63,64,65,66,67,128].map(hit)).toEqual([[-12],[-12],[-12],[0],[0],[0],[0],[0]])
    expect(readFpc(bytes.slice(0,60))).toBeUndefined()
    view.setUint32(12,0xffffffff,true)
    expect(readFpc(bytes)).toBeUndefined()
  })
  it('preserves pad labels, colors, keys and layers in FST and FLP while keeping only source basenames',()=>{
    const {project,channel,pad}=kitProject()
    Object.assign(pad,{name:'My hit Ω',color:'#5a84ac',cut:2,cutBy:4,tune:6})
    pad.layers=[{...drumLayer('kick'),source:'private/folder/Kick.wav',tune:3}]
    const entries=[{name:'KICK.WAV',relative:'sounds/KICK.WAV',file:async()=>new File([],'KICK.WAV')}]
    for(const bytes of [exportFst(project,channel.id),exportFlp(project)]) {
      expect(new TextDecoder('utf-16le').decode(bytes)).not.toContain('private')
      const c=parseProject(importSequence(bytes,'pads.fst').project).channels[0]!
      expect(c.drum!.pads[0]).toMatchObject({name:'My hit Ω',pitch:36,color:'#5a84ac',cut:2,cutBy:4,tune:6,
        layers:[{source:'Kick.wav',tune:3}]})
      expect(isMissing(c)).toBe(true)
      const first=drumReferences(c)[0]!
      expect(findReferences([c],entries).found.get(entries[0]!)).toEqual([first.id])
      expect(findReferences([c],[...entries,...entries]).ambiguous).toBe(1)
    }
  })
  it('emits the actual drum pitch from the Rack C5 shortcut for FLP, FSC and MIDI',()=>{
    const {project,channel,pattern}=kitProject()
    for(const bytes of [exportFlp(project),exportFsc(project,pattern.id,channel.id),exportMidi(project,'pattern',pattern.id)]) {
      const p=importSequence(bytes,'kit').project
      expect(p.patterns[0]!.notes.map(n=>n.pitch)).toEqual([36,38])
    }
    channel.drum.pads[1]!.muted=true
    const back=importSequence(exportMidi(project,'pattern',pattern.id),'drums.mid').project
    expect(back.patterns[0]!.notes.map(n=>n.pitch)).toEqual([36])
    expect(back.channels[0]!.voice).toBe('kick')
  })
  it('packages synthetic one-shots and embedded pad audio as referenced files',()=>{
    const {project,pad}=kitProject()
    const layer=drumLayer('sample')
    linkDrum(layer,{sample:'data:audio/wav;base64,'+btoa('RIFF'+'test'.repeat(100)),duration:1,peaks:[0,1]})
    pad.layers.push(layer)
    const files=unzipSync(exportFlZip(project))
    const imported=importSequence(files['Untitled.flp']!,'kit.flp').project
    const refs=drumReferences(imported.channels[0]!)
    expect(refs).toHaveLength(17)
    expect(refs.every(r=>files[r.source])).toBe(true)
    expect(files['Orion Kick.wav']!.length).toBeGreaterThan(44000)
    expect(files[refs[1]!.source]!.length).toBe(404)
  })
})
