// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { placeAudio } from './media'
import { newProject, startHistory, change, travel } from './project'
import { parseProject } from './persistence'
import { splitPlacement } from './splitPlacement'

const file=(filename:string)=>({filename,sample:'data:audio/wav;base64,AAAA',duration:4,peaks:[.4,.3,.5,.2]})
const parts=['Drums','Bass','Center','Residual'].map(n=>file(n+'.wav'))
describe('return separated audio to the Playlist',()=>{
  it('finds free contiguous rows, retains the source bus and transforms and mutes only the chosen take',()=>{
    const p=newProject()
    const source=placeAudio(p,file('Source.wav'),{track:1,step:12})
    Object.assign(source,{pan:.2,volume:.65,sampleStart:.07,sampleEnd:.83,tune:2,reverse:true,normalize:true})
    const clip=p.clips[0]!
    Object.assign(clip,{length:7,offset:4,gain:.58,fadeIn:1,fadeOut:2,fadeInCurve:.42})
    p.clips.push({...clip,id:'other',track:3})
    p.mutedTracks=[5]
    p.automation.push({insert:1,target:'pan',id:'otherLane',points:[{step:0,value:0},{step:2,value:1}],
      clips:[{id:'placed',track:7,start:0,length:2}]})
    const {project:d,first}=splitPlacement(p,parts,0,{channel:source.id,clip:clip.id,mute:true})
    expect(first).toBe(8)
    expect(d.clips.map(c=>c.track)).toEqual([1,3,8,9,10,11])
    expect(p.clips[0]?.muted).toBeFalsy()
    expect(d.clips[0]?.muted).toBe(true)
    expect(d.clips[1]?.muted).toBeFalsy()
    const copies=d.channels.slice(-4)
    expect(new Set(copies.map(c=>c.insert)).size).toBe(4)
    for(const [i,c]of copies.entries()){
      expect(c).toMatchObject({volume:.65,pan:.2,tune:2,sampleStart:.07,sampleEnd:.83,reverse:true,normalize:false})
      expect(c.sampler).not.toBe(source.sampler)
      expect(d.inserts[c.insert]?.route).toBe(source.insert)
      expect(d.tracks?.[first+i]?.channel).toBe(c.id)
      expect(d.clips[i+2]).toMatchObject({start:12,offset:4,gain:.58,fadeIn:1,fadeOut:2,fadeInCurve:.42,length:7})
      expect(d.patterns[i+2]?.notes[0]?.channel).toBe(c.id)
    }
    const h=change(startHistory(p),draft=>Object.assign(draft,d))
    expect(h.error).toBeUndefined()
    expect(parseProject(h.current).clips.length).toBe(6)
    expect(travel(h,false).current).toEqual(p)
  })
  it('accepts selected regions at the cursor and rejects a stale placement without modifying the project',()=>{
    const p=newProject()
    expect(()=>splitPlacement(p,parts,7,{channel:'bad',clip:'old',mute:true})).toThrow(/unavailable/)
    const {project}=splitPlacement(p,parts,31)
    expect(project.clips.map(c=>[c.track,c.start])).toEqual([[0,31],[1,31],[2,31],[3,31]])
    expect(p.clips).toEqual([])
  })
  it('leaves a full arrangement alone',()=>{
    const p=newProject()
    p.mutedTracks=Array.from({length:499},(_,i)=>i)
    expect(()=>splitPlacement(p,parts,0)).toThrow(/adjacent/)
    expect(p.channels).toHaveLength(4)
  })
})
