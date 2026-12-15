import { describe, expect, it } from 'vitest'
import { emptyProject, makeChannel, makeInsert, type Project } from './model'
import { exportFlEdits, exportFlp, importSequence, openFlSource } from './formats'
import { flEvents } from './formatsFlReader'
import { Reader } from './formatsBinary'
import { exportMixerTrack, importMixerTrack } from './formatsMixerTrack'
import { parseProject } from './persistence'

function score(insert:number) {
  const p=emptyProject()
  const channel=makeChannel('osc3','Tone',insert)
  p.inserts=Array.from({length:insert+1},(_,i)=>makeInsert(i))
  p.channels.push(channel)
  const pattern=p.patterns[0]!
  pattern.notes.push({id:'note',channel:channel.id,pitch:69,start:0,length:16,velocity:.7})
  p.clips.push({id:'clip',track:0,start:0,length:16,pattern:pattern.id})
  return p
}
function slotCounts(bytes:Uint8Array){
  const file=new Reader(bytes)
  file.take(14)
  const records=[...flEvents(file)]
  return records.flatMap(({id,value},i)=>{
    if(id!==53)return []
    expect(records[i-1]?.id).toBe(236)
    return [value]
  })
}
function address(bytes:Uint8Array) {
  const file=new Reader(bytes)
  file.take(14)
  const records=[...flEvents(file)]
  return (id:number)=>records.find(r=>r.id===id)
}

describe('FL mixer address layouts',()=>{
  it('preserves 26.2 extended Playlist metadata and uses the native defaults only for new records',()=>{
    const old=exportFlp(score(126))
    const flags=address(old)(169)!,row=address(old)(233)!
    expect(row.payload.length).toBe(80)
    const end=row.start+2+80,raw=new Uint8Array(old.length+8)
    raw.set(old.subarray(0,end))
    raw.set(old.subarray(end),end+8)
    new DataView(raw.buffer).setUint32(18,raw.length-22,true)
    raw[flags.start+1]=15
    raw[row.start+1]=88
    raw.fill(255,end-4,end)
    raw[end+5]=61
    const {source,project}=openFlSource(raw,'source.flp')
    expect(exportFlEdits(source,project)).toEqual(raw)
    const clip=project.clips[0]!
    clip.start=2
    project.clips.push({...clip,id:'new',start:18})
    const saved=exportFlEdits(source,project)
    expect(importSequence(saved,'saved.flp').project.clips.map(c=>c.start)).toEqual([2,18])
    const body=address(saved)(233)!
    expect(body.payload.length).toBe(176)
    expect(body.payload[85]).toBe(61)
    expect(body.view.getInt32(88+76,true)).toBe(-1)
    expect(body.view.getFloat64(88+80,true)).toBe(0)
    project.clips.splice(0,1)
    expect(()=>exportFlEdits(source,project)).toThrow(/metadata/)
  })
  it('uses an extended header only for occupied higher slots and round-trips all six slot address bits',()=>{
    const p=score(2),strip=p.inserts[2]!,bus=p.inserts[1]!
    const version=(bytes:Uint8Array)=>new TextDecoder().decode(address(bytes)(199)!.payload).replace(/\0/g,'')
    const fx={type:'balance',enabled:true,amount:.5,mix:.5,params:{volume:.5,pan:-.25}} as const
    strip.effects[9]={...fx}
    expect(version(exportFlp(p))).toBe('20.9.0')
    expect(version(exportMixerTrack(strip))).toBe('20.9.0')
    expect(slotCounts(exportFlp(p))).toEqual([])
    expect(slotCounts(exportMixerTrack(strip))).toEqual([])
    strip.effects[24]={...fx,name:'End of chain',color:'#00ccee'}
    bus.effects[20]={type:'formula',formula:'0.15',enabled:true,amount:.5,mix:1}
    p.controllers=[{insert:2,target:'fx:24:balance:volume',source:1,slot:20,output:'formula'}]
    p.automation=[{id:'mix',target:'fx:24:balance:mix',insert:2,points:[{step:0,value:.25},{step:8,value:1}]}]
    p.patterns[0]!.events=[{id:'event',target:'fx:24:balance:pan',insert:2,points:[{step:1,value:.25}]}]
    const bytes=exportFlp(p)
    expect(version(bytes)).toBe('26.2.0')
    expect(slotCounts(bytes)).toEqual([10,21,25,10])
    const {source,project}=openFlSource(bytes,'slots.flp')
    expect(exportFlEdits(source,project)).toEqual(bytes)
    expect(parseProject(project).inserts[2]!.effects).toEqual(strip.effects)
    expect(project.controllers).toEqual(p.controllers)
    expect(project.automation[0]).toMatchObject({target:'fx:24:balance:mix',insert:2})
    expect(project.patterns[0]!.events![0]).toMatchObject({target:'fx:24:balance:pan',insert:2})
    project.inserts[2]!.effects[24]!.name='New label'
    const changed=importSequence(exportFlEdits(source,project),'changed.flp').project
    expect(changed.inserts[2]!.effects[24]!.name).toBe('New label')
    strip.effects.fill(fx)
    const preset=exportMixerTrack(strip)
    expect(version(preset)).toBe('26.2.0')
    expect(slotCounts(preset)).toEqual([25])
    expect(importMixerTrack(preset)!.state.effects).toEqual(strip.effects)
    strip.effects.push(fx)
    expect(()=>exportFlp(p)).toThrow(/25 effects/)
  })
  it('keeps a project using insert 125 in the earlier fixed-size format',()=>{
    const data=exportFlp(score(125))
    const get=address(data)
    expect(get(22)?.value).toBe(125)
    expect(get(103)).toBeUndefined()
    expect(get(233)?.payload.length).toBe(32)
    expect(importSequence(data,'score.flp').project.channels[0]!.insert).toBe(125)
  })

  it('preserves insert 500, high buses, slot controllers, pattern events and linked playlists',()=>{
    const p=score(500)
    const strip=p.inserts[500]!,bus=p.inserts[499]!
    strip.name='Solo'
    strip.effects[8]={type:'balance',enabled:true,amount:.5,mix:.5,params:{volume:.5,pan:-.25}}
    strip.route=499
    strip.sends=[{insert:380,amount:.75}]
    bus.effects[2]={type:'formula',formula:'0.15',enabled:true,amount:.5,mix:1}
    p.controllers=[{insert:500,target:'pan',source:499,slot:2,output:'formula'}]
    p.patterns[0]!.events=[{id:'event',target:'pan',insert:499,points:[{step:1,value:.25,shape:'hold'},{step:6,value:.75}]}]
    p.automation=[{id:'automation',target:'volume',insert:500,points:[{step:0,value:.3},{step:16,value:.7}],
      clips:[{id:'clip-auto',track:2,start:0,length:16}]}]
    p.tracks={3:{name:'Recording',color:'#556677',mode:'audio',insert:500}}
    const data=exportFlp(p)
    const get=address(data)
    expect(get(104)?.value).toBe(500)
    expect(get(103)?.value).toBe(502)
    expect(get(233)?.payload.length).toBe(160)
    expect(get(238)?.payload.length).toBe(70)
    const check=(q:Project)=>{
      expect(q.channels[0]!.insert).toBe(500)
      expect(q.inserts[500]).toMatchObject({route:499,name:'Solo',sends:[{insert:380,amount:.75}]})
      expect(q.tracks?.[3]).toMatchObject({mode:'audio',insert:500})
      expect(q.controllers).toMatchObject(p.controllers!)
      expect(q.patterns[0]!.events?.[0]).toMatchObject({insert:499,target:'pan',points:[{step:1,value:.25},{step:6,value:.75}]})
      expect(q.automation[0]).toMatchObject({insert:500,target:'volume',points:[{step:0,value:.3},{step:16,value:.7}]})
    }
    const {source,project}=openFlSource(data,'extended.flp')
    check(project)
    expect(exportFlEdits(source,project)).toEqual(data)
    project.inserts[500]!.effects[8]!.mix=.75
    project.clips.push({...project.clips[0]!,id:'second',start:16})
    const edited=importSequence(exportFlEdits(source,project),'edited.flp').project
    check(edited)
    expect(edited.inserts[500]!.effects[8]!.mix).toBe(.75)
    expect(edited.clips[1]!.start).toBe(16)
    project.channels[0]!.insert=333
    expect(importSequence(exportFlEdits(source,project),'moved.flp').project.channels[0]!.insert).toBe(333)
  })
})
