// @vitest-environment node
import { expect, it } from 'vitest'
import { newProject, stepNote } from './project'
import { adaptedScore, arpSource, humanizeSource } from './editorsPyFactory'
import { pianoPreview } from './editorsPyScore'

function score(){
  const project=newProject()
  const channel=project.channels[0]!.id
  const pattern=project.patterns[0]!
  pattern.notes=[60,64,67].map(pitch=>stepNote(channel,0,pitch,4,.5))
  return {project,pattern,notes:pattern.notes,selected:false,channel,root:0,scale:'Major' as const,color:0,follow:false}
}

it('uses exact file contents for translations and never falls back by filename or function names',async()=>{
  const changed='def rand_int(seed):\n    while True:\n        pass'
  expect(await adaptedScore(changed)).toBe(changed)
  expect(()=>pianoPreview(score(),changed)).toThrow(/syntax/)
})
it('plays a stepped chord from the active colors only, quantized to PPQ',()=>{
  const input=score()
  input.notes[2]!.color=3
  const settings=new Map([['Note probability',1],['Color',1],['Mode',1],['Note length',.5]])
  const result=pianoPreview(input,arpSource,settings)
  expect(result.translation).toBeTruthy()
  expect(result.fields).toHaveLength(6)
  const hits=result.next.filter(n=>n.color===0)
  expect(hits.map(n=>[n.pitch,n.start,n.length])).toEqual([[60,0,.5],[64,1,.5],[60,2,.5],[64,3,.5]])
  expect(result.next.filter(n=>n.color===3)).toEqual([input.notes[2]])
  expect(input.pattern.notes).toHaveLength(3)
  settings.set('Note probability',0)
  expect(pianoPreview(input,arpSource,settings).next).toEqual([input.notes[2]])
})
it('translates humanize distributions with fixed, repeatable random streams and explicit limits',()=>{
  const input=score()
  const settings=new Map([['Start time range',0],['Start time offset',1],['Duration range',0],
    ['Duration offset',-1],['Velocity range',0],['Velocity offset',.5],['Seed',3]])
  const result=pianoPreview(input,humanizeSource,settings)
  expect(result.fields).toHaveLength(9)
  expect(result.next[0]).toMatchObject({start:.25,velocity:.75,length:1/240})
  input.project.ppq=96
  expect(pianoPreview(input,humanizeSource,settings).next[0]).toMatchObject({start:.25,velocity:.75,length:1/24})
  settings.set('Velocity range',.8)
  for(let i=0;i<3;i++){
    settings.set('Distribution',i)
    expect(pianoPreview(input,humanizeSource,settings,10).next).toEqual(pianoPreview(input,humanizeSource,settings,24).next)
  }
})
