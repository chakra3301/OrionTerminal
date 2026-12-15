// @vitest-environment node
import { beforeEach, describe, expect, it } from 'vitest'
import { exportFlp, importSequence } from './formats'
import { cloneRows, clearScores, copyScores, moveRows, pasteScores, rackKey, removeRows, rotateScores, routeRows } from './rackCommands'
import { makeInsert, uid } from './model'
import { change, newProject, startHistory, stepNote } from './project'
import { parseProject } from './persistence'
import { paintSteps } from './rackSteps'

describe('Channel rack commands',()=>{
  let p=newProject(),a=p.patterns[0]!,channels=p.channels
  beforeEach(()=>{
    p=newProject();channels=p.channels;a=p.patterns[0]!
    paintSteps(a,channels[0]!.id,[0,3,15],false,false)
    a.notes.push(stepNote(channels[1]!.id,3,62,2))
  })
  const ids=(indices:number[])=>indices.map(i=>channels[i]!.id)
  it('moves a selection up or down across visible rows, keeping gaps and edge rows in place',()=>{
    const original=channels.slice(),all=new Set(ids([0,1,2,3]))
    const selected=new Set(ids([0,1]))
    moveRows(channels,selected,1,all)
    expect(channels).toEqual([original[2],original[0],original[1],original[3]])
    moveRows(channels,selected,-1,all)
    expect(channels).toEqual(original)
    moveRows(channels,new Set(ids([0,3])),-1,new Set(ids([0,2,3])))
    expect(channels).toEqual([original[0],original[1],original[3],original[2]])
  })
  it('cuts and pastes scores across rows, sharing new group IDs only with the new notes',()=>{
    a.notes.forEach(n=>n.group='old')
    a.notes[1]!.muted=true
    const rows=copyScores(a,ids([0,1]))
    clearScores(a,new Set(ids([0,1])))
    expect(a.notes).toHaveLength(0)
    pasteScores(p,a,ids([2,3]),rows)
    expect(a.notes.map(n=>n.channel)).toEqual(ids([2,2,2,3]))
    expect(a.notes[1]!.muted).toBeTruthy()
    expect(a.notes[1]!.group).not.toBe('old')
    expect(new Set(a.notes.map(n=>n.group)).size).toBe(1)
    expect(a.notes[0]!.rackStep).not.toBe(rows[0]![0]!.rackStep)
    pasteScores(p,a,ids([0,1,2,3]),rows)
    expect(new Set(a.notes.map(n=>n.id)).size).toBe(8)
    parseProject(p)
  })
  it('rotates steps by one cell and Piano roll notes by the current snap',()=>{
    const selected=new Set(ids([0,1]))
    rotateScores(a,selected,-1,.25)
    expect(a.notes.map(n=>n.start)).toEqual([15,2,14,2.75])
    rotateScores(a,selected,1,.25)
    expect(a.notes.map(n=>n.start)).toEqual([0,3,15,3])
  })
  it('clones independent settings without copying notes or linking cut groups',()=>{
    channels[0]!.sampler={polyphony:2,cut:5,cutBy:5}
    channels[0]!.misc={direction:1,range:2}
    const key=uid()
    const result=change(startHistory(p),d=>cloneRows(d,new Map([[channels[0]!.id,key]]))).current
    const clone=result.channels[1]!
    expect(clone.sampler!.cut).toEqual(clone.sampler!.cutBy)
    expect(clone.sampler!.cut).not.toEqual(5)
    clone.misc!.range=3
    expect(result.channels[0]!.misc!.range).toBe(2)
    expect(result.patterns[0]!.notes.some(n=>n.channel===key)).toBe(false)
    parseProject(result)
    removeRows(result,[key])
    expect(result.channels).toHaveLength(4)
  })
  it('preserves mixer assignments if a group cannot fit and skips named inserts',()=>{
    const selected=new Set(ids([0,1]))
    p.inserts[5]!.name='Vocal Bus'
    expect([...routeRows(p,selected)!.values()]).toEqual([6,7])
    expect(p.inserts[6]!.name).toBe(channels[0]!.name)
    p.inserts=Array.from({length:501},(_,i)=>({...makeInsert(i),name:i===500?'Insert 500':'In use'}))
    expect(routeRows(p,selected)).toBeUndefined()
    expect(p.inserts[500]!.name).toBe('Insert 500')
    expect(channels.slice(0,2).map(c=>c.insert)).toEqual([6,7])
  })
  it('serializes step lengths, zipped channels and display groups in FLP',()=>{
    Object.assign(channels[0]!,{zipped:true,rackGroup:'Drums'})
    channels[1]!.rackGroup='Drums'
    const result=importSequence(exportFlp(p),'groups.flp').project
    expect(result.channels[0]).toMatchObject({zipped:true,rackGroup:'Drums'})
    expect(result.channels[1]!.rackGroup).toBe('Drums')
    expect(result.patterns[0]!.notes.filter(n=>n.rackStep)).toHaveLength(3)
  })
  it('distinguishes number-row mutes, typing keys and numeric keypad shortcuts',()=>{
    const e={code:'Digit5',key:'5',ctrlKey:false,metaKey:false,shiftKey:false,altKey:false}
    expect(rackKey(e)).toBe('mute')
    expect(rackKey(e,true)).toBeUndefined()
    expect(rackKey({...e,metaKey:true},true)).toBe('solo')
    expect(rackKey({...e,code:'Numpad5'})).toBeUndefined()
    expect(rackKey({...e,code:'KeyC',altKey:true,key:'ç'})).toBe('clone')
    expect(rackKey({...e,code:'KeyC',ctrlKey:true,shiftKey:true})).toBeUndefined()
  })
})
