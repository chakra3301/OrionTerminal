// @vitest-environment node
import { describe,expect,it } from 'vitest'
import { emptyProject } from './model'
import { change, startHistory, travel } from './project'
import { placeAudio } from './media'
import { audioSources } from './editorsSources'
import { clipProperties, type ClipChanges } from './editorsClipProperties'
import { tempoMap } from './tempo'
import { gainDb } from './clipGain'

function project(){
  const p=emptyProject()
  p.bpm=120
  const first=placeAudio(p,{duration:1,sample:'data:audio/wav;base64,AAAA',filename:'Low.wav',peaks:[1]},{track:1,step:8})
  const second=placeAudio(p,{duration:2,sample:'data:audio/wav;base64,ABBA',filename:'High.wav',peaks:[1]},{track:2,step:12})
  Object.assign(first,{tune:1.25,pan:-.3})
  Object.assign(second,{tune:0,pan:.3,reverse:true})
  const a=p.clips[0]!,b=p.clips[1]!
  b.gain=.25
  b.muted=true
  const audio=audioSources(p)
  const plan=(change:ClipChanges,group=false)=>clipProperties(p,new Set(group?[a.id,b.id]:[a.id]),audio,tempoMap(p),a,change)
  const update=(input:ClipChanges,group=false)=>{
    const result=plan(input,group)
    if(typeof result==='string')throw Error(result)
    return change(startHistory(p),result.apply)
  }
  return {p,a,b,plan,update}
}
describe('Playlist clip properties',()=>{
  it('commits changed levels, timing, and direction together, making one new variant for another linked clip',()=>{
    const {p,a,update}=project()
    p.clips.push({...a,id:'linked',start:40})
    const h=update({gain:6,pan:.7,tune:-3.24,mute:'on',reverse:'on',edge:'stretch',duration:12,start:4})
    const now=h.current
    expect(now.channels).toHaveLength(3)
    expect(now.clips[0]).toMatchObject({start:4,length:12,muted:true})
    expect(gainDb(now.clips[0]!.gain!)).toBeCloseTo(6)
    expect(now.clips[0]!.pattern).not.toBe(a.pattern)
    expect(now.channels.at(-1)).toMatchObject({pan:.7,tune:-3.24,reverse:true,sampler:{mode:'stretch'}})
    expect(now.clips[2]).toEqual(p.clips[2])
    expect(now.channels[0]).toMatchObject({pan:-.3,tune:1.25})
    expect(travel(h,false).current).toBe(p)
  })
  it('uses selection-relative increments without flattening differences',()=>{
    const {update}=project()
    const {clips,channels}=update({increment:true,gain:-6,pan:.4,tune:1.5,mute:'flip',reverse:'flip'},true).current
    expect(gainDb(clips[0]!.gain!)).toBeCloseTo(-6)
    expect(clips[1]!.gain!/clips[0]!.gain!).toBeCloseTo(.25)
    expect(channels[0]!.pan).toBeCloseTo(.1)
    expect(channels[1]!.pan).toBeCloseTo(.7)
    expect(channels.map(c=>c.tune)).toEqual([2.75,1.5])
    expect(channels.map(c=>c.reverse)).toEqual([true,false])
    expect(clips.map(c=>c.muted)).toEqual([true,false])
  })
  it('can set the same parameter on every selection, leaving untouched levels and alternate sources alone',()=>{
    const {p,a,update,plan}=project()
    p.alternates=[{id:'alternate',name:'Other',clips:[{...a}],automation:[],mutedTracks:[]}]
    const equal=update({tune:0,gain:4},true).current
    expect(equal.channels).toHaveLength(3)
    expect(equal.channels[0]?.tune).toBe(1.25)
    expect(equal.channels[2]?.tune).toBe(0)
    expect(equal.channels[1]?.pan).toBe(.3)
    expect(equal.clips[0]!.gain).toBe(equal.clips[1]!.gain)
    expect(equal.alternates).toEqual(p.alternates)
    const trimmed=update({gain:2,duration:2,offset:2,edge:'trim'}).current
    expect(trimmed.channels).toHaveLength(2)
    expect(trimmed.clips[0]).toMatchObject({length:2,offset:2})
    expect(plan({duration:0})).toMatch(/positive/)
    expect(plan({duration:5},true)).toMatch(/one clip/)
  })
})
