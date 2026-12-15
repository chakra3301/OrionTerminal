// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { cloneAdditive, defaultAdditive } from './additive'
import { chTarget } from './automation'
import { cloneDefaults, planTrackClone, type CloneFlags } from './editorsClone'
import { linkAudioTrack, linkInstrumentTrack } from './editorsLinks'
import { placeAudio } from './media'
import { emptyProject, makeInsert, type Project } from './model'
import { parseProject } from './persistence'
import { addChannel, change, startHistory, stepNote, travel } from './project'
import { join } from './routingStacks'
import { makeImage } from './spectralImage'

function clone(p:Project,options:Partial<CloneFlags>={},tracks=[0]){
  const rows=new Set(tracks)
  const plan=planTrackClone(p,rows,{...cloneDefaults(p,rows),...options})
  if(typeof plan==='string')throw new Error(plan)
  const history=change(startHistory(p),plan.apply)
  if(history.error)throw new Error(history.error)
  const d=parseProject(JSON.parse(JSON.stringify(history.current)))
  expect(travel(history,false).current).toBe(p)
  return {plan,d}
}

function linked(){
  const p=emptyProject()
  const c=addChannel(p,'additive','Voice')
  const a=p.patterns[0]!
  a.notes.push(stepNote(c.id,0))
  a.rackLoop={enabled:true,mode:'advanced',points:{[c.id]:4}}
  a.events=[{id:'expression',insert:c.insert,target:'pan',points:[{step:2,value:.75}]}]
  p.markers=[{id:'key',color:'#78aabb',step:0,name:'G',key:{root:7,minor:false},pattern:a.id}]
  p.clips=[{id:'first',track:0,start:0,length:16,pattern:a.id,group:'pair'},
    {id:'second',track:0,start:16,length:16,pattern:a.id}]
  p.inserts[c.insert]!.effects[2]={type:'peak',enabled:true,amount:.4,mix:1}
  p.controllers=[{source:c.insert,slot:2,output:'peak',target:'volume',insert:c.insert}]
  linkInstrumentTrack(p,0,c.insert,c.id,a.id)
  p.tracks![1]={name:'Envelope',color:'#7744aa',grouped:true,height:16,heightLock:true,muteLock:true}
  p.automation=[{id:'expression',insert:c.insert,target:chTarget(c.id,'volume'),
    points:[{step:0,value:.7}],clips:[{id:'clip',track:1,start:0,length:16,group:'pair'}]}]
  return {p,c,a}
}

describe('Playlist track cloning',()=>{
  it('creates a single new score for repetitions and remaps timing, links, FX and controllers',()=>{
    const {p,c,a}=linked()
    const {plan,d}=clone(p)
    expect(plan.counts).toEqual({channels:1,patterns:1,buses:1,lanes:1})
    expect([...plan.rows]).toEqual([2,3])
    const t=d.tracks![2]!,voice=d.channels.find(ch=>ch.id===t.channel)!,bus=t.insert!
    const pattern=d.patterns[1]!
    expect(t).toMatchObject({mode:'instrument',name:'Voice #2',pattern:pattern.id,linkedMute:true})
    expect(voice.id).not.toBe(c.id)
    expect(voice.insert).toBe(bus)
    expect(d.inserts[bus]!.effects[2]).toEqual(p.inserts[c.insert]!.effects[2])
    expect(d.controllers?.[1]).toMatchObject({source:bus,insert:bus,slot:2,output:'peak'})
    expect(d.clips.slice(2).map(c=>c.pattern)).toEqual([pattern.id,pattern.id])
    expect(pattern.notes[0]!.channel).toBe(voice.id)
    expect(pattern.notes[0]!.id).not.toBe(a.notes[0]!.id)
    expect(pattern.events?.[0]).toMatchObject({insert:bus,target:'pan'})
    expect(pattern.rackLoop!.points).toEqual({[voice.id]:4})
    expect(d.markers?.[1]).toMatchObject({pattern:pattern.id,key:{root:7}})
    expect(d.tracks![3]).toMatchObject({grouped:true,height:16,heightLock:true,muteLock:true})
    expect(d.automation[0]!.clips).toHaveLength(1)
    expect(d.automation[1]).toMatchObject({insert:bus,target:chTarget(voice.id,'volume')})
    expect(d.automation[1]!.clips?.[0]).toMatchObject({track:3,group:d.clips[2]!.group})
    expect(d.clips[2]!.group).not.toBe('pair')
    expect(p.clips).toHaveLength(2)
    expect(p.channels).toHaveLength(1)
    expect(p.patterns[0]!.notes[0]!.channel).toBe(c.id)
  })
  it('supports shared generators, detached automation and an explicit quick copy',()=>{
    const {p,c,a}=linked()
    const {d,plan}=clone(p,{instruments:false,mixer:false})
    expect(plan.shared).toBe(true)
    expect(d.channels).toHaveLength(1)
    expect(d.patterns[1]!.notes[0]!.channel).toBe(c.id)
    expect(d.automation).toHaveLength(1)
    expect(d.automation[0]?.clips?.[1]?.points).toEqual(p.automation[0]!.points)
    expect(d.automation[0]?.clips?.[0]?.points).toBeUndefined()
    const copy=clone(p,{groups:false,mixer:false,instruments:false,patterns:false,automation:false})
    expect(copy.d.clips[2]).toMatchObject({track:2,pattern:a.id})
    expect(copy.d.patterns).toHaveLength(1)
    expect(copy.d.automation).toEqual(p.automation)
    expect(copy.d.tracks?.[2]?.mode).toBeUndefined()
    const noCurves=clone(p,{automation:false})
    expect(noCurves.d.automation).toEqual(p.automation)
    expect(noCurves.plan.rows.size).toBe(2)
  })
  it('owns each copied layer, child channel, macro target and additive image',()=>{
    const {p,c}=linked()
    c.additive=cloneAdditive(defaultAdditive)
    c.additive.parts[0]!.image={...makeImage(2,2,'Test'),pixels:'AgQGCA=='}
    const child=addChannel(p,'keys','Piano')
    join(p,c.id,child.id)
    p.layers![0]!.macros=[{name:'Blend',value:.3,links:[{target:child.id,field:'gain',from:0,to:1}]}]
    p.inserts[child.insert]!.route=c.insert
    const {d}=clone(p)
    const layer=d.layers![1]!
    expect(layer.source).toBe(d.tracks![2]!.channel)
    const dest=layer.branches[0]!.target
    expect(dest).not.toBe(child.id)
    expect(layer.macros[0]!.links[0]!.target).toBe(dest)
    const bus=d.channels.find(ch=>ch.id===dest)!.insert
    expect(d.inserts[bus]!.route).toBe(d.tracks![2]!.insert)
    expect(d.channels.find(ch=>ch.id===layer.source)!.additive).toEqual(c.additive)
  })
  it('can copy audio trims and settings independently of instrument patterns',()=>{
    const p=emptyProject()
    const c=placeAudio(p,{duration:2,sample:'data:audio/wav;base64,AAA=',filename:'Take.wav',peaks:[.4,.6]},{step:4,track:0})
    linkAudioTrack(p,0,c.insert,c.id)
    Object.assign(p.clips[0]!,{offset:1,fadeIn:1,fadeInCurve:-.4,gain:.75})
    const {d}=clone(p,{audio:true,mixer:false,instruments:false,patterns:false})
    const clip=d.clips[1]!
    expect(clip).toMatchObject({track:1,offset:1,fadeIn:1,fadeInCurve:-.4,gain:.75})
    expect(clip.pattern).not.toBe(p.clips[0]!.pattern)
    const id=d.patterns.find(a=>a.id===clip.pattern)!.notes[0]!.channel
    expect(id).not.toBe(c.id)
    expect(d.channels.find(t=>t.id===id)).toMatchObject({sample:c.sample,insert:c.insert,audioClip:true})
    expect(clone(p).d.tracks![1]).toMatchObject({mode:'audio',insert:p.inserts.length})
  })
  it('keeps auxiliary outputs and detector ordinals when one endpoint of a cable stays outside the clone',()=>{
    const {p,a,c}=linked()
    const layer=addChannel(p,'keys','Target')
    const external=addChannel(p,'kick','Ext')
    a.notes.push(stepNote(layer.id,0))
    const src=p.inserts[c.insert]!,dst=p.inserts[layer.insert]!
    src.sends=[{insert:layer.insert,amount:0},{insert:4,amount:0},{insert:5,amount:.4}]
    src.effects[0]={type:'flsend',enabled:true,mix:1,amount:.5,params:{sendBus:0}}
    src.effects[1]={type:'splitter',enabled:true,mix:1,amount:.5,params:{lowOut:2,midOut:1,highOut:0}}
    p.inserts[external.insert]!.sends=[{insert:layer.insert,amount:0}]
    dst.effects[0]={type:'vocodex',amount:.5,mix:1,enabled:true,params:{modBus:2,carrierBus:1}}
    const id='v3:'+'ab'.repeat(32)
    dst.sends=[{insert:4,amount:0}]
    dst.effects[1]={type:'native',amount:.5,mix:1,enabled:true,native:{
      id,name:'Aux',params:[],instance:'fixture-1',sidechain:{bus:1,insert:c.insert},outputs:[{bus:1,insert:4}]}}
    const snapshot=structuredClone(p)
    const {plan,d}=clone(p)
    const first=d.tracks![2]!.insert!,second=first+1
    const from=d.inserts[first]!,to=d.inserts[second]!
    expect(plan.extraSends).toBe(1)
    expect(from.sends).toEqual([{insert:second,amount:0},{insert:4,amount:0},{insert:5,amount:.4}])
    expect(from.effects[0]?.params?.sendBus).toBe(1)
    expect(from.effects[1]?.params).toEqual({lowOut:1,midOut:2,highOut:0})
    expect(to.effects[0]?.params).toEqual({modBus:1,carrierBus:2})
    expect(to.effects[1]!.native).toMatchObject({sidechain:{bus:1,insert:first},outputs:[{bus:1,insert:4}]})
    expect(to.effects[1]!.native!.instance).not.toBe('fixture-1')
    expect(d.inserts[external.insert]!.sends).toEqual([{insert:layer.insert,amount:0},{insert:second,amount:0}])
    expect(d.inserts[c.insert]!.sends).toEqual(src.sends)
    expect(d.inserts[layer.insert]!.effects[0]!.params).toEqual({modBus:2,carrierBus:1})
    expect(p).toEqual(snapshot)
    const plain=clone(p,{routing:false}).d
    expect(plain.inserts[first]!.sends).toBeUndefined()
    expect(plain.inserts[second]!.effects[1]!.native?.sidechain).toBeUndefined()
    expect(plain.inserts[external.insert]!.sends).toEqual(p.inserts[external.insert]!.sends)
  })
  it('does not activate disconnected effects on existing inputs',()=>{
    const {p,c}=linked()
    p.inserts[2]!.sends=[{insert:c.insert,amount:0}]
    p.inserts[2]!.effects[0]={type:'flsend',enabled:true,mix:1,amount:.5,params:{sendBus:1}}
    const rows=new Set([0])
    expect(planTrackClone(p,rows,cloneDefaults(p,rows))).toMatch(/unused sidechain or return/)
    expect(clone(p,{routing:false}).d.inserts[2]!.sends).toHaveLength(1)
  })
  it('does not silently discard markers or overwrite buses to satisfy limits',()=>{
    const {p}=linked()
    const rows=new Set([0]),flags=cloneDefaults(p,rows)
    const marker=p.markers![0]!
    p.markers=Array.from({length:1024},(_,i)=>({...marker,id:String(i)}))
    expect(planTrackClone(p,rows,flags)).toMatch(/markers/)
    p.markers=[]
    while(p.inserts.length<501)p.inserts.push(makeInsert(p.inserts.length))
    expect(planTrackClone(p,rows,flags)).toMatch(/500 inserts/)
  })
})
