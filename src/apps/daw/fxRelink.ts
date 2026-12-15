import { decodeAudio } from './persistence'
import type { Effect } from './model'
import type { Library, LibraryEntry } from './library'
import { importImpulseWithPeak, storeImpulse, validImpulsePath, type Impulse } from './fxImpulse'

const fold=(text:string)=>text.normalize('NFC').toLowerCase()
export async function loadResponse(file:File){
  if(!/\.(wv|mp3|flac)$/i.test(file.name))return importImpulseWithPeak(file)
  if(file.size>8*1048576)throw new Error('Choose a compressed impulse no larger than 8 MiB.')
  const {audio}=await decodeAudio(file)
  if(audio.numberOfChannels>2||audio.duration>8)throw new Error('Choose a mono or stereo impulse up to eight seconds.')
  const left=audio.getChannelData(0),right=audio.getChannelData(audio.numberOfChannels-1)
  let peak=0
  for(let i=0;i<audio.length;i++)peak=Math.max(peak,Math.abs(left[i]!),Math.abs(right[i]!))
  return {impulse:storeImpulse(file.name,left,right),peak:Math.min(64,peak)}
}

// Imported paths only identify a file in an already approved catalog.
// Never append project data to an OS path. Keep ambiguous matches offline.
export async function relinkImpulses(effects:readonly (Effect|null|undefined)[],library:Library){
  const entries=new Map<string,LibraryEntry[]>()
  const references=effects.filter((fx):fx is Effect=>(fx?.type==='convolver'||fx?.type==='scratcher')&&!fx.impulse&&validImpulsePath(fx.impulsePath))
  if(references.length)for(const entry of library.entries){
    if(!validImpulsePath(entry.name))continue
    const key=fold(entry.name)
    const list=entries.get(key)??[]
    list.push(entry)
    entries.set(key,list)
  }
  const cache=new Map<LibraryEntry,{impulse:Impulse;peak:number}|null>()
  const missing:string[]=[]
  let loaded=0,bytes=0
  for(const fx of references){
    const path=fx.impulsePath!
    const matches=entries.get(fold(path.split('/').at(-1)!))??[]
    let file=matches.length===1?matches[0]:undefined
    if(!file&&matches.length>1&&path.includes('/')){
      const suffix='/'+fold(path)
      const exact=matches.filter(entry=>('/'+fold(entry.relative.replaceAll('\\','/'))).endsWith(suffix))
      if(exact.length===1)file=exact[0]
    }
    if(file&&!cache.has(file)&&cache.size<96&&bytes<64*1048576){
      try{cache.set(file,await loadResponse(await file.file()))}
      catch{cache.set(file,null)}
    }
    const found=file&&cache.get(file)
    if(!found||bytes+found.impulse.pcm.length>64*1048576){missing.push(path);continue}
    fx.impulse={...found.impulse}
    fx.params={...fx.params,irPeak:found.peak}
    delete fx.impulsePath
    bytes+=found.impulse.pcm.length
    loaded++
  }
  return {loaded,missing}
}
