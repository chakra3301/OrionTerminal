import { describe, expect, it } from 'vitest'
import { projectCatalog, searchCatalog } from './catalog'
import { audioPattern } from './editorsSources'
import { makePattern } from './model'
import { previewPlan, wheelTab } from './pickerPreview'
import { addChannel, newProject, stepNote } from './project'
import { branch, emptyRack } from './routingLayers'

describe('Project picker',()=>{
  it('connects generators, layer children and channel events to their patterns',()=>{
    const p=newProject()
    const a=p.patterns[0]!, [root,child,control]=p.channels
    const stack=emptyRack(root!.id)
    stack.branches=[branch(child!.id)]
    p.layers=[stack]
    a.notes=[stepNote(root!.id,0)]
    a.events=[{id:'e',insert:3,target:`ch:${control!.id}:pan`,points:[]}]
    p.clips=[{id:'c',start:0,length:16,pattern:a.id,track:0}]
    const {entries,connections}=projectCatalog(p)
    expect(connections.get('p:'+a.id)).toEqual(new Set([root,child,control].map(c=>'c:'+c!.id)))
    expect(connections.get('c:'+child!.id)).toEqual(new Set(['p:'+a.id]))
    expect(searchCatalog(entries,'Arranged','Channels',[])).toHaveLength(3)
  })
  it('identifies independent audio sources even when another pattern plays the sample',()=>{
    const p=newProject()
    const c=addChannel(p,'sample','Recording')
    c.audioClip=true
    c.duration=2.54
    p.patterns[0]!.notes=[stepNote(c.id,0),stepNote(c.id,12)]
    p.patterns.push(audioPattern(p,c))
    const {entries}=projectCatalog(p)
    const [row]=searchCatalog(entries,'','Audio clips',[])
    expect(row?.group==='Patterns'&&row.sample===c).toBe(true)
    expect(searchCatalog(entries,'','Audio channels',[])).toHaveLength(1)
  })
  it('isolates preview from external MIDI and native plugins, keeping the original mute and effect setup',()=>{
    const p=newProject(),pat=p.patterns[0]!,ch=p.channels[0]!
    ch.muted=true
    const out=addChannel(p,'midiout','Out')
    const host=addChannel(p,'native','Host')
    p.inserts[1]!.effects[0]={type:'native',enabled:true,mix:1,amount:.5}
    pat.length=240
    pat.notes=[ch,out,host].map(c=>stepNote(c.id,96))
    const plan=previewPlan(p,projectCatalog(p).entries[0]!)!
    expect(plan.range.start).toBeCloseTo(95.8)
    expect((plan.range.end-plan.range.start)*15/p.bpm).toBeCloseTo(8)
    expect(plan.project.channels.map(c=>c.voice)).toEqual(['kick'])
    expect(plan.project.channels[0]!.muted).toBe(false)
    expect(plan.project.inserts[1]!.effects[0]).toBeNull()
    expect(p.inserts[1]!.effects[0]?.type).toBe('native')
    expect(ch.muted).toBe(true)
    expect(p.patterns[0]!.notes).toHaveLength(3)
    const blank=makePattern(2)
    expect(()=>previewPlan(p,{group:'Patterns',name:'Empty',id:'empty',category:'Unused',pattern:blank})).toThrow(/No active/)
  })
  it('wraps wheel navigation, skipping groups with no sources',()=>{
    const few=['All','Patterns','Channels','Favorites']
    expect(wheelTab('All',-3,few)).toBe('Channels')
    expect(wheelTab('Channels',1,few)).toBe('All')
    expect(wheelTab('Channels',1,[...few,'Automation'])).toBe('Automation')
  })
})
