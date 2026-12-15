// @vitest-environment node
import { describe,expect,it } from 'vitest'
import { parseWti, keysRecords, selectKeysZone, type KeySamples } from './keysBank'
import { keyBanks, defaultKeys, readKeys, writeKeys, keysUnits, keysPosition } from './keysSettings'
import { prepareKeys } from './keysTone'
import { change, addChannel, startHistory } from './project'
import { emptyProject } from './model'
import { changeMixer,chTarget,targets } from './automation'
import { parseProject } from './persistence'

const fixture=`[info]
name=Electric
samples=4
samplerate=32000
velocityfactor=3
filetype=raw
samplefile=Electric.dat
[velocitylayers]
count=2
0=0
1=80
[sample0]
root=54
high=59
pos=0
end=35
loop=14
[sample1]
pos=36
end=80
loop=30
[sample2]
root=60
high=999
pos=81
end=120
loop=17
[sample3]
pos=121
end=160
canloop=false`

describe('Local keyboard banks',()=>{
  it('keeps raw PCM ranges, loop lengths and inherited note bounds for every layer',()=>{
    const info=parseWti(fixture)
    expect(info.zones[1]).toMatchObject({root:54,high:59,first:36,last:81,loop:30,velocity:80,file:'electric.dat'})
    expect(info.zones[3]).toMatchObject({root:60,high:999,looping:false,velocity:80})
    const bank=info as unknown as KeySamples
    for(const [note,v,i] of [[18,12,0],[59,80,1],[60,79,2],[115,127,3]] as const)
      expect(selectKeysZone(bank,note,v)).toBe(bank.zones[i])
  })
  it('bounds raw layer paths, loops, headers and native records',()=>{
    for(const bad of ['../Electric.dat','temp\\external.dat','/folder/file'])
      expect(()=>parseWti(fixture.replace('Electric.dat',bad))).toThrow()
    for(const [a,b] of [['end=160','end=99'],['loop=30','loop=52'],['1=80','1=128'],['samples=4','samples=257']] as const)
      expect(()=>parseWti(fixture.replace(a,b))).toThrow()
    const record=Uint8Array.of(1,0,2,0,0,0,65,0,1)
    expect(keysRecords(record.buffer).get('a')).toEqual(Uint8Array.of(0,1))
    expect(()=>keysRecords(record.slice(0,-1).buffer)).toThrow()
    expect(()=>keysRecords(Uint8Array.of(...record,...record).buffer)).toThrow()
  })
  it('decodes state inside a byte subrange and rejects unknown layouts',()=>{
    for(const bank of keyBanks) {
      const patch=defaultKeys(bank)
      const bytes=writeKeys(patch)
      const container=Uint8Array.of(1,2,3,...bytes,4)
      expect(readKeys(container.subarray(3,-1))).toEqual(patch)
      patch.values.forEach((x,i)=>expect(keysPosition(i,keysUnits(i,x))).toBe(x))
      expect(readKeys(bytes.subarray(0,bytes.length-1))).toBeUndefined()
      bytes[0]=2
      expect(readKeys(bytes)).toBeUndefined()
    }
    expect(()=>writeKeys({name:'x',values:[0]})).toThrow()
  })
  it('keeps history isolated and binds all 15 controls without needing a library',()=>{
    const p=emptyProject(),ch=addChannel(p,'flkeys','Stage')
    expect(targets(p,ch.insert).filter(t=>t.target.includes(':piano'))).toHaveLength(15)
    const target={target:chTarget(ch.id,'piano8'),insert:ch.insert}
    const h=change(startHistory(p),d=>changeMixer(d,target,1,4))
    const next=parseProject(h.current).channels[0]!
    expect(next.piano!.values[8]).toBe(1)
    expect(ch.piano!.values[8]).toBe(.5)
    const a=prepareKeys(ch,60,.8,0,1),b=prepareKeys(next,60,.8,0,1)
    expect(b.tuning-a.tuning).toBeCloseTo(100)
    expect(h.current.automation[0]!.points.at(-1)).toEqual({step:4,value:1})
    next.piano!.values[7]=Number.NaN
    expect(()=>parseProject(h.current)).toThrow(/FL Keys/)
  })
})
