import { describe, expect, it } from 'vitest'
import { emptyProject, makeChannel, type Note } from './model'
import { change, startHistory, stepNote, travel } from './project'
import { parseProject } from './persistence'
import { notation, notationDefaults, spelled } from './editorsNotation'
import { engrave, pageMarks } from './editorsEngraving'
import { scorePdf } from './editorsScorePdf'
import { musicXml, musicXmlParts, parseMusicXml, xmlImport } from './editorsMusicXml'

const setup=()=>{
  const p=emptyProject(),c=makeChannel('keys','Piano',1),a=p.patterns[0]!
  p.channels=[c]
  return {p,c,a}
}
const shape=(n:{pitch:number;start:number;length:number})=>[n.start,n.pitch,n.length]
const key=(a:number[],b:number[])=>a[0]!-b[0]!||a[1]!-b[1]!
describe('Piano roll notation',()=>{
  it('spells concert pitch and quantizes a read-only view',()=>{
    expect(spelled(60,false)).toMatchObject({letter:'C',octave:4,alter:0})
    expect(spelled(61,true)).toMatchObject({letter:'D',octave:4,alter:-1})
    const {c,p,a}=setup()
    const notes=[stepNote(c.id,.17,60,1.3),{...stepNote(c.id,4),muted:true},{...stepNote(c.id,5),slide:true}]
    const sheet=notation(p,a,notes)
    expect(sheet.count).toBe(1)
    expect(sheet.rounded).toBe(1)
    expect(sheet.bars[0]!.staff[0]![0]).toMatchObject({time:0,duration:12})
    expect(notes[0]!.start).toBe(.17)
    expect(()=>notation(p,{...a,length:1e6},notes)).toThrow(/512 measures/)
  })
  it('round trips ties, split hands, mixed note lengths, chord offsets, partial bars and meter changes',()=>{
    const {c,p,a}=setup()
    a.length=40
    p.markers=[{id:'change',name:'3/4',pattern:a.id,color:c.color,step:12,signature:{numerator:3,denominator:4}}]
    a.notes=[stepNote(c.id,0,48,19),stepNote(c.id,0,60,12),stepNote(c.id,0,63,4),
      stepNote(c.id,5,65,17),stepNote(c.id,16,72,8),stepNote(c.id,27,36,3)]
    const score=notation(p,a,a.notes,{...notationDefaults,flats:true})
    expect(score.bars[0]!.partial).toBe(true)
    const xml=musicXml(score,'Title & text','Strings <solo>')
    expect(xml.endsWith('</score-partwise>')).toBe(true)
    expect(xml).toContain('<tie type="start"/>')
    expect(xml).toContain('<alter>-1</alter>')
    const part=parseMusicXml(xml)[0]!
    expect(part.name).toEqual('Strings <solo>')
    expect(part.notes.map(shape).sort(key)).toEqual(a.notes.map(shape).sort(key))
    expect(part.signatures.map(t=>t.step)).toEqual([0,12])
    const plan=xmlImport(p,a.id,c.id,[part],'new')
    const history=change(startHistory(p),plan.apply)
    expect(parseProject(history.current).patterns[1]!.notes.length).toEqual(a.notes.length)
    expect(history.current.markers?.at(-1)).toMatchObject({step:12,pattern:plan.created!.id})
    expect(travel(history,false).current).toBe(p)
  })
  it('keeps independent parts and triplet timings',()=>{
    const {p,a,c}=setup()
    const notes=Array.from({length:12},(_,i)=>stepNote(c.id,i*4/3,60+i,4/3))
    const score=notation(p,a,notes,{...notationDefaults,grid:16})
    const xml=musicXmlParts([{score,name:'A'},{score,name:'B'}],'Triplets')
    const parts=parseMusicXml(xml)
    expect(parts.map(p=>p.name)).toEqual(['A','B'])
    expect(parts[1]!.notes.length).toBe(notes.length)
    const plan=xmlImport(p,a.id,c.id,parts,'insert',12,true)
    const copy=change(startHistory(p),plan.apply).current
    expect(copy.patterns[0]!.length).toBe(28)
    expect(copy.patterns[0]!.notes[23]!.start).toBeCloseTo(12+44/3)
    expect(copy.patterns[0]!.notes[12]!.color).toBe(1)
  })
  it('imports backup, forward, chord, transpose and unpitched notes, skipping ornamental cues and grace notes',()=>{
    const part=parseMusicXml(`<?xml version="1.0"?>
      <!DOCTYPE score-partwise PUBLIC "-//Recordare//DTD MusicXML 4.0 Partwise//EN" "http://example.invalid/music.dtd">
      <score-partwise><part id="test"><measure number="1"><attributes>
      <divisions>8</divisions><transpose><chromatic>-2</chromatic></transpose></attributes>
      <note><pitch><step>D</step><octave>4</octave></pitch><duration>8</duration></note>
      <note><chord/><pitch><step>F</step><octave>4</octave></pitch><duration>8</duration></note>
      <note><grace/><pitch><step>B</step><octave>3</octave></pitch></note>
      <backup><duration>8</duration></backup><forward><duration>4</duration></forward>
      <note><unpitched><display-step>E</display-step><display-octave>4</display-octave></unpitched><duration>4</duration></note>
      </measure></part></score-partwise>`)[0]!
    expect(part.notes.map(shape)).toEqual([[0,60,4],[0,63,4],[2,62,2]])
    expect(part.skipped).toBe(1)
  })
  it('rejects resource declarations, entity expansion, broken markup and oversized scores',()=>{
    for(const xml of [
      '<!DOCTYPE score-partwise SYSTEM "ignored"><score-partwise/>',
      '<!DOCTYPE score-partwise [<!ENTITY title "A">]><score-partwise/>',
      '<?xml-stylesheet href="ignored"?><score-partwise/>',
      '<score-partwise>'+('<node>'.repeat(100)),
      '<score-partwise><part><measure><forward><duration>100000000</duration></forward></measure></part></score-partwise>',
      '<score-partwise> <!--',
    ])expect(()=>parseMusicXml(xml)).toThrow(/MusicXML/)
  })
  it('renders stable multi-page vector content with valid byte offsets and no executable strings',()=>{
    const {p,a,c}=setup()
    a.length=512
    const notes:Note[]=Array.from({length:400},(_,i)=>stepNote(c.id,i,i%72+40,1))
    const book=engrave(notation(p,a,notes),{paper:'Letter',title:'A) Tj /OpenAction',space:7,label:'MIDI'})
    expect(book.pages.length).toBeGreaterThan(1)
    for(const [i] of book.pages.entries()){
      for(const op of pageMarks(book,i)){
        if('points' in op)for(const pt of op.points){
          expect(pt.every((n,j)=>Number.isFinite(n)&&n>=0&&n<=(j%2?book.height:book.width))).toBe(true)
        }
      }
    }
    const text=new TextDecoder().decode(scorePdf(book))
    expect(text.startsWith('%PDF-1.4')).toBe(true)
    expect(text.trim().endsWith('%%EOF')).toBe(true)
    expect(text).not.toContain('/OpenAction')
    const xref=Number(text.match(/startxref\n(\d+)/)?.[1])
    const offsets=text.slice(xref).split('\n')
    expect(offsets[0]).toBe('xref')
    offsets.slice(3,3+4+book.pages.length*2).forEach((line,i)=>{
      expect(text.slice(Number(line.slice(0,10))).startsWith((i+1)+' 0 obj')).toBe(true)
    })
  })
})
