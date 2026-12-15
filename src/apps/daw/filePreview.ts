import { renderMix } from './audio'
import { readMixerPreset } from './mixerState'
import { importMixerPreset, importSequence, preparePatcher } from './formats'
import { importAutomationPreset, prepareAutomationPreset } from './formatsAutomationPreset'
import { wavePcm } from './formatsDirectWave'
import { waveTempo } from './formatsSlices'
import { previewTempo } from './librarySearch'
import { emptyProject, makeChannel, songEnd, type Channel, type Project } from './model'
import { audioExt, decodeAudio, parseProject } from './persistence'
import { stepNote } from './project'
import { tempoMap } from './tempo'

export type FilePreview={index:number;audio:AudioBuffer;peaks:number[];bpm?:number;full:boolean;signal:AbortSignal;tone?:boolean}

export function peaks(audio:AudioBuffer,signal?:AbortSignal) {
  const bars=512
  const levels=Array<number>(bars).fill(0)
  for(let ch=0;ch<Math.min(2,audio.numberOfChannels);ch++){
    const data=audio.getChannelData(ch)
    for(let i=0;i<bars;i++){
      signal?.throwIfAborted()
      const start=Math.floor(i*data.length/bars),end=Math.max(start+1,Math.floor((i+1)*data.length/bars))
      let peak=levels[i]!
      for(let n=start;n<end;n++)peak=Math.max(peak,Math.abs(data[n]!))
      levels[i]=Math.min(1,peak)
    }
  }
  return levels
}

// Auditions never instantiate third-party plugins, modify the active project,
// or send events to an external MIDI port.
async function previewScore(file:File,project:Project,target:Channel|undefined,signal:AbortSignal) {
  if(file.size>16*1024*1024)throw new Error('Open scores larger than 16 MiB to audition them.')
  const bytes=new Uint8Array(await file.arrayBuffer())
  signal.throwIfAborted()
  const synth=/\.(gmsynth|dmpatch|tbio|mrp)$/i.test(file.name)
  const fst=synth||/\.(fst|orionmix)$/i.test(file.name)
  const mid=/\.midi?$/i.test(file.name)
  const p=emptyProject()
  p.bpm=project.bpm
  let tone=false
  const curve=fst&&!synth&&importAutomationPreset(bytes,file.name)
  if(curve) {
    // Isolated sustained note, with the loaded curve driving its mixer
    // volume. The user's actual destination is chosen only on import.
    tone=true
    p.signature=project.signature
    const ch=makeChannel('osc3','Preview',1)
    p.channels.push(ch)
    const clip=prepareAutomationPreset(p,curve,{insert:1,target:'volume'},{kind:'new',step:0,track:1})
    clip.apply(p)
    const pat=p.patterns[0]!
    const length=pat.length=Math.min(clip.length,p.bpm*2)
    pat.notes=[stepNote(ch.id,0,60,length,.6)]
    p.clips=[{id:pat.id,pattern:pat.id,track:0,start:0,length}]
  }else if(fst) {
    const strip=synth?undefined:readMixerPreset(bytes,file.name,p.bpm)?.state
    const fx=synth||strip?undefined:importMixerPreset(bytes,p.bpm)
    const patch=strip||fx||synth?undefined:preparePatcher(bytes,file.name,p,1)
    if(patch)patch.apply(p)
    if(strip||fx||patch?.kind==='effect') {
      p.channels.push(makeChannel('pluck','Test',1))
      if(strip)p.inserts[1]={...strip,effects:strip.effects.map(f=>f?.type==='native'?null:f)}
      if(fx)p.inserts[1]!.effects[0]=fx.effect
    }else if(!patch){
      const data=importSequence(bytes,file.name).project
      parseProject(data)
      const ch=data.channels[0]
      if(!ch||ch.voice==='native'||ch.voice==='midiout')throw new Error('Open this preset in the Channel rack to use it.')
      if(ch.voice==='sample'&&!ch.sample&&!ch.drum&&!ch.font&&!ch.directWave&&!ch.additive&&!ch.slices&&!ch.granular&&!ch.traveller){
        // A settings preset may have no source at all. Audition its
        // controls on a generated tone, never a path from the file.
        tone=true
        Object.assign(ch,wavePcm(1,44100,44100,(_,i)=>{
          const x=2*Math.PI*261.6256*i/44100
          return (.4*Math.sin(x)+.12*Math.sin(3*x)+.05*Math.sin(5*x))*Math.min(1,i/100,(44100-i)/2200)
        }))
      }
      p.channels.push({...ch,insert:1})
    }
    const lead=p.channels[0]!
    if(lead.drum&&!lead.drum.pads.some(p=>p.layers.some(l=>l.sample||l.voice!=='sample')))
      throw new Error('Load this drum preset and link the samples to audition it.')
    const pat=p.patterns[0]!
    const notes=lead.drum?lead.drum.pads.slice(0,4).map(p=>p.pitch):lead.percussion?.kind==='drumaxx'?lead.percussion.pads!.slice(0,4).map(p=>p.key):lead.percussion?.kind==='drumsynth'?[36,42,38,46]:[60,67,63,72]
    pat.notes=notes.map((pitch,i)=>stepNote(lead.id,i*3,pitch,2.5,.76))
  } else {
    if(!mid&&!/\.fsc$/i.test(file.name))throw new Error('Select a sample, MIDI file or preset to preview.')
    if(mid?bytes.length<4||new DataView(bytes.buffer).getUint32(0)!==0x4d546864:
      bytes.length<10||new DataView(bytes.buffer).getUint16(8,true)!==16)throw new Error('The file header does not match its extension.')
    const score=importSequence(bytes,file.name).project
    parseProject(score)
    if(score.patterns.reduce((sum,pat)=>sum+pat.notes.length,0)>20000)throw new Error('Open this score to audition all notes.')
    if(target&&(target.voice==='native'||target.voice==='midiout'))throw new Error('Choose a built-in channel for MIDI preview.')
    for(const c of score.channels){
      const ch=target??makeChannel('keys','Piano',1)
      p.channels.push({...ch,id:c.id,insert:1,muted:false,solo:false})
    }
    p.patterns=score.patterns
    p.clips=score.clips
    p.bpm=mid?score.bpm:p.bpm
    p.automation=score.automation.filter(a=>a.target==='tempo')
    p.signature=score.signature
  }
  parseProject(p)
  const mode=p.clips.length?'song':'pattern'
  const pat=p.patterns.find(a=>a.notes.length)
  if(!pat)throw new Error('This file has no playable notes.')
  const end=Math.min(tempoMap(p,mode,pat.id).step(30),mode==='song'?songEnd(p):pat.length)
  const audio=await renderMix(p,mode,pat.id,false,{start:0,end},44100,signal)
  return {audio,bpm:p.bpm,tone}
}

export async function filePreview(index:number,file:File,p:Project,signal:AbortSignal,full:boolean,target?:Channel):Promise<FilePreview>{
  let audio:AudioBuffer,bpm:number|undefined
  let tone=false
  if(audioExt.test(file.name)){
    audio=(await decodeAudio(file)).audio
    signal.throwIfAborted()
    const cues=/\.wav$/i.test(file.name)?waveTempo(new Uint8Array(await file.slice(0,1048576).arrayBuffer())):undefined
    bpm=previewTempo(file.name,audio.duration,cues?.beats,cues?.bpm)
  }else ({audio,bpm,tone}=await previewScore(file,p,target,signal))
  return {index,audio,bpm,peaks:peaks(audio,signal),signal,full,tone}
}
