// @vitest-environment node
import { describe,expect,it } from 'vitest'
import { activeTarget, changeMixer, chTarget, level, normalized, targets, targetValue } from './automation'
import { exportMidi, exportFlEdits, exportFlp, importSequence, inspectFlEdits, openFlSource } from './formats'
import { flEvents } from './formatsFlReader'
import { Reader } from './formatsBinary'
import { channelGates, triggerEnabled } from './mixerPlayback'
import { emptyProject, makeChannel } from './model'
import { mixerTracks } from './stems'
import { parseProject } from './persistence'

function example(pattern=false) {
  const p=emptyProject()
  const c=makeChannel('osc3','Test',1)
  c.muted=true
  p.channels.push(c)
  const pat=p.patterns[0]!
  for(const i of [0,4,8])pat.notes.push({id:'n'+i,channel:c.id,start:i,length:4,pitch:60+i,velocity:.8})
  p.clips.push({id:'c',start:0,length:16,track:0,pattern:pat.id})
  const t={target:chTarget(c.id,'enabled'),insert:1}
  const lane={...t,id:'gate',points:[{step:0,value:0,shape:'hold' as const},{step:4,value:1,shape:'hold' as const},{step:8,value:0}]}
  if(pattern)pat.events=[lane]
  else p.automation=[lane]
  return {p,c,pat,t}
}

describe('Rack trigger mute',()=>{
  it('edits and records a mute independently of fader, solo and outgoing MIDI',()=>{
    const {p,c,t}=example()
    expect(targetValue(p,t)).toBe(0)
    expect(targetValue(p,t,true)).toBe(1)
    expect(targets(p,1).find(r=>r.target===t.target)?.initial).toBe(0)
    expect(level(t.target,1)).toBe(1)
    expect(normalized(t.target,0)).toBe(0)
    const levelBefore=c.volume
    changeMixer(p,t,1,2)
    expect(c).toMatchObject({muted:false,solo:false,volume:levelBefore})
    expect(p.automation[0]!.points.find(n=>n.step===2)?.value).toBe(1)
    const midi=makeChannel('midiout','Port',1)
    p.channels.push(midi)
    expect(activeTarget(p,{...t,target:chTarget(midi.id,'enabled')})).toBe(false)
  })
  it('uses only active trigger envelopes and gives linked controllers priority',()=>{
    const {p,c}=example()
    const gates=channelGates(p,'song')
    expect([0,4,8].map(t=>triggerEnabled(gates,c,t))).toEqual([false,true,false])
    gates.get(c.id)!.controller=1
    expect(triggerEnabled(gates,c,0)).toBe(true)
    expect(c.muted).toBe(true)
    expect(channelGates(p,'pattern').size).toBe(0)
    p.automation[0]!.clips=[{id:'l',track:2,start:0,length:12}]
    p.mutedTracks=[2]
    expect(channelGates(p,'song').size).toBe(0)
  })
  for(const pattern of [true,false])it('roundtrips and selects audible onsets via '+(pattern?'pattern events':'Playlist clips'),()=>{
    const {p}=example(pattern)
    const bytes=exportFlp(p)
    const r=new Reader(bytes)
    r.take(14)
    const d=[...flEvents(r)].find(e=>e.id===(pattern?223:227))!.view
    expect(d.getUint32(pattern?4:8,true)).toBe(7)
    const {project:q,source}=openFlSource(bytes,'gate.flp')
    parseProject(q)
    const c=q.channels[0]!,pat=q.patterns[0]!
    const lane=(pattern?pat.events!:q.automation)[0]!
    expect(c.muted).toBe(true)
    expect(lane.target).toBe(chTarget(c.id,'enabled'))
    expect(mixerTracks(q,'song',pat.id,{start:0,end:4})).toEqual([])
    expect(mixerTracks(q,'song',pat.id,{start:4,end:7})).toEqual([0,1])
    expect(mixerTracks({...q,chaseNotes:true},'song',pat.id,{start:5,end:7})).toEqual([0,1])
    const mid=importSequence(exportMidi(q,'song',pat.id),'gate.mid').project
    expect(mid.patterns.flatMap(p=>p.notes.map(n=>n.pitch))).toEqual([64])
    expect(exportFlEdits(source,q)).toEqual(bytes)
    lane.points[0]!.value=1
    expect(inspectFlEdits(source,q).blocked).toEqual([])
    const copy=openFlSource(exportFlEdits(source,q),'copy.flp').project
    expect((pattern?copy.patterns[0]!.events!:copy.automation)[0]!.points[0]!.value).toBe(1)
  })
})
