import { adaptedScore } from './editorsPyFactory'
import { pianoPreview, type PianoPreview } from './editorsPyScore'
import { scriptPlan, type ScriptInput, type ScriptMode } from './editorsScript'
import { program } from './editorsScriptData'

export type PianoPreset={
  version:2;name:string;source:string;seed:number;values:[string,number][];mode:ScriptMode
}
const libraryKey='orion.daw.piano-source.library.1'
export const maxText=65536
export const maxPreset=256*1024
export const modes:ScriptMode[]=['Replace','Layer','New pattern']
export function pianoPreset(source:string,name='Score script'):PianoPreset{
  return {version:2,name:name.trim().slice(0,80)||'Score script',source,mode:'Replace',seed:1,values:[]}
}
export const examples:PianoPreset[]=[
  pianoPreset(`import flpianoroll as flp

def createDialog():
    f = flp.ScriptDialog("Echo harmony", "Repeat notes at a new pitch.")
    f.addInputKnobInt("Interval", 7, -24, 24)
    f.addInputKnobInt("Delay (steps)", 2, 0, 16)
    f.addInputKnob("Echo level", 0.6, 0, 1)
    return f

def apply(form):
    delay = form.getInputValue("Delay (steps)")
    for i in range(score.noteCount):
        echo = score.getNote(i).clone()
        echo.time += int(score.PPQ * delay / 4)
        echo.number += form.getInputValue("Interval")
        echo.velocity *= form.getInputValue("Echo level")
        score.addNote(echo)`,'Echo harmony'),
  pianoPreset(`from flpianoroll import *
import random

def createDialog():
    f = ScriptDialog("Broken chords", "Loop a four-note motif.")
    f.addInputKnobInt("Bass note", 48, 24, 84)
    f.addInputCombo("Chord", ["Minor", "Major", "Suspended"], 0)
    f.addInputKnobInt("Repeats", 2, 1, 16)
    return f

def apply(f):
    third = [3, 4, 5][f.getInputValue("Chord")]
    motif = [0, third, 7, 12]
    for i in range(f.getInputValue("Repeats") * 4):
        n = Note()
        n.number = f.getInputValue("Bass note") + motif[i % 4]
        n.time = i * score.PPQ // 2
        n.length = score.PPQ // 3
        n.velocity = random.uniform(0.5, 0.9)
        n.pan = 0.25 + 0.5 * (i % 2)
        score.addNote(n)`,'Broken chords'),
  pianoPreset(`import flpianoroll as flp

def createDialog():
    f = flp.ScriptDialog("Offbeat accents", "Select alternate subdivisions.")
    f.addInputKnobInt("Division", 2, 1, 8)
    f.addInputCheckbox("Invert", False)
    return f

def apply(f):
    ticks = flp.score.PPQ / f.getInputValue("Division")
    for i in range(flp.score.noteCount):
        n = flp.score.getNote(i)
        n.selected = round(n.time / ticks) % 2 != f.getInputValue("Invert")`,'Offbeat accents'),
]
export function readPianoPreset(raw:unknown):PianoPreset{
  if(!raw||typeof raw!=='object'||!('version' in raw)||raw.version!==2||
    !('name' in raw)||typeof raw.name!=='string'||!raw.name.trim()||raw.name.length>80||
    !('seed' in raw)||typeof raw.seed!=='number'||!Number.isSafeInteger(raw.seed)||raw.seed<0||raw.seed>2147483647||
    !('mode' in raw)||typeof raw.mode!=='string'||!modes.includes(raw.mode as ScriptMode)||
    !('source' in raw)||typeof raw.source!=='string'||new TextEncoder().encode(raw.source).length>maxText||
    !('values' in raw)||!Array.isArray(raw.values)||raw.values.length>64||
    raw.values.some(x=>!Array.isArray(x)||x.length!==2||typeof x[0]!=='string'||x[0].length>128||!Number.isFinite(x[1])))
    throw Error('Choose a Piano roll score preset.')
  return {...pianoPreset(raw.source,raw.name),seed:raw.seed,mode:raw.mode as ScriptMode,values:raw.values}
}
export async function readScoreFile(file:File){
  if(file.size>maxPreset)throw Error('Choose a smaller score preset.')
  if(/\.pyscript$/i.test(file.name)){
    if(file.size>maxText)throw Error('Keep the score script under 64 KiB.')
    return pianoPreset(await adaptedScore(await file.text()),file.name.replace(/\.pyscript$/i,''))
  }
  return readPianoPreset(JSON.parse(await file.text()))
}
export function pianoPresets(){
  try{
    const arr:unknown=JSON.parse(localStorage.getItem(libraryKey)??'[]')
    if(Array.isArray(arr))return arr.slice(0,32).flatMap(raw=>{try{return [readPianoPreset(raw)]}catch{return []}})
  }catch{/* Library may be unavailable in private sessions. */}
  return []
}
export function savePianoPreset(preset:PianoPreset,remove=false){
  const list=pianoPresets().filter(item=>item.name!==preset.name)
  if(!remove)list.unshift(readPianoPreset(preset))
  if(list.length>32)throw Error('Remove a script before saving another.')
  localStorage.setItem(libraryKey,JSON.stringify(list))
  return list
}
export function preparePiano(input:ScriptInput,p:PianoPreset){
  return pianoPreview(input,p.source,new Map(p.values),p.seed)
}
export function applyPiano(input:ScriptInput,result:PianoPreview,p:PianoPreset){
  if(result.selectionOnly&&result.selection)return {selected:result.selection}
  if(!result.original.length&&!result.next.length)throw Error('Add notes first or choose a generator.')
  if(!result.next.length&&p.mode==='Replace')return {plan:{next:[],created:undefined,remove:new Set(result.original.map(n=>n.id))}}
  const plan=scriptPlan(input,result,program(p.name),p.mode)
  if(typeof plan==='string')throw Error(plan)
  const ids=result.selection
  const selection=ids?new Set(plan.next.filter((_,i)=>ids.has(result.next[i]!.id)).map(n=>n.id)):undefined
  return {plan,selection}
}
let last:PianoPreset|undefined
export function rememberPiano(p?:PianoPreset){last=p}
export function recentPiano(){return last}
