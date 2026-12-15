// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'
import { exportFsc, importSequence } from './formats'
import { emptyProject, makeChannel, type Note } from './model'
import { stepNote } from './project'
import { keyChord, defaultTyping } from './typing'
import { diatonic } from './editorsHarmony'
import {
  learnScale, musicLibrary, observeMusic, parseLibrary, saveMusic, scaleTitle, scoreAction, stampShape, validScale,
} from './editorsMusicLibrary'
import { stampNotes, stampSpan, type StampOptions } from './editorsStamps'
import { fitPitch, inScale, scaleNames, scaleSteps, scales } from './editorsTools'

const note=(pitch:number,start=0,length=1)=>stepNote('a',start,pitch,length)
const stamp:StampOptions={stamp:'User',channel:'b',root:0,scale:'Major',snap:false,inversion:0,group:true,color:9,beat:4}
function roundTrip(notes:Note[]){
  const p=emptyProject(),c=makeChannel('keys','Tones',1),a=p.patterns[0]!
  p.channels=[c]
  a.notes=notes.map(n=>({...n,channel:c.id}))
  return importSequence(exportFsc(p,a.id,c.id),'Reference.fsc').project.patterns[0]!.notes
}

describe('Custom reference scales, stamps and key names',()=>{
  it('uses the matching preset editor only for FSC files inside recognized folders',()=>{
    expect(scoreAction('Patches/Scores/Reference scales/Frost.fsc')).toBe('scales')
    expect(scoreAction('Stamps\\Chords\\Minor.FSC')).toBe('stamps')
    expect(scoreAction('Old Stamps/Flam.fsc')).toBeUndefined()
    expect(scoreAction('Patches/Scores/Reference scales/C.mid')).toBeUndefined()
    expect(scoreAction('Scores/Song.fsc')).toBeUndefined()
  })
  it('reads only C5 to B5 in a reference score and learns selected notes relative to their tonic',()=>{
    const tones=[note(48),note(60),note(62),note(65),note(71),note(76)]
    const score=roundTrip(tones)
    expect(learnScale(score,0,true)).toEqual([0,2,5,11])
    expect(learnScale([...score,{...note(69),slide:true},{...note(73),muted:true}],2)).toEqual([0,2,3,9,10])
    for(const set of [[2,4,7],[0,1],[0,7,2],[0,1,1],[0,3,12]])expect(validScale(set)).toBe(false)
  })
  it('propagates edits to snap, chord generation, scale stamping and typing keyboard layouts',()=>{
    const storage=vi.fn()
    vi.stubGlobal('localStorage',{setItem:storage})
    const scale=scaleTitle('Cloud'),changed=vi.fn(),stop=observeMusic(changed)
    try{
      saveMusic('scales','Cloud',[0,1,3,5,6,8,10])
      expect(scaleNames()).toContain(scale)
      expect(fitPitch(64,0,scale)).toBe(63)
      expect(diatonic({root:0,scale},0).intervals).toEqual([0,3,6])
      expect(stampNotes({...stamp,stamp:'Scale · '+scale},60,1,1).map(n=>n.pitch)).toEqual([60,61,63,65,66,68,70,72])
      expect(keyChord('KeyX',{...defaultTyping,name:'Scale',scale})).toEqual([49])
      saveMusic('scales','Cloud',[0,4,7])
      expect(changed).toHaveBeenCalledTimes(2)
      expect(inScale(64,0,scale)).toBe(true)
      expect(fitPitch(62,0,scale)).toBe(60)
      expect(musicLibrary().scales.filter(r=>r.name==='Cloud')).toHaveLength(1)
      saveMusic('scales','Cloud')
      expect(storage).toHaveBeenCalledTimes(3)
      expect(scaleSteps(scale)).toEqual(scales.Chromatic)
    }finally{stop();vi.unstubAllGlobals()}
  })
  it('anchors imported percussion pickups on the main hit and shifts early pickups inside the score',()=>{
    const shape=stampShape(roundTrip([{...note(60,15.75,.25),color:5,velocity:.5},note(60,16)]),true)
    expect(shape).toMatchObject({pivot:.25,anchor:60,colors:false,fit:false})
    const notes=stampNotes({...stamp,shape},42,8,6)
    expect(stampSpan({...stamp,shape},6)).toBe(1.25)
    expect(notes[0]).toMatchObject({start:7.75,length:.25,pitch:42,color:9,velocity:.5,channel:'b'})
    expect(notes[1]).toMatchObject({start:8,length:1,pitch:42,color:9,group:notes[0]!.group})
    expect(stampNotes({...stamp,shape},42,0,6).map(n=>n.start)).toEqual([0,.25])
  })
  it('keeps gestures, expression and colors together when scaling a selected phrase',()=>{
    const input=[{...note(53,12,4),rackStep:'s',group:'g',fine:-34,color:4,pan:.25,release:.23},
      {...note(60,14,1),slide:true,color:4,modY:.2}]
    const shape={...stampShape(input),fit:true}
    expect(shape.events[0]).not.toHaveProperty('rackStep')
    expect(shape.events[0]).not.toHaveProperty('id')
    const made=stampNotes({...stamp,shape},60,2,8)
    expect(made[0]).toMatchObject({pitch:60,start:2,length:8,color:4,pan:.25,release:.23,fine:-34})
    expect(made[1]).toMatchObject({pitch:67,start:6,length:2,color:4,slide:true,modY:.2})
    expect(made[0]!.group).toBe(made[1]!.group)
    expect(made[0]!.group).not.toBe('g')
    expect(stampNotes({...stamp,shape},127,2,8)).toHaveLength(1)
  })
  it('rejects invalid rows, duplicate presets, out-of-range keys and injected note identities',()=>{
    const shape=stampShape([note(60)])
    const data={scales:[{name:'Zero',value:[]},{name:'Some',value:[0,4,7]},{name:'Some',value:[0,1,2]}],
      labels:[{name:'Broken',value:{128:'x'}},{name:'Kit',value:{36:'Kick'}}],
      stamps:[{name:'Bad',value:{...shape,pivot:48}},{name:'Good',value:{...shape,events:[note(60)]}}]}
    const registry=parseLibrary(JSON.stringify(data))
    expect(registry.scales).toEqual([{name:'Some',value:[0,4,7]}])
    expect(registry.labels).toEqual([{name:'Kit',value:{36:'Kick'}}])
    expect(registry.stamps).toEqual([{name:'Good',value:shape}])
    expect(parseLibrary('[')).toEqual({labels:[],scales:[],stamps:[]})
  })
})
