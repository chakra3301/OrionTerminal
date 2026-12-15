import { describe, expect, it } from 'vitest'
import { audioTrackFor } from './editorsLinks'
import { audioSources } from './editorsSources'
import { makePattern } from './model'
import { parseProject } from './persistence'
import { addChannel, createArrangement, demoProject, stepNote } from './project'
import { basicTemplate, builtInTemplates, libraryTemplates, starter, templateSnapshot } from './templates'

describe('new from template',()=>{
  it('opens each routed project with independent IDs and no broken lanes',()=>{
    const built=builtInTemplates()
    expect(built.length).toBeGreaterThanOrEqual(8)
    for(const row of built){
      const a=parseProject(starter(row.id)), b=starter(row.id)
      expect(a.channels[0]!.id).not.toBe(b.channels[0]!.id)
      expect(a.triggerPatterns).toBe(true)
      expect(a.chaseNotes).toBe(false)
      expect(a.bpm).toBe(row.bpm)
      expect(a.channels.length).toBe(row.channels)
      expect(a.inserts.some(bus=>bus.effects.some(fx=>fx?.type==='native'))).toBe(false)
    }
    expect(starter(basicTemplate).channels.map(c=>c.voice)).toEqual(['kick','clap','hat','snare'])
    expect(starter('waltz').patterns.every(p=>p.length===48)).toBe(true)
    expect(()=>starter('bad')).toThrow()
  })
  it('routes takes to eight distinct inserts, links the guide instrument and keeps the room fully wet',()=>{
    const p=starter('tracking')
    for(let i=1;i<=8;i++)expect(audioTrackFor(p,i+1)).toBe(i)
    expect(p.tracks?.[0]?.channel).toBe(p.channels[0]!.id)
    expect(p.inserts[1]!.sends).toEqual([{insert:13,amount:.14}])
    expect(p.inserts[13]!.effects[0]!.mix).toBe(1)
    expect(p.autoCrossfade).toBe(true)
  })
  it('strips scores from all arrangements while retaining source triggers, links, and original project data',()=>{
    const source=demoProject()
    const sample=addChannel(source,'sample','Air')
    sample.audioClip=true
    const pat=makePattern(7)
    pat.notes=[stepNote(sample.id,0,60,16)]
    source.patterns.push(pat)
    source.patterns[0]!.events=[{id:'event',insert:1,target:'pan',points:[{step:0,value:.5}]}]
    source.automation=[{id:'clip',insert:1,target:'volume',points:[{step:0,value:.3}]}]
    createArrangement(source,'Alt',true)
    const full=parseProject(templateSnapshot(source,false))
    const blank=parseProject(templateSnapshot(source,true))
    expect(full.clips).toHaveLength(source.clips.length)
    expect(full.clips.length).toBeGreaterThan(0)
    expect(full.name).toBe('Untitled')
    for(const a of [blank,...blank.alternates!]){
      expect(a.clips).toEqual([])
      expect(a.automation).toEqual([])
    }
    expect(blank.patterns.flatMap(a=>a.notes)).toEqual(pat.notes)
    expect(blank.patterns.some(a=>a.events)).toBe(false)
    expect(audioSources(blank).get(pat.id)?.id).toBe(sample.id)
    expect(source.patterns[0]!.events).toHaveLength(1)
    expect(source.name).toBe('Afterglow')
  })
  it('lists template file paths in a selected library without reading them',()=>{
    const entries=['Songs/song.flp','Data/Templates/Minimal/Piano.flp','Templates/Tracking/Voice.oriondaw','Other/Templates/Pad.mid','Presets/Template.TXT'].map(relative=>({
      name:relative.split('/').at(-1)!,relative,file:()=>{throw new Error('unexpected read')},
    }))
    expect(libraryTemplates({entries,name:'Library',truncated:false}).map(t=>t.libraryIndex)).toEqual([1,2])
    expect(libraryTemplates({entries,name:'Templates',truncated:false})).toHaveLength(3)
    expect(libraryTemplates()).toEqual([])
  })
})
