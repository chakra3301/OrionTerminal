// @vitest-environment node
import { describe, it, expect } from 'vitest'
import { change, startHistory, travel, stepNote } from './project'
import { emptyProject, makeChannel, makePattern } from './model'
import { parseProject } from './persistence'
import { rackGradient, rackRandom, rackRange, sortRack, transposeRack } from './rackArrange'

function fixture(){
  const p=emptyProject()
  const rows=p.channels=[makeChannel('pad','Pad 12',4),makeChannel('kick','Hidden',2),makeChannel('sample','Vox',3),makeChannel('keys','Pad 2',1)]
  rows[2]!.audioClip=true
  p.patterns.push(makePattern(2))
  p.patterns[0]!.notes=[stepNote(rows[0]!.id,4),stepNote(rows[1]!.id,8)]
  p.patterns[1]!.notes=[stepNote(rows[2]!.id,0)]
  return p
}

describe('Channel rack batch commands',()=>{
  it('sorts filtered rows numerically, keeps other positions fixed and leaves every note attached',()=>{
    const p=fixture()
    const members=new Set(p.channels.filter(c=>c.name!=='Hidden').map(c=>c.id))
    for(const key of ['Track number','Name'] as const){
      const h=change(startHistory(p),d=>sortRack(d,members,key))
      expect(h.current.channels.map(c=>c.name)).toEqual(key==='Name'?['Pad 2','Hidden','Pad 12','Vox']:['Pad 2','Hidden','Vox','Pad 12'])
      expect(h.current.patterns).toEqual(p.patterns)
      expect(travel(h,false).current).toEqual(p)
      parseProject(h.current)
    }
    sortRack(p,members,'Type')
    expect(p.channels.at(-1)?.audioClip).toBe(true)
  })
  it('adds or subtracts a selector drag in either direction and keeps a playable channel',()=>{
    const visible=['a','b','c','d']
    expect(rackRange(visible,['a'],'d','c')).toEqual(['a','c','d'])
    expect(rackRange(visible,['a','b','c'],'a','b')).toEqual(['c'])
    expect(rackRange(visible,['b'],'b','c')).toEqual(['b','c'])
    expect(rackRange(visible,['a','b'],'a','c')).toEqual(['a'])
  })
  it('creates reproducible gradient endpoints and avoids adjacent identical random swatches',()=>{
    expect(rackGradient('#000000','#ffff00',3)).toEqual(['#000000','#808000','#ffff00'])
    expect(rackGradient('#510076','#abcdef',1)).toEqual(['#510076'])
    expect(rackRandom(150).every((v,i,all)=>!i||v!==all[i-1])).toBe(true)
  })
  it('transposes only selected scores, skips Playlist audio triggers and rejects any out-of-range result',()=>{
    const p=fixture(),ids=new Set(p.channels.filter(c=>c.name!=='Hidden').map(c=>c.id))
    expect(typeof transposeRack(p,ids,122)).toBe('string')
    const op=transposeRack(p,ids,-12)
    if(typeof op==='string')throw Error(op)
    const h=change(startHistory(p),op)
    expect(h.current.patterns.flatMap(a=>a.notes.map(n=>n.pitch))).toEqual([48,60,60])
    expect(typeof transposeRack(p,ids,3,p.patterns[1]!.id)).toBe('string')
    expect(travel(h,false).current).toEqual(p)
    parseProject(h.current)
  })
})
