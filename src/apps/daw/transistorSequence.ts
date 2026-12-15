import { makePattern, clamp } from './model'
import { stepNote } from './project'
import { defaultPhrase, type TransistorPatch } from './transistor'
import { phraseEvents } from './transistorAudio'

export function transistorPattern(p:TransistorPatch,channel:string,number:number){
  const program=p.programs[p.selected]!
  const phrase=p.phrases[program.phrase]??defaultPhrase()
  const pat=makePattern(number,phrase.length)
  pat.name=phrase.name||'Sequence '+(program.phrase+1)
  if(p.sequencer){
    pat.notes.push(stepNote(channel,0,p.selected,phrase.length,100/128))
    return pat
  }
  // At 15 BPM one second is one sixteenth. Reuse the live timing routine
  // so shuffle, gate lengths and rests carry over to the piano roll.
  for(const n of phraseEvents(phrase,15,0,phrase.length)){
    const pitch=clamp(n.pitch+program.transpose,0,127)
    pat.notes.push({...stepNote(channel,n.start,pitch,n.end-n.start,n.accent?1:100/128),
      ...(n.from!==undefined?{portamento:true}:{})})
  }
  return pat
}
