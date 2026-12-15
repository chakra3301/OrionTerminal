// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { change, startHistory, stepNote } from './project'
import { emptyProject, stepsPerBar, type Project } from './model'
import { parseProject } from './persistence'
import { placeAudio } from './media'
import { sampleRates } from './samplerSettings'
import { tempoMap } from './tempo'
import { uniqueClips } from './editorsSelection'
import { audioSources } from './editorsSources'
import { audioPlan, audioSeconds, canCopyAudio, refreshAudioClips, selectedAudio, stretchSelection, timedPeaks, variantStretch, type AudioChange } from './editorsAudio'

function fixture(duration=1) {
  const p=emptyProject()
  p.bpm=120
  const c=placeAudio(p,{duration,sample:'data:audio/wav;base64,AAA=',filename:'Voice.wav',peaks:[.1,.3,.7,.8]},{track:3,step:8})
  const a=p.patterns.at(-1)!,clip=p.clips[0]!
  return {p,c,a,clip}
}
function apply(p:Project,op:AudioChange) {
  if(typeof op==='string')throw new Error(op)
  const h=change(startHistory(p),op)
  if(h.error)throw new Error(h.error)
  return parseProject(JSON.parse(JSON.stringify(h.current)))
}

describe('Audio clip editing',()=>{
  it('stretches one shared source across arrangements and coalesces edge drags from the original snapshot',()=>{
    const {p,c,a,clip}=fixture()
    Object.assign(clip,{offset:1,length:4,gain:1.2,fadeIn:1,fadeOut:1.5})
    p.clips.push({...clip,id:'second',offset:0,start:25,length:8})
    p.alternates=[{id:'alt',name:'Alternate',clips:[{...clip,start:12}],automation:[],mutedTracks:[]}]
    const plan=audioPlan(p,a,c,clip)
    expect(plan.count).toBe(3)
    const op=plan.resize(6,true,'stretch')
    if(typeof op==='string')throw new Error(op)
    const next=plan.resize(8,true,'stretch')
    if(typeof next==='string')throw new Error(next)
    const h=change(change(startHistory(p),op,'drag'),next,'drag')
    expect(h.past).toEqual([p])
    const result=parseProject(h.current)
    expect(result.clips[0]).toMatchObject({start:4,length:8,offset:2,gain:1.2,fadeIn:2,fadeOut:3})
    expect(result.clips[1]).toMatchObject({start:25,length:16})
    expect(result.alternates![0]!.clips[0]).toMatchObject({start:12,length:8,offset:2})
    expect(result.patterns[1]).toMatchObject({length:16,notes:[{length:16}]})
    expect(sampleRates(result.channels[0]!,60,120)).toEqual({rate:1,stretch:2})
    expect(clip).toMatchObject({start:8,length:4,offset:1})
    expect(c.sampler?.time).toBeUndefined()
  })

  it('distinguishes pitch from resampling, and retains fractional loops, source tempo and trim',()=>{
    const {p,c,a,clip}=fixture(.837)
    const plan=audioPlan(p,a,c,clip)
    const repitch=apply(p,plan.resize(clip.length*2,false,'resample'))
    expect(sampleRates(repitch.channels[0]!,60,120)).toMatchObject({rate:expect.closeTo(.5,12),stretch:1})
    expect(repitch.patterns[1]!.length).toBeCloseTo(.837*16)
    const tuned=apply(p,plan.fit(plan.length,{tune:12}))
    expect(sampleRates(tuned.channels[0]!,60,120)).toMatchObject({rate:2,stretch:expect.closeTo(2,12)})
    const trimmed=apply(p,plan.trim(.125,.625))
    expect(trimmed.clips[0]!.length).toBeCloseTo(.837*4)
    expect(trimmed.channels[0]).toMatchObject({sampleStart:.125,sampleEnd:.625})
    const matched=apply(p,plan.match(96,'stretch'))
    expect(matched.channels[0]!.sampler?.sourceBpm).toBeCloseTo(96)
    expect(matched.patterns[1]!.length).toBeCloseTo(.837*96/15)
    expect(typeof plan.match(9,'stretch')).toBe('string')
    expect(typeof plan.fit(1e7)).toBe('string')
  })

  it('fits to 7/8 inside a tempo ramp using the actual elapsed duration and local resample rate',()=>{
    const {p,c,a,clip}=fixture()
    p.signature={numerator:7,denominator:8}
    p.automation=[{id:'tempo',target:'tempo',insert:0,points:[{step:0,value:70/512},{step:24,value:198/512}]}]
    const clock=tempoMap(p)
    const plan=audioPlan(p,a,c,clip,clock)
    const span=stepsPerBar(p)
    expect(span).toBe(14)
    const desired=clock.time(clip.start+span)-clock.time(clip.start)
    for(const mode of ['stretch','resample'] as const) {
      const result=apply(p,plan.fit(span,{mode}))
      const bpm=mode==='stretch'?120:clock.bpm(clip.start)
      expect(audioSeconds(result.channels[0]!,60,bpm)).toBeCloseTo(desired,9)
      expect(result.clips[0]!.length).toBeCloseTo(14)
    }
  })

  it('draws the final transient on a slower tempo and repeats with the audible clip phase',()=>{
    const {p,c,a,clip}=fixture()
    p.automation=[{id:'tempo',target:'tempo',insert:0,points:[{step:0,value:50/512}]}]
    a.length=4
    a.notes[0]!.length=4
    const path=timedPeaks(a,c,clip,p.bpm,tempoMap(p),16)
    expect(path).toContain('M0,45L0.5,45L1,35L1.5,35L2,16L2.5,16L3,11L3.5,11L4,45')
    clip.offset=1
    c.reverse=true
    expect(timedPeaks(a,c,clip,p.bpm,tempoMap(p),16)).toContain('M0,11L0.5,16')
  })

  it('requires an explicit copy to retime a rack voice that plays in other patterns or layers',()=>{
    const {p,c,a,clip}=fixture()
    p.patterns[0]!.notes.push(stepNote(c.id,0))
    expect(audioPlan(p,a,c,clip).fit(16)).toMatch(/Make unique as sample/)
    p.clips.push({...clip,id:'linked',start:22})
    const copy=uniqueClips(p,new Set([clip.id]))
    if(!copy||typeof copy==='string')throw new Error('Copy unavailable')
    const next=apply(p,copy.apply)
    const source=audioSources(next).get(copy.id!)!
    expect(next.clips[0]!.pattern).toEqual(copy.id)
    expect(next.clips[1]!.pattern).toEqual(a.id)
    expect(source.id).not.toEqual(c.id)
    expect(source.sample).toBe(c.sample)
    expect(source.insert).toBe(c.insert)
    expect(next.channels).toHaveLength(2)
    expect(audioPlan(next,next.patterns.at(-1)!,source,next.clips[0]).guard).toBeUndefined()
    expect(canCopyAudio(p,Array(512).fill(c))).toMatch('512')
    p.patterns[0]!.notes=[]
    p.layers=[{source:c.id,enabled:true,thru:true,branches:[],macros:[]}]
    expect(audioPlan(p,a,c).change({reverse:true})).toMatch(/Make unique/)
  })

  it('preserves sliced lengths and fades when replacing the original recording',()=>{
    const {p,c,clip}=fixture(.89)
    p.clips.push({...clip,id:'slice',start:32,length:4,offset:1,fadeOut:2})
    const result=apply(p,d=>{
      const replacement={...c,duration:1.125}
      d.channels[0]=replacement
      refreshAudioClips(d,c,replacement)
    })
    expect(result.clips[0]!.length).toBeCloseTo(9)
    expect(result.patterns[1]!.notes[0]!.length).toBeCloseTo(9)
    expect(result.clips[1]).toMatchObject({offset:1,length:4,fadeOut:2})
  })
})

describe('Independent stretch variants',()=>{
  it('isolates one offset slice from other arrangements and coalesces repeated updates',()=>{
    const {p,c,a,clip}=fixture()
    Object.assign(clip,{offset:1,length:4,fadeIn:.5,gain:.8})
    p.clips.push({...clip,id:'other',start:20})
    p.alternates=[{id:'alternate',name:'Alternate',clips:[{...clip,start:0}],mutedTracks:[],automation:[]}]
    const plan=variantStretch(p,a,c,clip)
    if(typeof plan==='string')throw new Error(plan)
    let h=startHistory(p)
    for(const n of [6,4,8]) {
      const op=plan.resize(n,true,'stretch')
      if(typeof op==='string')throw new Error(op)
      h=change(h,op,'drag')
      expect(h.error).toBeFalsy()
    }
    const next=parseProject(JSON.parse(JSON.stringify(h.current)))
    expect(next.channels).toHaveLength(2)
    expect(next.patterns).toHaveLength(p.patterns.length+1)
    expect(next.clips[0]).toMatchObject({pattern:plan.id,start:4,length:8,offset:2,fadeIn:1,gain:.8})
    expect(next.clips[1]).toEqual(p.clips[1])
    expect(next.alternates).toEqual(p.alternates)
    expect(next.channels[1]).toMatchObject({sample:c.sample,insert:c.insert,sampler:{mode:'stretch'}})
    expect(next.channels[0]).toEqual(c)
    expect(h.past).toHaveLength(1)
    expect(clip.pattern).toBe(a.id)
    expect(clip.start).toBe(8)
  })
})

describe('Playlist group stretching',()=>{
  it('scales every selected source once and keeps the right edges anchored on a left drag',()=>{
    const {p,clip}=fixture()
    const second={...clip,id:'other',start:28,length:4,offset:2,fadeIn:1}
    p.clips.push(second)
    placeAudio(p,{duration:2,sample:'data:audio/wav;base64,AAA=',filename:'Bass.wav',peaks:[.2,.8]},{track:4,step:18})
    const third=p.clips.at(-1)!
    const g=stretchSelection(p,clip,new Set([clip.id,second.id,third.id]),
      new Map(p.patterns.map(x=>[x.id,x])),audioSources(p),false,tempoMap(p))
    if(typeof g==='string')throw Error(g)
    const changed=apply(p,g.resize(12,true,'stretch'))
    expect(changed.clips).toMatchObject([
      {start:4,length:12},{start:26,length:6,offset:3,fadeIn:1.5},{start:10,length:24},
    ])
    expect(g.resize(20,true,'stretch')).toMatch(/before/)
    expect(p.clips[0]!.length).toBe(8)
  })
  it('uses a single independent source for selected siblings and leaves unselected clips unchanged',()=>{
    const {p,clip}=fixture()
    p.clips.push({...clip,id:'also',start:20},{...clip,id:'untouched',start:32})
    const g=stretchSelection(p,clip,new Set([clip.id,'also']),new Map(p.patterns.map(x=>[x.id,x])),
      audioSources(p),true,tempoMap(p))
    if(typeof g==='string')throw Error(g)
    const changed=apply(p,g.resize(16,false,'resample'))
    expect(changed.channels.length).toBe(2)
    expect(changed.clips.map(c=>c.pattern)).toEqual([g.id,g.id,clip.pattern])
    expect(changed.clips.map(c=>c.length)).toEqual([16,16,8])
  })
})

describe('Playlist clip property shortcuts',()=>{
  it('isolates selected copies while keeping them linked to each other, with untouched takes and arrangements',()=>{
    const {p,clip,a,c}=fixture()
    p.clips.push({...clip,id:'b',start:24},{...clip,id:'c',start:36})
    p.alternates=[{id:'alt',name:'Alternate',clips:[{...clip,start:12}],automation:[],mutedTracks:[]}]
    const selected=new Set([clip.id,'b'])
    const higher=selectedAudio(p,selected,audioSources(p),tempoMap(p),'raise',a.id)
    if(typeof higher==='string')throw Error(higher)
    expect(higher.id).toBeTruthy()
    const next=apply(p,higher.apply)
    expect(next.clips.map(item=>item.pattern)).toEqual([higher.id,higher.id,a.id])
    expect(next.alternates?.[0]?.clips[0]?.pattern).toBe(a.id)
    expect(next.channels).toHaveLength(2)
    expect(next.channels[0]).toMatchObject({id:c.id,tune:0})
    expect(next.channels[1]?.tune).toBe(1)
    expect(next.clips[0]?.length).toBe(clip.length)
    const reverse=selectedAudio(next,selected,audioSources(next),tempoMap(next),'reverse',higher.id!)
    if(typeof reverse==='string')throw Error(reverse)
    expect(reverse.id).toBeUndefined()
    const result=apply(next,reverse.apply)
    expect(result.channels).toHaveLength(2)
    expect(result.channels[1]?.reverse).toBe(true)
    expect(result.channels[0]?.reverse).toBeFalsy()
    expect(result.channels[1]?.tune).toBe(1)
  })
  it('leaves unrelated pattern triggers alone and edits an unshared source directly',()=>{
    const {p,a,clip}=fixture()
    const groups=audioSources(p)
    const op=selectedAudio(p,new Set([clip.id]),groups,tempoMap(p),'lower',a.id)
    if(typeof op==='string')throw Error(op)
    expect(op.id).toBeUndefined()
    const result=apply(p,op.apply)
    expect(result.channels).toHaveLength(1)
    expect(result.channels[0]!.tune).toBe(-1)
    expect(typeof selectedAudio(p,new Set(['elsewhere']),groups,tempoMap(p),'reverse',a.id)).toBe('string')
  })
})
