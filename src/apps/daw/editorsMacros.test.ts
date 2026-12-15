// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'
import { chTarget } from './automation'
import { audioMacro, organizeTracks, projectMacros, trackSummary, unusedChannels } from './editorsMacros'
import { setTrack } from './editorsTracks'
import { placeAudio } from './media'
import { emptyProject, makeChannel, makePattern, uid } from './model'
import { parseProject } from './persistence'
import { change, newProject, startHistory, stepNote, travel } from './project'
import { branch, emptyRack } from './routingLayers'

describe('Tools menu macros',()=>{
  it('selects only channels with no scores, placements, event control or layer routing across the project',()=>{
    const p=newProject()
    while(p.channels.length<10)p.channels.push(makeChannel('kick','Kick',1))
    const id=(index:number)=>p.channels[index]!.id
    const target=(n:number)=>({id:uid(),insert:p.channels[n]!.insert,target:chTarget(id(n),'volume'),points:[{step:0,value:.2}]})
    const rack=emptyRack(id(0))
    rack.branches=[branch(id(1))]
    p.layers=[rack]
    p.patterns.push({...makePattern(2),notes:[{...stepNote(id(2),1),muted:true}],events:[target(3)]})
    p.automation=[target(4)]
    p.alternates=[{id:'alt',name:'Alternate',clips:[],automation:[target(5)],mutedTracks:[],
      tracks:{0:{name:'Keys',color:'#ffffff',mode:'instrument',channel:id(6)}}}]
    const link=target(7)
    p.links=[{channel:0,cc:23,insert:link.insert,target:link.target}]
    expect(unusedChannels(p)).toEqual([id(8),id(9)])
    const select=vi.fn(),edit=vi.fn(),showRack=vi.fn()
    projectMacros({project:p,edit,report:vi.fn(),showRack,busy:false,rack:{select,run:vi.fn(),key:vi.fn()}})[0]?.run?.()
    expect(select).toHaveBeenCalledWith([id(8),id(9)])
    expect(showRack).toHaveBeenCalledOnce()
    expect(edit).not.toHaveBeenCalled()
  })
  it('locks occupied ordinary rows by clip count, resolves ties from the left, and supports one-step undo',()=>{
    const p=newProject()
    const a=p.patterns[0]!,b=makePattern(2)
    p.patterns.push(b)
    const place=(track:number,pattern:string,start=0)=>({id:uid(),track,pattern,start,length:8})
    p.clips=[place(2,a.id,16),place(2,b.id,8),place(3,b.id,16),place(3,a.id,8),place(3,b.id,24)]
    const h=change(startHistory(p),d=>organizeTracks(d,'blocks'))
    expect(h.error).toBeFalsy()
    const result=parseProject(h.current)
    expect(result.tracks?.[2]).toMatchObject({height:24,heightLock:true,pattern:b.id})
    expect(result.tracks?.[3]).toMatchObject({pattern:b.id})
    expect(travel(h,false).current).toBe(p)
    organizeTracks(result,'names')
    expect(result.tracks?.[2]).toMatchObject({name:b.name,color:b.color})
    organizeTracks(result,'unlock')
    expect(result.tracks?.[2]?.pattern).toBeUndefined()
    expect(result.tracks?.[2]?.height).toBe(24)
    organizeTracks(result,'height')
    expect(result.tracks?.[2]?.height).toBeUndefined()
  })
  it('protects comping, automation, linked tracks, group parents and manual content when cleaning empty rows',()=>{
    const p=newProject()
    const pattern=p.patterns[0]!.id
    for(let i=0;i<9;i++)setTrack(p,i,{name:'Preserved',color:'#ff0000',icon:2,muteLock:true})
    setTrack(p,0,{mode:'audio',insert:1})
    setTrack(p,1,{mode:'instrument',channel:p.channels[1]!.id})
    setTrack(p,2,{pattern})
    setTrack(p,4,{grouped:true})
    setTrack(p,8,{height:34})
    p.clips=[{id:uid(),track:5,start:0,length:16,pattern,take:'g',takeLane:0},{id:uid(),track:6,start:0,length:16,pattern}]
    p.automation=[{id:uid(),target:'volume',insert:0,points:[],clips:[{id:uid(),track:7,start:0,length:16}]}]
    expect(trackSummary(p).empty).toEqual([8])
    organizeTracks(p,'reset')
    expect(p.tracks?.[8]).toMatchObject({name:'Track 9',color:'#53616c',height:34,muteLock:true})
    expect(p.tracks?.[8]?.icon).toBeUndefined()
    expect(p.tracks?.[4]?.name).toBe('Preserved')
    expect([...trackSummary(p).sources.keys()]).toEqual([6])
  })
  it('resizes only whole triggers and leaves unrelated channels, trims and alternate-arrangement placements intact',()=>{
    const p=emptyProject()
    p.bpm=120
    const sample={duration:1,sample:'data:audio/wav;base64,AAA=',filename:'Voice.wav',peaks:[.1,.3,.7,.8]}
    const a=placeAudio(p,sample,{step:0,track:1})
    const b=placeAudio(p,sample,{step:16,track:2})
    const trim={...p.clips[0]!,id:uid(),offset:2,length:3,start:12,fadeIn:1}
    p.clips.push(trim)
    p.alternates=[{id:'alt',name:'Alternate',clips:[{...p.clips[0]!,id:uid(),start:21}],automation:[],mutedTracks:[]}]
    a.tune=12
    a.sampler!.declick=.14
    const ids=new Set([a.id])
    const h=change(startHistory(p),d=>audioMacro(d,ids,'resample'))
    expect(h.error).toBeFalsy()
    const result=parseProject(h.current)
    expect(result.clips.map(c=>c.length)).toEqual([4,8,3])
    expect(result.clips[2]).toEqual(trim)
    expect(result.alternates![0]!.clips[0]).toMatchObject({length:4,start:21})
    expect(result.channels.find(c=>c.id===b.id)).toEqual(b)
    audioMacro(result,ids,4)
    expect(result.channels[0]!.sampler?.declick).toBeUndefined()
    expect(result.channels[0]!.sampler).toMatchObject({mode:'resample',sourceBpm:120,preEdge:4})
    expect(travel(h,false).current).toBe(p)
  })
})
