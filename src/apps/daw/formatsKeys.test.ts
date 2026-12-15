import { describe, expect, it } from 'vitest'
import { emptyProject, makeChannel } from './model'
import { exportFlp, exportFst, exportMidi, importSequence } from './formats'
import { stepNote } from './project'
import { parseProject } from './persistence'
import { chTarget } from './automation'
import { defaultKeys, keyBanks, keyNames } from './keysSettings'

describe('FL Keys project exchange',()=>{
  it('preserves the bank, every control, automation and General MIDI sound family',()=>{
    for(const [index,name] of keyBanks.entries()){
      const p=emptyProject(),c=makeChannel('flkeys','Piano',1)
      c.piano=defaultKeys(name)
      c.piano.values[14]=.123
      p.channels.push(c)
      p.patterns[0]!.notes.push(stepNote(c.id,0,63,4,.9))
      p.automation=keyNames.map((_,i)=>({insert:1,target:chTarget(c.id,`piano${i}`),id:String(i),
        points:[{step:0,value:.125},{step:16,value:.875}]}))
      for(const [filename,data] of [['piano.flp',exportFlp(p)],['piano.fst',exportFst(p,c.id)]] as const) {
        const out=parseProject(importSequence(data,filename).project)
        expect(out.channels[0]).toMatchObject({voice:'flkeys',source:'FL Keys',piano:c.piano})
        if(filename.endsWith('.flp'))expect(out.automation.map(a=>a.target.split(':').at(-1)).sort())
          .toEqual(keyNames.map((_,i)=>'piano'+i).sort())
      }
      const midi=exportMidi(p,'pattern',p.patterns[0]!.id)
      expect(importSequence(midi,'keys.mid').project.channels[0]?.midiProgram).toBe([0,0,4,16][index])
    }
  })
})
