import type { Channel, Clip, Project } from './model'
import { dbGain, gainDb } from './clipGain'
import { selectedAudio, switchValue, type ClipSourceSettings, type ClipSwitch, type ResizeAudio } from './editorsAudio'
import { refreshFades } from './editorsFades'
import { transform } from './editorsTimeline'
import type { TempoMap } from './tempo'

export type ClipChanges=ClipSourceSettings&{
  gain?:number; mute?:ClipSwitch
  start?:number; duration?:number; offset?:number; edge?:ResizeAudio
}
export function clipProperties(p:Project,selected:Set<string>,audio:Map<string,Channel>,clock:TempoMap,
  focus:Clip,input:ClipChanges){
  const clips=p.clips.filter(c=>selected.has(c.id)&&audio.has(c.pattern))
  if(!clips.length||!clips.includes(focus))return 'Select an audio clip on the Playlist.'
  const {gain,mute,start,duration,offset,edge}=input
  const position=start!==undefined||duration!==undefined||offset!==undefined
  if(position&&clips.length!==1)return 'Choose one clip to edit timing.'
  if(![gain,input.pan,input.tune,start,duration,offset].every(v=>v===undefined||Number.isFinite(v)))
    return 'Enter a numeric value.'
  if((start!==undefined&&(start<0||start>1e6))||(duration!==undefined&&(duration<1e-7||duration>1e6))||
    (offset!==undefined&&(offset<0||offset>1e6)))return 'Choose a valid position and positive duration.'
  const resize=duration!==undefined&&edge&&edge!=='trim'&&duration!==focus.length?{mode:edge,length:duration}:undefined
  const plan=selectedAudio(p,selected,audio,clock,{...input,resize},focus.pattern)
  if(typeof plan==='string')return plan
  const originals=new Map(clips.map(c=>[c.id,c]))
  const apply=(draft:Project)=>{
    plan.apply(draft)
    for(const c of draft.clips){
      const previous=originals.get(c.id)
      if(!previous)continue
      if(gain!==undefined)c.gain=dbGain(gain+(input.increment?gainDb(previous.gain??1):0))
      if(mute)c.muted=switchValue(previous.muted,mute)
      if(start!==undefined)c.start=start
      if(offset!==undefined)c.offset=offset
      if(duration!==undefined&&!resize)Object.assign(c,transform(c,duration-c.length,'right',0,duration))
    }
    if(position||mute)refreshFades(draft,p.clips,new Set(originals.keys()),new Set())
  }
  return {id:plan.id,apply}
}
