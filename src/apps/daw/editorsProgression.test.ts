// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { chordName, chromatic, diatonic, harmonicGuide, parseChord, qualities, tones, type Tonality } from './editorsHarmony'
import {
  accompaniment, beginnings, chordVoices, defaultHarmony, evidence, generate, parseProgression, performanceNotes,
  performances, progression, resizeChord, retune, transposeChord, voicings, type Block, type Harmony,
} from './editorsProgression'
import { stampPitches, type StampOptions } from './editorsStamps'
import { inScale, scales, type Scale } from './editorsTools'
import { stepNote } from './project'

const major:Tonality={root:0,scale:'Major'}
const note=(pitch:number,start=0,length=4)=>stepNote('keys',start,pitch,length,.8)
const initial=()=>defaultHarmony(major,4,0,[],4,437)
const names=(a:Block[])=>a.map(c=>chordName(c))
const play=(s:Harmony)=>performanceNotes(s,'keys',2,0)!

describe('Chord progression notation',()=>{
  it('accepts enharmonic names, roman numerals, slash bass and typed progressions',()=>{
    expect(parseChord('Dbm7/Ab',major)).toEqual({root:1,intervals:[0,3,7,10],fixedBass:8})
    expect(parseChord('F♯ø7',major)).toEqual({root:6,intervals:[0,3,6,10]})
    expect(parseChord('AmMaj7',major)).toEqual({root:9,intervals:[0,3,7,11]})
    expect(parseChord('vi',major)).toEqual({root:9,intervals:[0,3,7]})
    expect(parseChord('vi',{...major,root:2})).toEqual({root:11,intervals:[0,3,7]})
    expect(parseChord('F#mbad',major)).toBeUndefined()
    expect(parseChord('IX',major)).toBeUndefined()
    for(const name of chromatic)for(const tail of qualities) {
      const chord=parseChord(name+tail,major)
      expect(chord,name+tail).toBeDefined()
      expect(chordName(chord!)).toBe(name+tail)
    }
    const parsed=parseProgression(initial(),'I | V7 - vi, IV . C/G Dm7',4)
    expect(names(parsed as Block[])).toEqual(['C','G7','Am','F','F','C/G','Dm7'])
  })
  it('replaces selected chords in order and rejects malformed input atomically',()=>{
    const s=initial()
    expect(names(parseProgression(s,'A = Am',4,[3,1]) as Block[])).toEqual(['C','A','Am','F','Am'])
    expect(names(parseProgression(s,'C . Dm .',4) as Block[])).toEqual(['C','C','Dm','Dm'])
    expect(parseProgression(s,'C D ## F',4)).toMatch(/Unknown chord/)
    expect(parseProgression(s,'G '.repeat(65),4)).toMatch(/at most/)
    expect(parseProgression(s,'.',4)).toMatch(/repeat/)
    expect(names(s.blocks)).toEqual(['C','G','Am','F'])
  })
  it('keeps relative chords in key and retains non-diatonic shapes when changing key',()=>{
    const a=initial()
    expect(names(retune(a,{root:9,scale:'Natural minor'}))).toEqual(['Am','Em','F','Dm'])
    const {root,raise}=transposeChord(a.blocks[0]!,-1)
    expect([root,raise]).toEqual([11,-1])
    expect(names(retune({...a,blocks:parseProgression(a,'G7 Cmaj7 Dm F',4) as Block[]},{root:2,scale:'Major'})))
      .toEqual(['A7','Dmaj7','Em','G'])
  })
})

describe('Scale-based harmony',()=>{
  it('analyzes sounding notes, excluding muted voices and slide instructions',()=>{
    const s=initial()
    const held=note(71,2,5)
    const profile=evidence(s.blocks,0,[held,{...note(60),slide:true},{...note(62),muted:true},note(72,16)])
    expect(profile[0]![11]!/profile[1]![11]!).toBeCloseTo(2/3)
    expect(profile[0]![0]).toBe(0)
    expect(profile[0]![2]).toBe(0)
    expect(profile[2]![11]).toBe(0)
    const phrase=[0,3,4,0].flatMap((degree,i)=>tones(diatonic(major,degree)).map(n=>note(n+60,i*4)))
    expect(names(defaultHarmony(major,4,0,phrase,4,438).blocks)).toEqual(['C','F','G','C'])
  })
  it('holds locks across regeneration, supports one-slot edits and deterministic variations',()=>{
    const s=initial()
    s.blocks[2]!.locked=true
    const a=generate(s,'Start over',[])
    expect(a).toEqual(generate(s,'Start over',[]))
    expect(a[2]).toBe(s.blocks[2])
    const b=generate(s,'Rework',[],new Set([0]))
    expect(b.slice(1)).toEqual(s.blocks.slice(1))
    expect(chordName(b[0]!)).not.toBe(chordName(s.blocks[0]!))
  })
  it('resolves contextual stamps with neighboring chords and exact top-note anchoring',()=>{
    const source=[note(60),note(64),note(67),{...note(58),channel:'drums'},{...note(66),color:1},{...note(69),muted:true},note(50,12)]
    const guide=harmonicGuide(source,'keys',0,12)
    expect(guide).toEqual([{at:0,pitches:[60,64,67]}])
    const options:StampOptions={...major,stamp:'Auto bottom-up',channel:'keys',color:0,group:true,beat:4,snap:false,inversion:0,guide}
    const contextual=stampPitches(options,60,4)
    expect(contextual).not.toEqual([60,64,67])
    expect(contextual.every(n=>inScale(n,0,'Major'))).toBe(true)
    expect(stampPitches(options,60,48)).toEqual([60,64,67])
    for(const key of [60,62,64,65,67,69,71])expect(stampPitches({...options,stamp:'Auto top-down'},key,4).at(-1)).toBe(key)
  })
  it('keeps generated voices legal at keyboard edges under all voicing and scale options',()=>{
    for(const scale of Object.keys(scales) as Scale[])for(const voicing of voicings)for(const octave of [1,9]) {
      const key={scale,root:11}
      const blocks=progression(key,2).map((b,i)=>({...b,raise:i%2?4:-4,inversion:i%2?4:-4}))
      const s={...initial(),...key,voicing,blocks,octave,bass:true}
      expect(play(s).every(n=>n.pitch>=0&&n.pitch<=127&&n.length>0&&n.length<=2&&n.velocity<=1)).toBe(true)
    }
  })
})

describe('Chord performances and timing',()=>{
  it('resizes both sides on a snapped shared boundary, preserving the other endpoints',()=>{
    const s=initial(),a=resizeChord(s.blocks,1,1.99,1,true)
    expect(beginnings(a,0)).toEqual([0,4,10,12,16])
    expect(beginnings(resizeChord(a,1,12,1,true),0)).toEqual([0,4,11,12,16])
    expect(beginnings(resizeChord(a,1,4,1,false),0)).toEqual([0,4,14,16,20])
    expect(beginnings(s.blocks,0)).toEqual([0,4,8,12,16])
  })
  it('renders grouped arpeggios and keeps the fixed bass separate from chord inversions',()=>{
    const s=initial()
    s.blocks=parseProgression(s,'C/E G Am F',4) as Block[]
    s.performance='Arp'
    s.interval=1;s.density=100
    const notes=play(s),first=notes.filter(n=>n.start<4)
    expect(first.map(n=>n.pitch)).toEqual([52,60,64,67,60])
    expect(new Set(first.map(n=>n.group)).size).toBe(1)
    expect(new Set(notes.map(n=>n.group)).size).toBe(4)
    s.blocks[0]!.inversion=1
    expect(chordVoices(s)[0]).toEqual({main:[64,67,72],bass:52})
  })
  it('retains deterministic timing and dynamics and honors gate, subdivision and bounds',()=>{
    for(const performance of performances) {
      const s={...initial(),performance,bass:true,interval:.25,gate:80}
      const score=(s:Harmony)=>play(s).map(n=>[n.start,n.pitch,n.length,n.velocity])
      expect(score(s)).toEqual(score(s))
      expect(play(s).every(n=>n.start>=0&&n.start+n.length<=16)).toBe(true)
    }
    expect(performanceNotes(initial(),'s',2,999999)).toBeNull()
    expect(performanceNotes({...initial(),performance:'Chop',interval:1e-6},'s',2,0)).toBeNull()
  })
  it('only modifies notes starting in the generated time selection and preserves identities',()=>{
    const s=initial()
    const mid=note(61,4)
    const original=[note(61),mid,note(44,4),note(61,20)]
    expect(accompaniment(s,4,original,'Replace clashing').remove).toEqual(new Set([mid.id]))
    expect(accompaniment(s,4,original,'Replace all').remove.size).toBe(2)
    const snap=accompaniment(s,4,original,'Snap')
    expect(snap.replacements).toContainEqual({...mid,pitch:60})
    expect(mid.pitch).toBe(61)
  })
})
