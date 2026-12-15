import { describe, expect, it } from 'vitest'
import { defaultFilters, fileKey, filterEntries, kindOf, previewTempo, searchExpression, splitTags } from './librarySearch'
import type { Library } from './library'

const lib:Library={root:'/my audio',name:'Packs',truncated:false,entries:[
  'Kicks/808 Big.wav','Pads/A [minor].wav','Chords/Other.fsc','Reverb/Summer.flp','Warm/Slow.mid','ST/Brass.sf2'
].map(relative=>({relative,name:relative.split('/')[1]!,file:async()=>{throw Error('Should not open a file while filtering')}}))}
describe('Browser search and preview',()=>{
  it('matches literal characters, quoted text, wildcards, AND / NOT and OR without regular expressions',()=>{
    const test=searchExpression('808 AND "big" -hat OR p*ds NOT bad "[minor]"')
    expect(lib.entries.filter(e=>test(e.relative))).toEqual(lib.entries.slice(0,2))
    expect(test('Pads/bad[minor]')).toBe(false)
    expect(test('808 Big Hat')).toBe(false)
    expect(searchExpression('(a+)+$')('a'.repeat(80000))).toBe(false)
    expect(searchExpression('ÁMBER')('A\u0301mber')).toBe(true)
    expect(searchExpression('hi*hi')('hi')).toBe(false)
  })
  it('combines tags, type, favorites and search while retaining original file indices',()=>{
    const entry=lib.entries[1]!
    const labels=splitTags(' Warm, BIG  ,warm, minor,, MetAl ')
    expect(labels).toEqual(['warm','big','minor','metal'])
    const tags=new Map([[entry.relative,labels]])
    const stars=new Set([fileKey(lib,entry)])
    const query={...defaultFilters,kind:'Samples' as const,stars:true,tags:['big','metal'],query:'warm',all:true}
    expect(filterEntries(lib,query,tags,stars)).toEqual([{index:1,depth:0}])
    expect(filterEntries(lib,{...query,tags:['minor','missing']},tags,stars)).toHaveLength(0)
    expect(filterEntries({...lib,root:'/other'},query,tags,stars)).toHaveLength(0)
    expect(lib.entries.map(kindOf)).toEqual(['Samples','Samples','Scores','Projects','Scores','SoundFonts'])
  })
  it('prefers embedded tempo, ignores short one-shots and checks the range',()=>{
    expect(previewTempo('118_bpm.wav',2)).toBe(118)
    expect(previewTempo('Loop 92.5BPM.wav',4)).toBe(92.5)
    expect(previewTempo('Loop_92_bpm.wav',4,8)).toBe(120)
    expect(previewTempo('Loop_92_bpm.wav',4,8,123)).toBe(123)
    expect(previewTempo('808 BPM.wav',2)).toBeUndefined()
    expect(previewTempo('118_bpm.wav',.12)).toBeUndefined()
  })
})
