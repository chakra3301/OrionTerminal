// @vitest-environment node
import { expect, it } from 'vitest'
import { newProject,stepNote } from './project'
import { updateItems } from './editorsTimeline'
import { parseProject } from './persistence'
import { applyPiano, examples, pianoPreset, preparePiano, readPianoPreset } from './editorsPyPreset'
import { pianoPreview } from './editorsPyScore'
import type { ScriptInput } from './editorsScript'

function score():ScriptInput {
  const project=newProject(),pattern=project.patterns[0]!,channel=project.channels[0]!.id
  pattern.notes=[stepNote(channel,0,60,4,.2),stepNote(channel,2,63,1,.65),stepNote(channel,4,67,1,.85)]
  return {project,pattern,notes:pattern.notes,selected:false,channel,root:2,scale:'Major',color:2,follow:true}
}

it('reads a typed score generator, control defaults, seeded variation and list comprehensions',()=>{
  const s=score()
  s.project.ppq=192
  const text=`import flpianoroll as flp
import random
def createDialog() -> flp.ScriptDialog:
    form = flp.ScriptDialog("Voices", "Voice generator")
    form.AddInputCombo("Root", [str(i) for i in range(36, 48)], 1)
    form.addInputKnobInt("Count", 2, 1, 8)
    form.addInputCheckbox("Alternate", True)
    return form

def apply(form: flp.ScriptDialog) -> None:
    """Notes are expressed in project ticks."""
    score.clearNotes(True)
    for i in range(form.getInputValue("Count")):
        n = flp.Note()
        n.number = form.GetInputValue("Root") + 36 + i
        n.time = i * score.PPQ // 2
        n.length = score.PPQ
        n.color = i % 2 if form.GetInputValue("Alternate") else 0
        n.velocity = random.uniform(0.2, 0.5)
        n.group = 4
        score.addNote(n)`
  const p={...pianoPreset(text),values:[['Count',4] as [string,number]]}
  const a=preparePiano(s,readPianoPreset(JSON.parse(JSON.stringify(p))))
  expect(a.fields[0]!.choices).toHaveLength(12)
  expect(a.next.map(n=>[n.pitch,n.color,n.start,n.length])).toEqual([[37,0,0,4],[38,1,2,4],[39,0,4,4],[40,1,6,4]])
  expect(a.next[0]!.group).toEqual(a.next[3]!.group)
  expect(a.next.map(n=>n.velocity)).toEqual(preparePiano(s,p).next.map(n=>n.velocity))
  expect(s.pattern.notes).toHaveLength(3)
})

it('maps pitch, ticks, slide, portamento, pan, release, modulation, group and selection without touching input objects',()=>{
  const s=score()
  const input=structuredClone(s.notes)
  const out=pianoPreview(s,`from flpianoroll import *
def adjust(n, i):
    n.pitchofs = -7
    n.fcut = 0.3
    n.fres = 0.4
    n.pan = 0.25
    n.release = 0.1
    n.slide = i == 0
    n.porta = not n.slide
    n.selected = 61 < n.number < 66
def apply(f):
    for i in range(score.noteCount):
        adjust(score.getNote(i), i)
    score.deleteNote(2)`)
  expect(s.notes).toEqual(input)
  expect(out.next[0]).toMatchObject({fine:-70,modX:.3,modY:.4,pan:-.5,release:.1,slide:true,portamento:false})
  expect(out.next[1]).toMatchObject({slide:false,portamento:true})
  expect([...out.selection!]).toEqual([s.notes[1]!.id])
})

it('handles slices, tuple assignment, bounded lists and nested functions for rhythm generation',()=>{
  const s=score()
  const result=pianoPreview(s,`import flpianoroll as flp
def rotate(notes, n):
    return notes[n:] + notes[:n]
def apply(form):
    nums = [x + 3 for x in range(8) if x % 2 == 0]
    a, b = 0, 2
    for i in range(3):
        a, b = b, a + b
    if (n := len(nums)) != 4:
        return
    nums.append(a)
    for x in rotate(nums, -1):
        note = flp.Note()
        note.number = x + 36
        note.time = x * flp.score.PPQ
        score.addNote(note)`)
  expect(result.next.map(n=>n.pitch)).toEqual([60,63,67,39,40,41,43,45])
})

it('applies selection-only scripts, layering, new patterns and replacement to valid projects',()=>{
  for(const example of examples)for(const mode of ['Layer','Replace','New pattern'] as const){
    const s=score(),p={...example,mode}
    const out=preparePiano(s,p)
    const result=applyPiano(s,out,p)
    if(result.selected){
      expect([...result.selected]).toEqual([s.notes[1]!.id]);continue
    }
    const plan=result.plan!
    if(plan.created)s.project.patterns.push(plan.created)
    else updateItems(s.project,s.pattern.id,plan.next,plan.remove)
    expect(parseProject(JSON.parse(JSON.stringify(s.project))).patterns.length).toBe(mode==='New pattern'?2:1)
  }
})

it('rejects dynamic execution, arbitrary imports or fields, unbounded work and malformed input before editing',()=>{
  const s=score(),before=JSON.stringify(s.project)
  for(const [command,reason] of [
    ['import os','Only flpianoroll'],['eval("1")','Unsupported function'],['score.__class__','Unsupported name'],
    ['open("song")','Unsupported function'],['score.noteCount = 0','Only note properties'],
    ['score.getNote(0).constructor = 1','Unsupported score'],['score.getNote(0).number = 1 / 0','finite number'],
    ['for i in range(1000000):\n        pass','40,000'],['a = [1] * 500001','too much data'],
    ['for x in range(40000):\n        for y in range(300):\n            pass','too much data'],
    ['apply(form)','cannot recurse'],['while True:\n        pass','syntax'],['score.getNote(-1)','index'],
  ] as const){
    const source='def apply(form):\n    score.getNote(0).number = 48\n    '+command
    expect(()=>pianoPreview(s,source)).toThrow(reason)
    expect(JSON.stringify(s.project)).toBe(before)
  }
  expect(()=>pianoPreview(s,'#'.repeat(65537))).toThrow('64 KiB')
  expect(()=>readPianoPreset({...examples[0],values:[['Knob',Infinity]]})).toThrow()
})
