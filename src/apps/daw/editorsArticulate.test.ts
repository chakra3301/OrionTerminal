// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { compose, settings, type Processor, type Settings } from './editorsCompose'
import { touchPresets } from './editorsArticulate'
import { keyNames } from './editorsKeyNames'
import type { Note } from './model'
import { change, newProject, startHistory, stepNote } from './project'
import { parseProject } from './persistence'

const n=(at:number,pitch=60,len=2)=>stepNote('s',at,pitch,len,.8)
function apply(tool:Processor,notes:Note[],controls:Partial<Settings>={}) {
  const s={...settings(tool,1,0,'Chromatic',false),...controls}
  return compose(notes,s,'s',32)!
}

describe('Instrument articulation and note tools',()=>{
  it('gates each articulation lane at its next chord, skipping slides and mutes',()=>{
    const start=n(0),chord=n(0,64),second=n(4)
    const mute={...n(1),muted:true}
    const slide={...n(2),slide:true}
    const layer={...n(3),color:4}
    const result=apply('Articulate',[start,chord,layer,second,mute,slide],touchPresets.Legato)
    expect(result.slice(0,2).map(a=>a.length)).toEqual([4.2,4.2])
    expect(result[0]?.release).toBeCloseTo(.55)
    expect(result).toContain(mute)
    expect(result).toContain(slide)
    expect(result.find(a=>a.id===layer.id)?.length).toBeCloseTo(2.1)
    expect(start.length).toBe(2)
  })
  it('inserts early switches once per chord or bar and does not double existing events',()=>{
    const notes=[n(0),n(0,64),n(8),n(12),n(16)]
    const controls={trigger:19,triggerMode:'Each chord' as const,milliseconds:25,color:7}
    const out=apply('Key switches',notes,controls)
    expect(out.filter(a=>a.pitch===19).map(a=>a.start)).toEqual([0,7.8,11.8,15.8])
    expect(out[0]).toMatchObject({color:7,channel:'s',length:.25,velocity:.85})
    expect(apply('Key switches',out,controls)).toEqual(out)
    const bars=apply('Key switches',notes,{...controls,bar:12,triggerMode:'Each bar'})
    expect(bars.filter(a=>a.pitch===19).map(a=>a.start)).toEqual([0,11.8])
    expect(apply('Key switches',[],controls)[0]?.start).toBe(0)
  })
  it('groups flam pairs with phase-safe gaps at the beginning and ahead of later notes',()=>{
    const first=n(0),later=n(2)
    const [grace,main,before,after]=apply('Flam',[first,later],{milliseconds:30,bpm:100})
    expect(grace).toMatchObject({start:0,length:.2,velocity:.4,group:main?.group})
    expect(main).toMatchObject({start:.2,length:1.8,id:first.id})
    expect(before).toMatchObject({start:1.8,group:after?.group})
    expect(after).toMatchObject({start:2,length:2})
    expect(grace?.group).not.toBe(before?.group)
    expect(apply('Flam',[first],{milliseconds:0})).toEqual([first])
  })
  it('chops, drops and repacks the grid while keeping the cycle length',()=>{
    const long=n(0,65,32)
    const pieces=apply('Claw machine',[long])
    expect(pieces).toHaveLength(24)
    expect(new Set(pieces.map(a=>a.id)).size).toBe(24)
    expect(pieces[12]?.start).toBe(16)
    expect(pieces.at(-1)!.start+pieces.at(-1)!.length).toBeCloseTo(32)
    expect(apply('Claw machine',[long],{drop:0})).toHaveLength(32)
    expect(apply('Claw machine',[n(0,54,900000)],{interval:.25})).toBeNull()
  })
  it('limits to a custom register, handles a single valid pitch and mirrors non-uniform notes',()=>{
    const notes=[n(0,59),n(3,62),n(7,68)]
    expect(apply('Limit',notes,{low:60,high:71,scale:'Major',rounding:'Up'}).map(a=>a.pitch)).toEqual([71,62,69])
    expect(apply('Limit',notes,{low:60,high:60}).map(a=>a.pitch)).toEqual([60,60,60])
    expect(apply('Limit',notes,{low:61,high:61,scale:'Major'})).toHaveLength(0)
    expect(apply('Flip',notes,{keepStarts:true,vertical:true}).map(a=>[a.start,a.pitch])).toEqual([[7,68],[3,65],[0,59]])
  })
  it('inverts expression about its center without modifying other properties',()=>{
    const a={...n(0),pan:.7,modX:.2}
    expect(apply('Scale levels',[a],{control:'pan',invert:true})[0]?.pan).toBeCloseTo(-.7)
    expect(apply('Scale levels',[a],{control:'modX',invert:true})[0]?.modX).toBeCloseTo(.8)
    expect(a.pan).toBe(.7)
    expect(apply('Scale levels',[a],{control:'velocity',amount:75})[0]?.velocity).toBe(1)
  })
  it('can persist labels independently of instrument defaults and undo edits',()=>{
    const p=newProject()
    p.channels[0]!.keys={24:'Tenuto'}
    const next=change(startHistory(p),d=>{d.channels[0]!.keys![24]='Marcato'})
    const saved=parseProject(JSON.parse(JSON.stringify(next.current)))
    expect(keyNames(saved,saved.channels[0]!).get(24)).toBe('Marcato')
    expect(keyNames(p,p.channels[0]!).get(24)).toBe('Tenuto')
  })
})
