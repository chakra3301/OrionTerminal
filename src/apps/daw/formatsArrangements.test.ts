import { describe, expect, it } from 'vitest'
import { defaultBands } from './insertEq'
import { arrangements, createArrangement, switchArrangement } from './arrangements'
import { exportFlp, exportFsc, exportMidi, importSequence, openFlSource, exportFlEdits } from './formats'
import { branch, emptyRack } from './routingLayers'
import { writeFlp } from './formatsFlWriter'
import { emptyProject, makeChannel, type Automation, type Project } from './model'
import { parseProject } from './persistence'
import { stepNote } from './project'

function score() {
  const p=emptyProject()
  const c=makeChannel('osc3','Instrument',1)
  p.channels.push(c)
  const first=p.patterns[0]!
  first.notes.push(stepNote(c.id,0,60,16,1))
  p.clips.push({id:'section',pattern:first.id,start:2,length:12,track:1})
  p.arrangement={id:'one',name:'Main'}
  return p
}
const read=(bytes:Uint8Array)=>parseProject(importSequence(bytes,'test.flp').project)
const round=(p:Project)=>read(exportFlp(p))
function curve(target:Automation['target'],start=0):Automation {
  return {id:target,insert:1,target,points:[{step:0,value:.75},{step:12,value:.25}],
    clips:[{id:'clip'+target,track:4,start,length:8,offset:2}]}
}

describe('Playlist arrangements in FL projects',()=>{
  it('keeps time and key changes in the correct Playlist and pattern, with transport loop points',()=>{
    const p=score(),a=p.patterns[0]!
    const section={name:'Bridge',step:3.5,signature:{numerator:7,denominator:8 as const},key:{root:2,minor:true}}
    const cue={name:'Outro',step:8,key:{root:10,minor:false}}
    p.markers=[{id:'a',color:'#abcdef',songLoop:true,...section},{id:'b',color:'#abcdef',...cue},
      {id:'c',color:'#abcdef',pattern:a.id,...section}]
    const back=round(p)
    expect(back.markers).toMatchObject([{...section,songLoop:true},cue,{...section,pattern:back.patterns[0]!.id}])
    const fsc=read(exportFsc(p,a.id,p.channels[0]!.id))
    expect(fsc.markers).toMatchObject([{...section,pattern:fsc.patterns[0]!.id}])
    const song=read(exportMidi(p,'song',a.id))
    expect(song.markers).toMatchObject([{...section,songLoop:true},cue])
    const selected=read(exportMidi(p,'song',a.id,{start:5,end:12}))
    expect(selected.signature).toEqual(section.signature)
    expect(selected.markers).toMatchObject([{step:0,key:section.key},{...cue,step:3}])
    expect(selected.markers![0]!.songLoop).toBeUndefined()
    const pattern=read(exportMidi(p,'pattern',a.id))
    expect(pattern.markers).toMatchObject([section])
  })
  it('round trips all twelve major and minor roots in MIDI key events and FL 20 marker labels',()=>{
    const p=score()
    p.markers=Array.from({length:24},(_,i)=>({id:String(i),name:'Key '+i,step:i/2,color:'#abcdef',key:{root:i%12,minor:i>=12}}))
    const keys=p.markers.map(m=>m.key)
    for(const q of [round(p),read(exportMidi(p,'song',''))]){
      expect(q.markers?.map(m=>m.key)).toEqual(keys)
      expect(q.markers?.map(m=>m.name)).toEqual(p.markers.map(m=>m.name))
    }
  })
  it('uses the same one-pass or tiled timing as playback for MIDI and supports E30 independently of transport chase',()=>{
    const p=score(),clip=p.clips[0]!
    p.triggerPatterns=true
    p.chaseNotes=false
    p.playTruncated=true
    clip.length=36
    clip.offset=4
    const on=round(p)
    expect(on).toMatchObject({triggerPatterns:true,playTruncated:true,chaseNotes:false})
    const notes=(project:Project)=>read(exportMidi(project,'song','')).patterns[0]!.notes
    expect(notes(on)).toMatchObject([{start:2,length:12}])
    on.playTruncated=false
    expect(()=>notes(on)).toThrow(/unmuted notes/)
    p.triggerPatterns=false
    expect(notes(p)).toMatchObject([{start:2,length:12},{start:14,length:16},{start:30,length:8}])
  })
  it('serializes explicit rack settings and distinguishes step hits from sustained Piano roll notes',()=>{
    const p=score(),a=p.patterns[0]!,c=p.channels[0]!,n=a.notes[0]!
    n.length=1
    n.rackStep=n.id
    n.pitch=68
    const second=makeChannel('osc3','Sustained',1)
    p.channels.push(second)
    a.notes.push(stepNote(second.id,2,76,2))
    a.rackLoop={mode:'steps',enabled:true,points:{}}
    const back=round(p)
    const [first,other]=back.channels
    const pat=back.patterns[0]!
    expect(pat.rackLoop).toEqual({mode:'steps',enabled:true,points:{[first!.id]:'step',[other!.id]:'off'}})
    expect(pat.notes[0]).toMatchObject({pitch:68,length:1,rackStep:pat.notes[0]!.id})
    expect(pat.notes[1]?.rackStep).toBeUndefined()
    const played=read(exportMidi(back,'pattern',pat.id))
    expect(played.patterns.map(p=>p.notes.length)).toEqual([16,1])
    expect(a.notes.length).toBe(2)
    for(const point of ['step','beat','bar','off',5,32] as const) {
      a.rackLoop={mode:'advanced',enabled:true,points:{[c.id]:point}}
      const loaded=round(p)
      expect(loaded.patterns[0]!.rackLoop?.points).toEqual({[loaded.channels[0]!.id]:point})
    }
  })
  it('keeps trigger placements intact and expands legacy repeats without mutating the source',()=>{
    const p=score()
    p.patterns[0]!.length=16
    p.patterns[0]!.notes[0]!.length=1
    p.triggerPatterns=true
    const clip=p.clips[0]!
    clip.length=36
    clip.offset=14
    const bytes=exportFlp(p)
    const opened=openFlSource(bytes,'trigger.flp')
    expect(opened.project.triggerPatterns).toBe(true)
    expect(opened.project.clips).toMatchObject([{offset:14,length:36}])
    expect(exportFlEdits(opened.source,opened.project)).toEqual(bytes)
    for(const mode of [false,undefined]){
      p.triggerPatterns=mode
      const back=round(p)
      expect(back.clips.map(c=>[c.start,c.offset,c.length])).toEqual([[2,14,2],[4,0,16],[20,0,16],[36,0,2]])
      expect(p.clips).toHaveLength(1)
      expect(p.clips[0]?.offset).toBe(14)
    }
    p.patterns[0]!.length=1
    clip.length=100001
    expect(()=>exportFlp(p)).toThrow(/repeated clips/)
  })
  it('maps track modes to rack and insert indexes, including group state, height and channel icon',()=>{
    const p=score()
    const source=p.channels[0]!
    source.icon=71
    p.tracks={
      1:{mode:'instrument',insert:1,channel:source.id,pattern:p.patterns[0]!.id,
        name:'Instrument',color:'#e6a863',icon:71,height:72,collapsed:true},
      2:{name:'Recording',color:'#2492fd',mode:'audio',insert:3,icon:20,grouped:true},
    }
    const out=round(p)
    expect(out.chaseNotes).toBe(false)
    expect(out.channels[0]!.icon).toBe(71)
    expect(out.tracks).toEqual({
      1:{...p.tracks[1],channel:out.channels[0]!.id,pattern:out.patterns[0]!.id,linkedMute:true,heightLock:true},
      2:{...p.tracks[2],linkedMute:true},
    })
    const second=makeChannel('osc3','Blank instrument',3)
    p.channels.push(second)
    p.tracks[3]={name:second.name,color:second.color,mode:'instrument',insert:3,channel:second.id,pattern:p.patterns[0]!.id}
    const blank=round(round(p))
    expect(blank.patterns.length).toBe(2)
    expect(blank.tracks?.[3]?.pattern).toBe(blank.patterns[1]!.id)
  })
  it('preserves fixed versus zoomed heights, mute locks and single-pattern content locks',()=>{
    const p=score()
    p.tracks={
      1:{name:'Fixed',color:'#ffeebb',height:16,heightLock:true,muteLock:true,pattern:p.patterns[0]!.id},
      2:{name:'Zoomed',color:'#995566',height:72,heightLock:false},
    }
    const {project,source}=openFlSource(exportFlp(p),'locks.flp')
    expect(project.tracks).toEqual({
      1:{...p.tracks[1],pattern:project.patterns[0]!.id},
      2:p.tracks[2],
    })
    const a=project.tracks![1]!,b=project.tracks![2]!
    delete a.pattern
    a.muteLock=false
    a.heightLock=false
    a.height=36
    b.heightLock=true
    b.height=97
    b.muteLock=true
    const again=importSequence(exportFlEdits(source,project),'locks.flp').project
    expect(again.tracks![1]).toEqual({name:'Fixed',color:'#ffeebb',height:36,heightLock:false})
    expect(again.tracks![2]).toEqual(b)
    b.pattern=project.patterns[0]!.id
    expect(()=>exportFlEdits(source,project)).toThrow(/Content locks/)
  })
  it('restores the active timeline and shared patterns, keeping tracks, markers and automation distinct',()=>{
    const p=score()
    p.markers=[{id:'a',step:4,name:'Main break',color:'#aaccee'},
      {id:'b',pattern:p.patterns[0]!.id,step:2,name:'Pattern cue',color:'#ccaabb'}]
    p.mutedTracks=[3]
    p.tracks={3:{name:'Dub',color:'#6ec2d9'}}
    p.automation=[curve('pan',2),curve('volume',3)]
    const title='Alternate '.padEnd(160,'A')
    createArrangement(p,title,true)
    p.markers!.find(m=>!m.pattern)!.name='Second break'
    p.mutedTracks=[]
    p.tracks![3]!.name='New take'
    p.clips[0]!.start=20
    p.clips[0]!.muted=true
    p.automation=[curve('pan',9),curve('separation',1)]
    createArrangement(p,'Silent')
    switchArrangement(p,arrangements(p)[1]!.id)
    const output=exportFlp(p)
    // One shared pan controller plus two distinct automation channels.
    expect(new DataView(output.buffer).getUint16(10,true)).toBe(4)
    const back=read(output)
    expect(arrangements(back).map(r=>r.name)).toEqual(['Main',title,'Silent'])
    expect(back.arrangement).toMatchObject({name:title,index:1})
    expect(back.clips[0]).toMatchObject({start:20,muted:true})
    expect(back.tracks![3]!.name).toBe('New take')
    expect(back.mutedTracks).toEqual([])
    expect(back.markers!.map(m=>m.name)).toEqual(['Second break','Pattern cue'])
    expect(back.automation.map(a=>a.target)).toEqual(['pan','separation'])
    expect(back.automation[0]!.clips![0]!.start).toBe(9)
    const main=back.alternates![0]!
    expect(main.clips[0]).toMatchObject({start:2,pattern:back.clips[0]!.pattern})
    expect(main.tracks).toEqual({3:{name:'Dub',color:'#6ec2d9'}})
    expect(main.mutedTracks).toEqual([3])
    expect(main.markers!.map(m=>m.name)).toEqual(['Main break'])
    expect(main.automation.map(a=>a.target)).toEqual(['pan','volume'])
    expect(main.automation[0]!.clips![0]!.start).toBe(2)
    expect(back.alternates![1]).toMatchObject({name:'Silent',automation:[],clips:[]})
    switchArrangement(back,back.alternates![1]!.id)
    const blank=round(back)
    expect(blank.arrangement).toMatchObject({name:'Silent',index:2})
    expect(blank.clips).toHaveLength(0)
    expect(blank.automation).toHaveLength(0)
    expect(blank.markers![0]!.pattern).toBe(blank.patterns[0]!.id)
  })
  it('exports audio sources used exclusively on another arrangement',()=>{
    const p=score()
    const c=p.channels[0]!
    c.voice='sample'
    c.sample='audio'
    c.audioClip=true
    c.duration=5
    p.clips[0]!.gain=.5
    createArrangement(p,'Empty')
    const back=read(writeFlp(p,new Map([[c.id,'Source.wav']])))
    expect(back.channels[0]!.audioClip).toBe(true)
    expect(back.clips).toHaveLength(0)
    expect(back.alternates![0]!.clips[0]).toMatchObject({gain:.5,length:12})
  })
  it('rejects excess layouts and out-of-range clips even on inactive timelines',()=>{
    const p=score()
    createArrangement(p,'Second')
    p.alternates![0]!.clips[0]!.start=1_000_000
    expect(()=>round(p)).toThrow(/million/)
    p.alternates=Array(32).fill(p.alternates![0]!)
    expect(()=>exportFlp(p)).toThrow(/arrangements/)
  })
})

describe('FL insert controls',()=>{
  it('matches signed separation, latency, effect flags and all three EQ controls',()=>{
    const p=score()
    const strip=p.inserts[1]!
    strip.bypass=true
    strip.name='Brass'
    strip.color='#ad7142'
    strip.icon=17
    strip.dock='right'
    strip.separator=true
    strip.invert=true
    strip.swap=true
    strip.latency=-3.4920635
    strip.separation=-.75
    strip.eq=defaultBands()
    Object.assign(strip.eq[0]!,{gain:18,frequency:10,width:0})
    Object.assign(strip.eq[1]!,{gain:-8.25,frequency:1234,width:.25})
    Object.assign(strip.eq[2]!,{gain:-18,frequency:16000,width:1})
    p.automation=[curve('separation'),curve('eq:0:gain'),curve('eq:1:frequency'),curve('eq:2:width')]
    const back=round(p)
    const restored=back.inserts[1]!
    expect(restored).toMatchObject({separation:-.75,invert:true,swap:true,bypass:true})
    expect(restored).toMatchObject({name:'Brass',color:'#ad7142',icon:17,dock:'right',separator:true})
    expect(restored.latency).toBeCloseTo(strip.latency,5)
    for(const [i,band] of strip.eq.entries()) {
      const read=restored.eq![i]!
      expect(read.gain).toBe(band.gain)
      expect(read.width).toBe(band.width)
      expect(Math.abs(read.frequency-band.frequency)).toBeLessThan(.1)
    }
    expect(back.automation.map(a=>a.target)).toEqual(p.automation.map(a=>a.target))
  })
})

describe('Layered piano-roll exchange',()=>{
  it('applies splits and transformations to FLP, destination scores and soloed MIDI',()=>{
    const p=score()
    const original=p.channels[0]!
    original.solo=true
    const destination=makeChannel('keys','Destination',2)
    p.channels.push(destination)
    const src=p.patterns[0]!
    const layer=emptyRack(original.id)
    layer.thru=false
    layer.branches=[{...branch(destination.id),high:65,transpose:7,gain:.5}]
    p.layers=[layer]
    src.notes.push(stepNote(original.id,6,71,1,.75))
    const back=round(p)
    expect(back.patterns[0]!.notes).toMatchObject([{pitch:67,velocity:.5,channel:back.channels[1]!.id}])
    const dest=read(exportFsc(p,src.id,destination.id))
    expect(dest.patterns[0]!.notes).toMatchObject([{pitch:67,velocity:.5}])
    const source=read(exportFsc(p,src.id,original.id))
    expect(source.patterns[0]!.notes.map(n=>n.pitch)).toEqual([60,71])
    const midi=importSequence(exportMidi(p,'pattern',src.id),'layer.mid').project
    expect(midi.patterns.flatMap(a=>a.notes)).toMatchObject([{pitch:67}])
    expect(src.notes[0]!.channel).toBe(original.id)
    original.muted=true
    expect(round(p).patterns[0]!.notes[0]!.muted).toBe(true)
  })
})
