import { describe, expect, it } from 'vitest'
import { emptyProject, makeChannel } from './model'
import { exportFlp, exportFst, exportMidi, importSequence } from './formats'
import { stepNote } from './project'
import { isFlexSettings, readFlex, writeFlex } from './formatsFlex'
import { parseProject } from './persistence'
import { chTarget } from './automation'
import { defaultFlex, flexNames, flexTone, isFlexParameter } from './flex'
import { flexDirectory } from './flexPack'
import { flexChannel } from './flexTone'

const settings={
  pack:'Test Pack',preset:'Test Bass',revision:2,variant:3,flags:1,mode:1,
  values:Array.from({length:128},(_,i)=>i/128),
}
describe('FLEX pack references',()=>{
  it('reconstructs both fixed-size versions from names, controls and flags',()=>{
    const p=emptyProject()
    const c=makeChannel('bass','Test',1)
    p.channels.push(c)
    for(const s of [settings,{...settings,revision:1,preset:'',variant:2,flags:0,mode:0}]) {
      c.flex=s
      const wire=writeFlex(s)
      expect(wire.length).toBe(s.revision===1?2626:2707)
      expect(readFlex(wire)).toEqual(s)
      for(const file of [exportFlp(p),exportFst(p,c.id)]) {
        const {project,warnings}=importSequence(file,'test')
        expect(parseProject(project).channels[0]).toMatchObject({source:'FLEX',flex:s})
        expect(warnings.join(' ')).toContain('matching pack')
      }
    }
  })
  it('rejects paths, unknown state, hidden data and non-finite controls',()=>{
    for(const pack of ['../packs','..','.hidden','x..y','C:\\Users','Pack\0hidden','%AppData%','a'.repeat(1025)]) {
      expect(isFlexSettings({...settings,pack})).toBe(false)
    }
    for(const at of [0,8,58,1040,2078,2106,2230,2626,2706]) {
      const bytes=writeFlex(settings)
      if(at===2230)new DataView(bytes.buffer).setFloat32(at,NaN,true)
      else bytes[at]=255
      expect(readFlex(bytes)).toBeUndefined()
    }
  })
  it('preserves the control addresses and keeps synth filter links separate from Sytrus macros',()=>{
    const p=emptyProject(),c=makeChannel('flex','Lead',1)
    c.flex=defaultFlex('Test Pack','Reed 1')
    p.channels.push(c)
    p.automation=flexNames.map((_,i)=>({insert:1,target:chTarget(c.id,`flex${i}`),id:String(i),
      points:[{step:0,value:.25},{step:16,value:.75}]}))
    const out=parseProject(importSequence(exportFlp(p),'test.flp').project)
    expect(out.channels[0]!.voice).toBe('flex')
    expect(out.automation.map(a=>a.target.split(':').at(-1)).sort()).toEqual(flexNames.map((_,i)=>'flex'+i).sort())
    expect(out.automation.every(a=>a.points.at(-1)!.value===.75)).toBe(true)
    expect(isFlexParameter('flex45')).toBe(false)
    expect(flexTone(c.flex)).toBe('Reed')
    const voice=flexChannel(c,0)
    expect(voice.attack).toBeGreaterThan(.001)
    expect(voice.sampler?.sustain).toBeGreaterThan(.6)
    expect(c.sampler).toBeUndefined()
  })
  it('only reads the plain pack directory and never uses entry names as paths',async()=>{
    const labels=['Example.1.flexpreset','Audio.flac','../Outside.flexpreset']
    const end=8+labels.reduce((n,s)=>n+s.length+21,0)
    const data=new Uint8Array(end+16)
    const view=new DataView(data.buffer)
    view.setUint32(0,2)
    view.setUint32(4,labels.length)
    let pos=8
    for(const name of labels) {
      view.setUint32(pos,name.length+1)
      data.set(new TextEncoder().encode(name),pos+4)
      pos+=name.length+5
      view.setUint32(pos+4,end)
      view.setUint32(pos+12,16)
      pos+=16
    }
    const file=()=>{
      const f=new File([data],'Test Pack.flexpack')
      f.slice=(a,b)=>{
        expect(b).toBeLessThanOrEqual(end)
        const part=new Blob([data.slice(a,b)])
        part.arrayBuffer=async()=>data.slice(a,b).buffer
        return part
      }
      return f
    }
    const f=file()
    expect(await flexDirectory(f)).toEqual({pack:'Test Pack',presets:['Example.1']})
    view.setUint32(8,0x7fffffff)
    await expect(flexDirectory(file())).rejects.toThrow()
  })
})

describe('MIDI Out exchanges',()=>{
  it('preserves the numbered port and program without assigning any external device',()=>{
    const p=emptyProject(),c=makeChannel('midiout','External',1)
    c.midiOut={channel:4,port:7,bank:261,program:29,cc:[{cc:74,value:22,name:'Brilliance'}],colorChannels:true}
    p.channels.push(c)
    p.patterns[0]!.notes=[{...stepNote(c.id,0,60,4,.8),color:3}]
    for(const file of [exportFlp(p),exportFst(p,c.id)]) {
      const {project}=importSequence(file,'output')
      expect(parseProject(project).channels[0]).toMatchObject({voice:'midiout',
        midiOut:{channel:4,port:7,bank:261,program:29,cc:[{cc:74,value:22,name:'Brilliance'}]}})
    }
    const midi=exportMidi(p,'pattern',p.patterns[0]!.id)
    const stream=Array.from(midi).join(',')
    expect(stream).toContain('255,33,1,7,0,179,0,2,0,179,32,5,0,195,29,0,179,74,22')
    expect(stream).toContain('147,60,102')
    expect(stream).toContain('131,60,0')
  })
})
