import { importMidi, exportMidi } from './formatsMidi'
import { emptyProject, makeChannel, type Note } from './model'

const limit=16*1024*1024
const type='audio/midi'
const custom='web '+type
const types=[type,'audio/x-midi','application/x-midi',custom]
const prefix='data:'+type+';base64,'
const invalid='Copy MIDI notes first, or use Open score or MIDI to import a file.'
const unavailable='Clipboard access is unavailable here. Use a MIDI file instead.'
const tooLarge='The MIDI clipboard limit is 16 MiB. Paste a shorter selection.'

// A note clipboard is independent of the source mixer, swing, rack loops,
// tuning and plugin. Use an offline MIDI Out score to preserve color groups
// as channels, including an untransposed middle C on percussion rows.
export function copyMidiNotes(notes:Note[],name:string,bpm:number) {
  const source=notes.filter(n=>!n.muted&&!n.slide&&n.velocity>0)
  if(!source.length)throw Error('Select at least one sounding note.')
  const score=emptyProject(),pattern=score.patterns[0]!
  score.bpm=bpm
  const c=makeChannel('midiout',name,0)
  c.midiOut!.colorChannels=true
  score.channels=[c]
  const start=source.reduce((at,n)=>Math.min(at,n.start),Infinity)
  pattern.notes=source.map(n=>({...n,channel:c.id,start:n.start-start}))
  pattern.length=pattern.notes.reduce((end,n)=>Math.max(end,n.start+n.length),1/1024)
  if(pattern.length>1_000_000)throw Error('Choose a shorter MIDI selection.')
  return exportMidi(score,'pattern',pattern.id)
}

export function readMidiNotes(bytes:Uint8Array,channel:string,start:number,budget:number){
  if(bytes.length>limit)throw Error(tooLarge)
  if(String.fromCharCode(...bytes.subarray(0,4))!=='MThd')throw Error(invalid)
  const {project}=importMidi(bytes,'Clipboard.mid',true)
  const notes=project.patterns.flatMap(p=>p.notes)
  if(notes.length>budget)throw Error('This paste would exceed the project limit of 250,000 notes.')
  if(!Number.isFinite(start)||start<0||notes.some(n=>n.start+start+n.length>1_000_000))
    throw Error('Choose an earlier position for these notes.')
  return notes.map(n=>({...n,start:n.start+start,channel}))
}

export function midiText(bytes:Uint8Array){
  if(bytes.length>limit)throw Error(tooLarge)
  const pieces:string[]=[]
  for(let at=0;at<bytes.length;at+=32768)pieces.push(String.fromCharCode(...bytes.subarray(at,at+32768)))
  return prefix+btoa(pieces.join(''))
}

export function fromMidiText(text:string){
  if(text.length>4*Math.ceil(limit/3)+128)throw Error(tooLarge)
  const value=text.trim()
  const head=/^data:audio\/(?:x-)?midi;base64,/i.exec(value)
  if(!head)throw Error(invalid)
  let bytes:string
  try{bytes=atob(value.slice(head[0].length))}catch{throw Error(invalid)}
  if(bytes.length>limit)throw Error(tooLarge)
  return Uint8Array.from(bytes,c=>c.charCodeAt(0))
}

// Browsers allow different clipboard types. Write a lossless text fallback
// alongside the binary payload when custom Web clipboard formats are allowed.
export async function writeMidiClipboard(bytes:Uint8Array,clipboard=navigator.clipboard) {
  const text=midiText(bytes)
  if(clipboard?.write&&typeof ClipboardItem!=='undefined'){
    const format=types.find(t=>ClipboardItem.supports?.(t))
    if(format){
      const payload=new Blob([new Uint8Array(bytes)],{type})
      await clipboard.write([new ClipboardItem({[format]:payload,'text/plain':new Blob([text],{type:'text/plain'})})])
      return
    }
  }
  if(!clipboard?.writeText)throw Error(unavailable)
  await clipboard.writeText(text)
}

export async function readMidiClipboard(clipboard=navigator.clipboard) {
  if(!clipboard?.read){
    if(!clipboard?.readText)throw Error(unavailable)
    return fromMidiText(await clipboard.readText())
  }
  const data=await clipboard.read()
  for(const item of data){
    const format=types.find(t=>item.types.includes(t))
    if(!format)continue
    const blob=await item.getType(format)
    if(blob.size>limit)throw Error(tooLarge)
    return new Uint8Array(await blob.arrayBuffer())
  }
  for(const item of data)if(item.types.includes('text/plain')){
    const text=await item.getType('text/plain')
    if(text.size>4*Math.ceil(limit/3)+128)throw Error(tooLarge)
    return fromMidiText(await text.text())
  }
  throw Error(invalid)
}
