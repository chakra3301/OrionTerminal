import { describe, expect, it } from 'vitest'
import { exportFlEdits, exportFlp, exportFsc, importSequence, inspectFlEdits, openFlSource } from './formats'
import { defaultBands } from './insertEq'
import { writeFlp } from './formatsFlWriter'
import { emptyProject, makeChannel } from './model'
import { change, removePattern, startHistory, travel } from './project'
import { parseProject } from './persistence'

const le=(n:number)=>[n&255,n>>>8&255,n>>>16&255,n>>>24]
const text=(s:string)=>[...new TextEncoder().encode(s)]
const block=(name:string,data:number[])=>[...text(name),...le(data.length),...data]
const header=block('FLhd',[0,0,1,0,96,0])
const note=[...le(0),33,74,0,0,...le(24),60,0,131,137,120,57,64,192,64,96,128,128]
const opaque=[213,9,76,43,201,3,1,2,3,4,5]
const extended=[172,...le(0xc0000042),4,130,231,12,34]
const foreign=block('KEEP',[1,9,44,79,24,183])
const version=[199,7,...text('25.2.0'),0]
const dual=()=>Uint8Array.from([
  ...header,...block('FLdt',[...version,156,...le(122000),11,64,65,3,0,224,24,...note,...extended]),...foreign,
  ...block('FLdt',[64,0,0,21,2,201,8,70,0,88,0,33,0,0,0,203,4,65,0,0,0,128,10,20,30,199,...opaque]),
  ...block('TAIL',[1,2,3,4]),
])
const index=(data:Uint8Array,needle:number[])=>data.findIndex((_,i)=>needle.every((v,j)=>data[i+j]===v))

function example(){
  const p=emptyProject()
  const c=makeChannel('osc3','Source',1)
  p.channels.push(c)
  const pat=p.patterns[0]!
  pat.notes.push({id:'a',channel:c.id,start:0,length:8,pitch:60,velocity:.8})
  p.clips.push({id:'clip',start:0,length:16,track:1,pattern:pat.id})
  const strip=p.inserts[1]!
  strip.effects[0]={type:'balance',amount:.5,mix:1,params:{pan:0,volume:.5},enabled:true}
  strip.eq=defaultBands()
  strip.separation=.25
  return openFlSource(exportFlp(p),'original.flp')
}

describe('Source-preserving FLP edits',()=>{
  it('keeps inactive controllers silent, uses a distinct Wasp surrogate and retains all opaque states',()=>{
    const record=(name:string,i:number)=>{
      const encoded=[...name+'\0'].flatMap(c=>[c.charCodeAt(0),0])
      return [64,i,0,21,2,201,encoded.length,...encoded,212,2,0,0,...opaque]
    }
    const raw=Uint8Array.from([...header,...block('FLdt',[...version,156,...le(120000),
      ...record('Wasp',0),...record('Wasp XT',1),...record('Fruity Dance',2),...record('Fruity Voltage Controller',3)])])
    const {source,project,warnings}=openFlSource(raw,'archive.flp')
    expect(project.channels.map(c=>c.voice)).toEqual(['osc3','osc3','sample','sample'])
    expect(warnings.join(' ')).toContain('substitute Three Oscillator')
    const rewritten=importSequence(exportFlp(project),'exchange.flp').project
    expect(rewritten.channels[0]!.source).toBe('3x Osc')
    project.bpm=133
    const expected=raw.slice()
    expected.set(le(133000),index(raw,[156,...le(120000)])+1)
    expect(exportFlEdits(source,project)).toEqual(expected)
    project.channels[0]!.osc3!.oscillators[0]!.fine++
    expect(()=>exportFlEdits(source,project)).toThrow()
  })
  it('preserves marker kinds and paired loop + meter records while inserting new cues',()=>{
    const initial=example().project
    initial.markers=[
      {id:'pair',name:'Break',step:8,color:'#d4b673',signature:{numerator:3,denominator:4},songLoop:true},
      {id:'note',name:'Score',step:2,color:'#d4b673',pattern:initial.patterns[0]!.id},
    ]
    const {project,source}=openFlSource(exportFlp(initial),'cue.flp')
    const pair=project.markers!.find(m=>m.songLoop)!
    Object.assign(pair,{name:'Coda',step:12,key:{root:7,minor:false}})
    pair.signature!.numerator=5
    project.markers!.find(m=>m.pattern)!.name='Cue'
    project.markers!.push({id:'start',name:'Lead in',step:4,color:'#d4b673'})
    const back=importSequence(exportFlEdits(source,project),'edited.flp').project
    expect(back.markers).toHaveLength(3)
    expect(back.markers!.find(m=>m.songLoop)).toMatchObject({name:'Coda',step:12,key:{root:7,minor:false},
      signature:{numerator:5,denominator:4}})
    expect(back.markers!.find(m=>m.pattern)?.name).toBe('Cue')
    expect(back.markers!.find(m=>m.step===4)?.name).toBe('Lead in')
  })
  it('uses field ownership at an insertion boundary shared by two pattern groups',()=>{
    const {source,project}=example()
    const original=project.patterns[0]!
    project.patterns.push({...original,name:'Ending',id:'ending',notes:[]})
    project.markers=[{id:'new-marker',name:'Ending soon',step:4,color:'#d4b673',pattern:original.id}]
    const back=importSequence(exportFlEdits(source,project),'edited.flp').project
    expect(back.markers![0]!.pattern).toBe(back.patterns[0]!.id)
  })
  it('removes canonical clips, but refuses deletion of hidden Playlist flags',()=>{
    const {project,source}=example()
    const original=exportFlEdits(source,project)
    project.clips=[]
    const edited=exportFlEdits(source,project)
    expect(importSequence(edited,'edited.flp').project.clips).toEqual([])
    expect(edited.length).toBe(original.length-32)
    const at=index(original,[233,32,0,0,0,0,0,80,1,80])
    expect(at).toBeGreaterThan(0)
    original[at+2+14]=1
    const unsafe=openFlSource(original,'grouped.flp')
    unsafe.project.clips=[]
    expect(()=>exportFlEdits(unsafe.source,unsafe.project)).toThrow(/native metadata/)
  })
  it('edits supported instrument controls in place while preserving unrelated data',()=>{
    const {project,source}=example()
    const original=exportFlEdits(source,project)
    const osc=project.channels[0]!.osc3!.oscillators[0]!
    osc.coarse=7
    osc.wave='Square'
    osc.invert=true
    const edited=exportFlEdits(source,project)
    // Four signed coarse bytes (-12 to 7), one waveform byte, one switch.
    expect(edited.filter((n,i)=>n!==original[i]).length).toBe(6)
    const round=importSequence(edited,'changed.flp').project
    expect(round.channels[0]!.osc3!.oscillators[0]).toMatchObject({coarse:7,wave:'Square',invert:true})
    osc.wave='Pulse'
    expect(()=>exportFlEdits(source,project)).toThrow(/original instruments/)
  })
  it('patches original normalized controls but rejects a changed generator profile',()=>{
    const p=emptyProject()
    const c=makeChannel('mini','Mini',1)
    c.mini=new Array(43).fill(.5)
    p.channels.push(c)
    const {source,project}=openFlSource(exportFlp(p),'mini.flp')
    const controls=project.channels[0]!.mini!
    controls[0]=.125
    controls[5]=.75
    const edited=exportFlEdits(source,project)
    expect(importSequence(edited,'changed.flp').project.channels[0]!.mini).toEqual(controls)
    project.channels[0]!.tune+=1
    const tuned=importSequence(exportFlEdits(source,project),'tuned.flp').project.channels[0]!
    expect(tuned.tune).toBe(project.channels[0]!.tune)
    expect(tuned.mini).toEqual(project.channels[0]!.mini)
    project.channels[0]!.cutoff=3000
    expect(()=>exportFlEdits(source,project)).toThrow(/original instruments/)
  })
  it('inserts and reorders scores and retargets clips without renumbering unrelated content',()=>{
    const {project,source}=example()
    const baseline=exportFlEdits(source,project)
    const existing=project.patterns[0]!
    const c=project.channels[0]!.id
    const first={...existing,id:'added',name:'Upbeat',notes:[
      {id:'new-note',channel:c,start:1,length:3,pitch:70,velocity:.75}],
      rackLoop:{enabled:true,mode:'advanced' as const,points:{[c]:4}}}
    project.patterns.unshift(first)
    project.clips.push({id:'second',start:16,length:8,offset:2,track:2,pattern:first.id})
    const round=()=>importSequence(exportFlEdits(source,project),'edited.flp').project
    const p=round()
    expect(p.patterns.map(pattern=>pattern.name)).toEqual(['Upbeat',existing.name])
    expect(p.patterns[0]!.notes[0]).toMatchObject({start:1,length:3,pitch:70,velocity:.75})
    expect(p.patterns[0]!.rackLoop?.points[p.channels[0]!.id]).toBe(4)
    expect(p.clips[0]!.pattern).toBe(p.patterns[1]!.id)
    expect(p.clips[1]).toMatchObject({start:16,length:8,track:2,offset:2,pattern:p.patterns[0]!.id})
    project.clips[0]!.pattern=first.id
    const q=round()
    expect(q.clips[0]!.pattern).toBe(q.patterns[0]!.id)
    project.patterns.shift()
    project.clips.pop()
    project.clips[0]!.pattern=existing.id
    expect(exportFlEdits(source,project)).toEqual(baseline)
  })
  it('removes a complete score across arrangements and restores the exact source on undo',()=>{
    const {project:p}=example()
    const first=p.patterns[0]!
    first.name='Delete'
    first.events=[{id:'event',target:'pan',insert:1,points:[{step:2,value:.7}]}]
    first.rackLoop={enabled:true,mode:'advanced',points:{[p.channels[0]!.id]:4}}
    const clip={...p.clips[0]!,id:'two',start:16,pattern:'keep'}
    p.patterns.push({...first,id:'keep',name:'Keep',events:undefined,rackLoop:undefined,
      notes:[{...first.notes[0]!,id:'survivor',pitch:65}]})
    p.clips.push(clip)
    p.alternates=[{id:'alt',name:'B',clips:p.clips.map(c=>({...c,id:c.id+'-alt'})),automation:[],mutedTracks:[]}]
    const bytes=Uint8Array.from([...exportFlp(p),...foreign])
    const {project,source}=openFlSource(bytes,'input.flp')
    const modified=change(startHistory(project),draft=>{
      removePattern(draft,draft.patterns[0]!.id)
      draft.clips[0]!.track=5
      draft.patterns[0]!.notes[0]!.start=4
    })
    const edited=exportFlEdits(source,modified.current)
    expect(index(edited,foreign)).toBeGreaterThan(0)
    expect(index(edited,[67,2,0])).toBeGreaterThan(0)
    const q=importSequence(edited,'new.flp').project
    expect(q.patterns).toMatchObject([{name:'Keep',notes:[{start:4,pitch:65}]}])
    expect(q.clips).toMatchObject([{pattern:q.patterns[0]!.id,track:5,start:16}])
    expect(q.alternates![0]!.clips).toMatchObject([{pattern:q.patterns[0]!.id,start:16}])
    const undo=travel(modified,false)
    expect(exportFlEdits(source,undo.current)).toEqual(bytes)
    expect(exportFlEdits(source,travel(undo,true).current)).toEqual(edited)
  })

  it('rejects removing scores with hidden metadata or unknown controller events',()=>{
    const cleanNote=[...le(0),0,64,0,0,...le(24),...le(60),120,0,64,0,64,100,128,128]
    for(const extra of [[172,...le(7),1],[223,12,...le(0),...le(0x7c058123),...le(65)],[157,...le(1)],[91,0,1]]){
      const bytes=Uint8Array.from([...header,...block('FLdt',[
        ...version,156,...le(120000),65,1,0,224,24,...cleanNote,...extra,65,2,0,224,24,...cleanNote,64,0,0,21,0,
      ])])
      const {project,source}=openFlSource(bytes,'hidden.flp')
      expect(project.patterns.length).toBe(2)
      removePattern(project,project.patterns[0]!.id)
      expect(project.patterns.length).toBe(1)
      expect(()=>exportFlEdits(source,project),'unknown event '+extra[0]).toThrow(/hidden events/)
    }
  })

  it('creates score and Playlist events in a legacy empty template with an implicit arrangement',()=>{
    const row=[...le(1),...new Array<number>(45).fill(0)]
    row[12]=1
    const data=Uint8Array.from([...header,...block('FLdt',[
      199,7,...text('11.0.4'),0,156,...le(120000),67,1,0,65,1,0,64,0,0,21,0,
      192,5,...text('Kick'),0,238,49,...row,
    ]),...foreign])
    const {project,source}=openFlSource(data,'template.flp')
    const first=project.patterns[0]!
    const note={id:'hit',channel:project.channels[0]!.id,start:0,length:1,pitch:60,velocity:.75}
    first.notes.push(note)
    project.patterns.push({...first,id:'b',length:16,name:'Next',notes:[{...note,id:'hit-b',pitch:65}]})
    project.clips.push({id:'intro',pattern:'b',track:0,start:0,length:16})
    const edited=exportFlEdits(source,project)
    const q=importSequence(edited,'edited.flp').project
    expect(edited.slice(-foreign.length)).toEqual(Uint8Array.from(foreign))
    expect(q.patterns.map(p=>p.notes[0]?.pitch)).toEqual([60,65])
    expect(q.patterns[1]?.name).toBe('Next')
    expect(q.clips[0]).toMatchObject({pattern:q.patterns[1]!.id,track:0,start:0,length:16})
  })
  it('fills empty piano rolls and adds the first clip to a Playlist',()=>{
    const p=emptyProject()
    p.channels.push(makeChannel('osc3','Empty',1))
    const {project,source}=openFlSource(exportFlp(p),'empty.flp')
    const pattern=project.patterns[0]!
    pattern.notes.push({id:'one',channel:project.channels[0]!.id,start:2,length:4,pitch:80,velocity:.5})
    project.clips.push({id:'now',pattern:pattern.id,start:0,length:16,track:0})
    const q=importSequence(exportFlEdits(source,project),'edited.flp').project
    expect(q.patterns[0]!.notes[0]).toMatchObject({start:2,length:4,pitch:80})
    expect(q.clips[0]!.pattern).toEqual(q.patterns[0]!.id)
  })
  it('assigns mixer outputs, group indexes and compact rows without rewriting generator states',()=>{
    const p=emptyProject()
    const a=makeChannel('osc3','Bass',1),b=makeChannel('osc3','Keys',2)
    a.bendRange=3
    b.rackGroup='Old group'
    p.channels.push(a,b)
    p.tracks={0:{name:a.name,mode:'instrument',color:a.color,channel:a.id,insert:1,pattern:p.patterns[0]!.id}}
    const {project,source}=openFlSource(exportFlp(p),'rack.flp')
    const old=exportFlEdits(source,project)
    const ch=project.channels[0]!
    ch.insert=2
    project.tracks![0]!.insert=2
    ch.zipped=true
    ch.rackGroup='New group'
    ch.ignoreMasterPitch=true
    project.channels[1]!.rackGroup='Second'
    const q=importSequence(exportFlEdits(source,project),'edited.flp').project
    expect(q.channels[0]).toMatchObject({zipped:true,rackGroup:'New group',insert:2,ignoreMasterPitch:true})
    expect(q.channels[0]!.osc3).toEqual(ch.osc3)
    expect(q.channels[1]!.rackGroup).toBe('Second')
    expect(q.tracks?.[0]).toMatchObject({insert:2,channel:q.channels[0]!.id})
    project.tracks![0]!.insert=3
    expect(()=>exportFlEdits(source,project)).toThrow(/same rack channel/)
    expect(importSequence(old,'original.flp').project.channels[0]!.insert).toBe(1)
  })
  it('edits native sampler controls and the existing volume envelope without touching paths or unrelated flags',()=>{
    const p=emptyProject()
    const c=makeChannel('sample','Hit',1)
    c.sampler={cut:4,cutBy:3,root:48,decay:.1,hold:.05,sustain:.5}
    c.sampleStart=.1
    c.sampleEnd=.8
    p.channels.push(c)
    const bytes=writeFlp(p,new Map([[c.id,'Hit.wav']]),new Set([c.id]))
    const at=index(bytes,[22,1,70,0,0])
    expect(at).toBeGreaterThan(0)
    bytes[at+3]=64
    const {project,source}=openFlSource(bytes,'hit.flp')
    const hit=project.channels[0]!
    expect(hit.sampler).toMatchObject({root:48,cut:4,cutBy:3})
    Object.assign(hit,{sampleStart:.25,sampleEnd:.75,normalize:true,reverse:true,tune:-2.35,attack:.05,release:.42})
    Object.assign(hit.sampler!,{cut:2,root:60,sustain:.75,hold:.07,decay:.12})
    const data=exportFlEdits(source,project)
    expect(data.length).toBe(bytes.length)
    expect(data[at+3]).toBe(66)
    const edited=importSequence(data,'hit.flp').project.channels[0]!
    expect(edited).toMatchObject({source:'Hit.wav',sampleStart:.25,sampleEnd:.75,normalize:true,reverse:true,tune:-2.35})
    expect(edited.sampler).toMatchObject({cut:2,cutBy:3,sustain:.75})
    expect(edited.sampler!.root??60).toBe(60)
    expect(edited.attack).toBeCloseTo(.05,3)
    expect(edited.release).toBeCloseTo(.42,3)
    expect(edited.sampler!.hold).toBeCloseTo(.07,3)
    expect(edited.sampler!.decay).toBeCloseTo(.12,3)
    hit.sampler!.time=2
    expect(importSequence(exportFlEdits(source,project),'timed.flp').project.channels[0]?.sampler?.time).toBe(2)
    hit.sampler!.mode='stretch'
    expect(()=>exportFlEdits(source,project)).toThrow(/cannot represent this mode/)
  })
  it('applies source effect edits and bypass to the addressed slot only',()=>{
    const {project,source}=example()
    const fx=project.inserts[1]!.effects[0]!
    const baseline=exportFlEdits(source,project)
    fx.params!.volume=.75
    fx.params!.pan=-.5
    fx.enabled=false
    fx.mix=.25
    const edited=exportFlEdits(source,project)
    const q=importSequence(edited,'edited.flp').project
    expect(q.inserts[1]!.effects[0]).toMatchObject({mix:.25,enabled:false,params:{volume:.75,pan:-.5}})
    expect(edited.length).toBe(baseline.length)
    expect(edited.filter((n,i)=>n!==baseline[i]).length).toBeLessThanOrEqual(9)
  })
  it('keeps the raw automation envelope trailer and edits curve, timing, offset and linked placements',()=>{
    const initial=example().project
    initial.automation=[{id:'lane',target:'pan',insert:1,points:[{step:0,value:.1},{step:16,value:.9}],
      clips:[{id:'a',start:0,length:16,track:3}]}]
    const original=exportFlp(initial)
    const raw=Uint8Array.from([...original,...foreign])
    const {source,project}=openFlSource(raw,'lane.flp')
    const lane=project.automation[0]!,clip=lane.clips![0]!
    lane.points.splice(1,0,{step:7,value:.45,shape:'hold'})
    Object.assign(lane.points[0]!,{shape:'curve',tension:.375,value:.25})
    Object.assign(clip,{start:8,offset:1,length:12,track:4,muted:true})
    lane.clips!.push({...clip,id:'new-placement',start:24,muted:false})
    const edited=exportFlEdits(source,project)
    expect(edited.length).toBe(raw.length+24+32)
    expect(index(edited,foreign)).toBeGreaterThan(0)
    const back=importSequence(edited,'lane.flp').project.automation[0]!
    expect(back.points).toMatchObject([{step:0,value:.25,shape:'curve',tension:.375},
      {step:7,value:.45,shape:'hold'},{step:16,value:.9}])
    expect(back.clips).toMatchObject([{start:8,offset:1,length:12,track:4,muted:true},
      {start:24,offset:1,length:12,track:4,muted:false}])
    clip.points=structuredClone(lane.points)
    expect(()=>exportFlEdits(source,project)).toThrow(/original sources/)
  })
  it('does not overwrite a curve shared with another arrangement',()=>{
    const initial=example().project
    const lane={id:'lane',target:'volume' as const,insert:1,points:[{step:0,value:.2},{step:16,value:.4}],
      clips:[{id:'a',start:0,length:16,track:3}]}
    initial.automation=[lane]
    initial.alternates=[{id:'alt',name:'Another',clips:[],mutedTracks:[],
      automation:[{...lane,id:'lane2',clips:[{...lane.clips[0]!,id:'b'}]}]}]
    const raw=exportFlp(initial)
    const {source,project}=openFlSource(raw,'shared.flp')
    project.automation[0]!.points[0]!.value=.6
    // Exchange files may keep sources independent. In that case prove
    // the inactive arrangement still has its original value.
    const report=inspectFlEdits(source,project)
    if(report.blocked.length)expect(report.blocked.join(' ')).toMatch(/unambiguous envelope/)
    else {
      const q=importSequence(exportFlEdits(source,project),'shared.flp').project
      expect(q.alternates![0]!.automation[0]!.points[0]!.value).toBeCloseTo(.2)
    }
  })
  it('adds, changes and removes loop controls while preserving opaque chunks and channel index pairs',()=>{
    const {source,project}=openFlSource(dual(),'test.flp')
    const id=project.channels[0]!.id
    const p=project.patterns[0]!
    p.rackLoop={enabled:true,mode:'advanced',points:{[id]:5}}
    p.notes[0]!.rackStep=p.notes[0]!.id
    project.playTruncated=true
    const bytes=exportFlEdits(source,project)
    for(const needle of [opaque,extended,foreign,[30,1],[160,...le(0),161,...le(5)],[26,1,162,...le(2)]])
      expect(index(bytes,needle)).toBeGreaterThan(0)
    const changed=openFlSource(bytes,'updated.flp')
    const q=changed.project.patterns[0]!,channel=changed.project.channels[0]!.id
    expect(q.rackLoop).toEqual({enabled:true,mode:'advanced',points:{[channel]:5}})
    expect(q.notes[0]!.rackStep).toBe(q.notes[0]!.id)
    expect(changed.project.playTruncated).toBe(true)
    expect(exportFlEdits(changed.source,changed.project)).toEqual(bytes)
    q.rackLoop={enabled:false,mode:'all',points:{[channel]:'beat'}}
    const updated=exportFlEdits(changed.source,changed.project)
    expect(index(updated,[160,...le(0),161,...le(-2)])).toBeGreaterThan(0)
    expect(index(updated,[26,0,162,...le(1)])).toBeGreaterThan(0)
    delete q.rackLoop
    const removed=exportFlEdits(changed.source,changed.project)
    for(const needle of [opaque,extended,foreign])expect(index(removed,needle)).toBeGreaterThan(0)
    expect(importSequence(removed,'removed.flp').project.patterns[0]!.rackLoop).toBeUndefined()
  })
  it('preserves source-specific step sentinels and rejects ambiguous point edits',()=>{
    const events=[...version,65,1,0,224,24,...note.slice(0,8),...le(-1),...note.slice(12),
      160,...le(0),161,...le(-1),160,...le(0),161,...le(-2),64,0,0,21,0]
    const raw=Uint8Array.from([...header,...block('FLdt',events)])
    const {source,project}=openFlSource(raw,'ambiguous.flp')
    const n=project.patterns[0]!.notes[0]!
    expect(n).toMatchObject({length:1,rackStep:n.id})
    n.pitch=71
    expect(index(exportFlEdits(source,project),[...le(-1),71])).toBeGreaterThan(0)
    delete project.patterns[0]!.rackLoop
    expect(()=>exportFlEdits(source,project)).toThrow(/unambiguous/)
  })
  it('round trips unknown chunks and extended tags byte-for-byte, keeping buffers private',()=>{
    const sourceBytes=dual()
    const {source,project}=openFlSource(sourceBytes,'edited.flp')
    sourceBytes.fill(0)
    expect(inspectFlEdits(source,project)).toEqual({supported:[],blocked:[]})
    const clean=exportFlEdits(source,project)
    expect(clean).toEqual(dual())
    clean.fill(0)
    expect(exportFlEdits(source,project)).toEqual(dual())
    expect(()=>exportFlEdits({...source},project)).toThrow(/Reopen/)
    expect(()=>openFlSource(exportFsc(project,project.patterns[0]!.id,project.channels[0]!.id),'score.fsc')).toThrow(/standalone/)
  })
  it('resizes multiple FLdt chunks, preserves opaque state and reserved note/colour bits, and reparses after a length-prefix transition',()=>{
    const {source,project}=openFlSource(dual(),'demo.flp')
    project.channels[0]!.name='🎹'.repeat(33)
    project.channels[0]!.color='#aabbcc'
    const pat=project.patterns[0]!
    pat.name='Longer name'
    const original=pat.notes[0]!
    original.pitch=67
    original.slide=true
    original.color=3
    original.muted=true
    for(let i=1;i<7;i++)pat.notes.push({...original,id:'n'+i,start:i,pitch:71})
    const result=exportFlEdits(source,project)
    for(const token of [opaque,extended,foreign,block('TAIL',[1,2,3,4]),[128,170,187,204,199]])expect(index(result,token)).toBeGreaterThan(0)
    expect(index(result,[224,168,1,...le(0),41,74,0,0,...le(24),67,0,131,137,120,57,64,227])).toBeGreaterThan(0)
    const back=parseProject(importSequence(result,'test.flp').project)
    expect(back.channels[0]).toMatchObject({name:project.channels[0]!.name,color:'#aabbcc'})
    expect(back.patterns[0]!.name).toBe('Longer name')
    expect(back.patterns[0]!.notes).toHaveLength(7)
    expect(back.patterns[0]!.notes[0]).toMatchObject({pitch:67,muted:true,slide:true,color:3})
    expect(exportFlEdits(source,project)).toEqual(result)
    pat.notes=pat.notes.slice(-1)
    expect(importSequence(exportFlEdits(source,project),'test').project.patterns[0]!.notes).toHaveLength(1)
  })
  it('keeps independent source state through history edits and retains plugin state while changing compatible mix and clip fields',()=>{
    const {source,project}=example()
    const next=change(startHistory(project),p=>{
      p.name='Edit'
      p.bpm=94.5
      p.masterPitch=-2
      p.swing=.375
      Object.assign(p.channels[0]!,{muted:true,pan:.25,volume:.5})
      Object.assign(p.inserts[1]!,{name:'Longer mixer name',color:'#996622',icon:3,muted:true,solo:true,
        swap:true,invert:true,bypass:true,separator:true,dock:'right',latency:-21.25,separation:-.25,pan:.5,volume:.75})
      p.inserts[1]!.eq![2]!.gain=-3
      Object.assign(p.clips[0]!,{start:16,length:8,offset:2,track:2,muted:true})
    }).current
    const result=inspectFlEdits(source,next)
    expect(result.blocked).toEqual([])
    expect(result.supported).toContain('Playlist clip settings')
    const back=parseProject(importSequence(exportFlEdits(source,next),'reopened').project)
    expect(back).toMatchObject({name:'Edit',bpm:94.5,masterPitch:-2,swing:.375})
    expect(back.inserts[1]).toEqual(next.inserts[1])
    expect(back.channels[0]).toMatchObject({muted:true,pan:.25,volume:.5,osc3:project.channels[0]!.osc3})
    expect(back.clips[0]).toMatchObject({start:16,length:8,offset:2,track:2,muted:true})
    expect(inspectFlEdits(source,project).supported).toEqual([])
  })
  it('keeps empty guide channels silent and playable after a sample is assigned',()=>{
    for(const type of [0,3,5]){
      const bytes=Uint8Array.from([...header,...block('FLdt',[
        ...version,65,1,0,224,24,...note,64,0,0,21,type,
      ])])
      const {source,project}=openFlSource(bytes,'guides.flp')
      expect(project.channels[0]!.voice).toBe('sample')
      expect(project.channels[0]!.sample).toBeUndefined()
      expect(project.patterns[0]!.notes).toHaveLength(1)
      expect(exportFlEdits(source,project)).toEqual(bytes)
    }
  })

  it('provides an editable TS404 approximation while retaining the original E210 state',()=>{
    const state=[...le(-12),...new Array(128).fill(0)]
    const body=block('FLdt',[...version,156,...le(120000),64,0,0,21,1,210,132,1,...state])
    const raw=Uint8Array.from([...header,...body])
    const {project:p,source,warnings}=openFlSource(raw,'acid.flp')
    expect(warnings.join(' ')).toContain('TS404 uses an approximate')
    expect(p.channels[0]).toMatchObject({voice:'transistor',source:'TS404',transistor:{sequencer:false}})
    p.bpm=125
    expect(index(exportFlEdits(source,p),state)).toBeGreaterThan(0)
    const preset=Uint8Array.from([...block('FLhd',[32,0,1,0,96,0]),...body])
    expect(importSequence(preset,'acid.fst').project.channels[0]!.voice).toBe('transistor')
  })

  it('recovers FL 11 channel steps, ignoring stale levels, off steps and duplicate score rows',()=>{
    const legacy=(producer:string)=>Uint8Array.from([...header,...block('FLdt',[
      199,7,...text(producer),0,156,...le(120000),
      65,2,0,224,24,...note,64,0,0,21,0,
      65,1,0,91,0,1,72,4,90,92,4,45,91,4,1,72,6,95,91,8,1,91,8,0,
      65,2,0,91,1,1,91,2,1,
    ])])
    const bytes=legacy('11.1.0')
    const {source,project:p,warnings}=openFlSource(bytes,'steps.flp')
    expect(p.patterns[0]!.notes).toMatchObject([
      {start:0,pitch:60,length:1,velocity:100/128},{start:4,pitch:45,length:1,velocity:90/128},
    ])
    expect(p.patterns[0]!.notes.every(n=>n.rackStep===n.id)).toBe(true)
    expect(p.patterns[1]!.notes).toHaveLength(1)
    expect(warnings.join(' ')).toContain('FL 11 step hits')
    expect(exportFlEdits(source,p)).toEqual(bytes)
    p.patterns[0]!.notes.pop()
    expect(()=>exportFlEdits(source,p)).toThrow(/original, single-block/)
    expect(importSequence(legacy('20.9.0'),'later.flp').project.patterns).toHaveLength(1)
  })

  it('allows a legacy event destination only when corroborated by its mixer initialization',()=>{
    const row=[236,8,...le(0),...le(0)]
    const bytes=Uint8Array.from([...header,...block('FLdt',[
      199,7,...text('11.0.4'),0,156,...le(120000),65,1,0,224,24,...note,
      64,0,0,21,0,...row,...row,225,12,...le(0),...le(0x20001fc1),...le(0),
    ]),...foreign])
    const {source,project:p}=openFlSource(bytes,'legacy.flp')
    const pattern=p.patterns[0]!
    pattern.events=[{id:'pan',insert:0,target:'pan',points:[{step:2,value:.75}]}]
    const edited=exportFlEdits(source,p)
    expect(index(edited,foreign)).toBeGreaterThan(0)
    expect(importSequence(edited,'legacy.flp').project.patterns[0]!.events).toMatchObject([
      {target:'pan',insert:0,points:[{step:2,value:.75}]},
    ])
    pattern.events[0]!.points[0]!.step=pattern.length
    expect(()=>exportFlEdits(source,p)).toThrow(/inferred length/)
    pattern.events[0]!.target='volume'
    expect(()=>exportFlEdits(source,p)).toThrow(/New pattern event/)
  })
  it('edits and removes original controller lanes while keeping unknown raw events and unedited lanes',()=>{
    const opaque=[...le(72),...le(0x7c058123),...le(-9031)]
    const controls=[...le(0),...le(0),...le(8000),...opaque,...le(120),...le(1),...le(11200)]
    const bytes=Uint8Array.from([...header,...block('FLdt',[...version,156,...le(120000),65,1,0,223,controls.length,
      ...controls,224,24,...note,64,0,0,21,0])])
    const {source,project}=openFlSource(bytes,'pattern.flp')
    const pattern=project.patterns[0]!
    expect(pattern.events).toHaveLength(2)
    expect(exportFlEdits(source,project)).toEqual(bytes)
    const v=pattern.events![0]!
    v.points=[{step:1,value:.8,shape:'hold'},{step:5,value:.4,shape:'hold'}]
    const changed=exportFlEdits(source,project)
    expect(index(changed,opaque)).toBeGreaterThan(0)
    expect(index(changed,[...le(120),...le(1),...le(11200)])).toBeGreaterThan(0)
    const events=importSequence(changed,'round.flp').project.patterns[0]!.events!
    expect(events.find(a=>a.target.endsWith(':volume'))!.points).toEqual(v.points)
    pattern.events=pattern.events!.slice(1)
    const after=exportFlEdits(source,project)
    expect(index(after,opaque)).toBeGreaterThan(0)
    expect(importSequence(after,'round.flp').project.patterns[0]!.events).toHaveLength(1)
    pattern.events.push({...v,id:'different'})
    expect(()=>exportFlEdits(source,project)).toThrow(/New pattern event/)
  })
  it('rejects incompatible edits atomically and preserves automation events, regions and originals',()=>{
    const {source,project}=example()
    const original=exportFlEdits(source,project)
    const changed=structuredClone(project)
    changed.bpm=90
    changed.inserts[1]!.effects[0]=null
    changed.channels[0]!.release=.317
    changed.automation.push({id:'new',target:'pan',insert:1,points:[{step:0,value:.5}]})
    changed.clips[0]!.group='new-group'
    const report=inspectFlEdits(source,changed)
    expect(report.supported).toContain('Tempo')
    expect(report.blocked.join(' ')).toMatch(/Effect slots.*Playlist edits/)
    expect(report.blocked).toHaveLength(4)
    expect(()=>exportFlEdits(source,changed)).toThrow(/Automation/)
    expect(exportFlEdits(source,project)).toEqual(original)
  })
  it('treats same-name local sample relinking as playback only, and rejects replacements',()=>{
    const name=[...'snare.wav\0'].flatMap(c=>[c.charCodeAt(0),0])
    const original=Uint8Array.from([...header,...block('FLdt',[...version,156,...le(130000),64,0,0,21,0,196,name.length,...name])])
    const {source,project}=openFlSource(original,'original.flp')
    const c=project.channels[0]!
    Object.assign(c,{voice:'sample',source:'SNARE.wav',duration:.25,peaks:[.5],sample:'data:audio/wav;base64,QUJD'})
    expect(exportFlEdits(source,project)).toEqual(original)
    c.source='kick.wav'
    expect(()=>exportFlEdits(source,project)).toThrow(/samples/i)
  })
})
