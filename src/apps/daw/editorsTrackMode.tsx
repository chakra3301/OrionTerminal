import { emptySlot } from './routingGraph'
import { nextArmed } from './captureRoutes'
import { icons } from './editorsTrackIcon'
export { TrackIcon } from './editorsTrackIcon'
import { type DragEvent, type MouseEvent } from 'react'
import { usePopup, type MenuItem } from './controls'
import { addChannel, effects, kits, synths } from './project'
import { makePattern, stepsPerBar, uid, type Channel, type EffectType, type Pattern, type Voice } from './model'
import { setEffect } from './Mixer'
import { detachTrack, linkAudioTrack, linkInstrumentTrack, unusedInsert } from './editorsLinks'
import { setTrack } from './editorsTracks'
import { sourceLength } from './editorsSources'
import type { EditorProps } from './Editors'

const byVoice:Partial<Record<Voice,number>>={keys:12,pad:86,bass:14,pluck:2,kick:5,snare:4,clap:132,tom:79,hat:6,openhat:6}

export function useTrackMode(props:EditorProps,audio:Map<string,Channel>,choose:(row:number)=>void) {
  const {project:p,edit,selectChannel,selectPattern,openMixer,openChannel,recordTrack,recordBus,armBus,armMany,recording}=props
  const armed=props.recordBuses??(recordBus!==undefined?[recordBus]:[])
  const {message}=usePopup()
  const error=(body:string)=>message('Track mode',body)
  function activate(row:number) {
    const t=p.tracks?.[row]
    choose(row)
    if(t?.channel)selectChannel(t.channel)
    if(t?.pattern)selectPattern(t.pattern)
  }
  function instrument(row:number,source:Channel|[Voice,string],silent=false) {
    const existing=Array.isArray(source)?undefined:source
    const index=existing?.insert||unusedInsert(p)
    if(!index)return error('There is no available mixer insert.')
    if(!existing&&p.channels.length>=512)return error('This project already has 512 channels.')
    const a=existing&&p.patterns.find(a=>a.notes.length&&a.notes.every(n=>n.channel===existing.id)&&!audio.has(a.id))
    if(!a&&p.patterns.length>=1024)return error('This project already has 1,024 patterns.')
    const pattern=a??makePattern(p.patterns.length+1,stepsPerBar(p))
    const id=existing?.id??uid()
    edit(d=>{
      const c=Array.isArray(source)?addChannel(d,...source):d.channels.find(c=>c.id===source.id)!
      c.id=id
      if(!existing)c.icon=byVoice[c.voice]??71
      if(!a)d.patterns.push(pattern)
      for(const [key,t] of Object.entries(d.tracks??{}))if(Number(key)!==row&&t.channel===id)d.tracks![Number(key)]=detachTrack(t)
      linkInstrumentTrack(d,row,index,id,pattern.id)
      if(!a)Object.assign(pattern,{color:c.color,name:c.name})
    })
    choose(row)
    selectChannel(id)
    selectPattern(pattern.id)
    if(!existing&&!silent)openChannel?.(id)
  }
  function link(row:number,bus:number|undefined,c?:Channel) {
    if(!bus)return error('There is no available mixer insert.')
    edit(d=>{
      for(const [key,t] of Object.entries(d.tracks??{}))if(Number(key)!==row&&
        (t.mode==='audio'&&t.insert===bus||c&&t.channel===c.id))d.tracks![Number(key)]=detachTrack(t)
      linkAudioTrack(d,row,bus,c?.id)
    })
    choose(row)
    if(c)selectChannel(c.id)
  }
  function open(row:number) {
    const t=p.tracks?.[row]
    if(t?.mode==='instrument'&&t.channel)openChannel?.(t.channel)
    else if(t?.insert!==undefined)openMixer?.(t.insert)
    else if(t?.pattern)props.openPiano(t.pattern)
  }
  function options(_e:MouseEvent,row:number):MenuItem[] {
    const t=p.tracks?.[row]
    const bus=t?.insert
    const chooseBus=(route=false):MenuItem[]=>{
      const occupied=new Set(Object.entries(p.tracks??{}).filter(([i])=>Number(i)!==row).map(([,other])=>other.insert))
      const use=(i?:number)=>{
        if(!i)return error('There is no available mixer insert.')
        if(!route||!t)return link(row,i)
        edit(d=>{
          if(t.mode==='instrument'&&t.channel&&t.pattern)linkInstrumentTrack(d,row,i,t.channel,t.pattern)
          if(t.mode==='audio')linkAudioTrack(d,row,i,t.channel)
          setTrack(d,row,{name:t.name,color:t.color,icon:t.icon,linkedMute:t.linkedMute})
          Object.assign(d.inserts[i]!,{name:t.name,color:t.color,icon:t.icon})
        })
        if(bus!==undefined&&armed.includes(bus)){
          if(armMany)armMany([...new Set(armed.map(n=>n===bus?i:n))])
          else armBus?.(i)
        }
      }
      return [
        {text:'Next unused insert',run:()=>use(unusedInsert(p))},null,
        ...p.inserts.slice(1).map((m,index)=>({
          text:m.name,hint:'Insert '+(index+1),color:m.color,checked:index+1===bus,
          disabled:occupied.has(index+1),run:()=>use(index+1),
        })),
      ]
    }
    const instruments=p.channels.filter(c=>!c.audioClip)
    const mode:MenuItem[]=[
      {text:'Unassigned',checked:!t?.mode,run:()=>edit(d=>{if(t)d.tracks![row]=detachTrack(t)})},null,
      {text:'Instrument track…',checked:t?.mode==='instrument',hint:'New',children:[...synths,...kits].map(item=>({
        text:item[1],run:()=>instrument(row,item),
      }))},
      {text:'Use existing instrument…',disabled:!instruments.length,children:instruments.map(c=>({
        text:c.name,color:c.color,checked:c.id===t?.channel,hint:c.insert?'Insert '+c.insert:'Master',run:()=>instrument(row,c),
      }))},null,
      {text:'Audio track…',checked:t?.mode==='audio',hint:'Mixer',children:chooseBus()},
      {text:'Use existing audio clip…',disabled:!audio.size,children:p.patterns.filter(a=>audio.has(a.id)).map(a=>{
        const c=audio.get(a.id)!
        return {text:a.name,color:a.color,checked:c.id===t?.channel,run:()=>{
          link(row,c.insert||unusedInsert(p),c)
          selectPattern(a.id)
        }}
      })},
    ]
    const counts=new Map<string,number>()
    let most=0,frequent:string|undefined
    for(const clip of p.clips)if(clip.track===row) {
      const count=(counts.get(clip.pattern)??0)+1
      counts.set(clip.pattern,count)
      if(count>most){most=count;frequent=clip.pattern}
    }
    const first=p.patterns.find(a=>a.id===(frequent??t?.pattern))
    const extras:MenuItem[]=[]
    if(bus!==undefined&&t?.mode) {
      const assigned=t.channel
      const pattern=t.pattern
      if(t.mode==='instrument'&&assigned&&pattern) {
        extras.push({text:'Open instrument',run:()=>open(row)},
          {text:'Edit linked pattern',run:()=>props.openPiano(pattern,assigned)})
      }
      extras.push({text:'Open mixer track',hint:String(bus),run:()=>openMixer?.(bus)},
        {text:'Route to insert…',disabled:recording&&bus!==undefined&&armed.includes(bus),children:chooseBus(true)},
        {text:'Link mute',hint:t.mode==='audio'?'Insert':'Channel',disabled:t.mode==='audio'&&!bus,checked:t.linkedMute,run:()=>edit(d=>setTrack(d,row,{linkedMute:!t.linkedMute}))})
      if(t.mode==='audio'&&bus&&armBus)extras.push(
        {text:'Arm audio track',checked:armed.includes(bus),disabled:recording,run:()=>armMany?
          armMany(nextArmed(armed,bus,true)):armBus(recordBus===bus?undefined:bus)},
        {text:'Record audio…',disabled:recording||!recordTrack,run:()=>recordTrack?.(row,bus)})
    }
    return [
      {text:'Track mode…',hint:t?.mode==='audio'?'Audio':t?.mode?'Instrument':undefined,children:mode},
      ...extras,
      {text:'Change icon…',children:[
        {text:'None',checked:!t?.icon,run:()=>edit(d=>setTrack(d,row,{icon:undefined}))},null,
        ...icons.map(([icon,text])=>({text,checked:icon===t?.icon,run:()=>edit(d=>setTrack(d,row,{icon}))})),
      ]},
      {text:'Auto name',disabled:!first,run:()=>edit(d=>{if(first)setTrack(d,row,{name:first.name,color:first.color})})},
      {text:'Auto name clips',disabled:!t||!most,run:()=>edit(d=>{
        if(t)for(const a of d.patterns)if(counts.has(a.id))Object.assign(a,{name:t.name,color:t.color})
      })},
      {text:'Lock to content',checked:!!t?.pattern,disabled:t?.mode==='instrument',run:()=>edit(d=>setTrack(d,row,{
        pattern:t?.pattern?undefined:frequent??props.pattern.id,
      }))},
      null,
    ]
  }
  function patternDrop(row:number,a:Pattern) {
    const c=audio.get(a.id)
    const bus=p.tracks?.[row]?.insert||c?.insert||unusedInsert(p)
    const start=p.clips.reduce((n,i)=>i.track===row?Math.max(n,i.start+i.length):n,0)
    if(start>1e6)return error('This track is too long to append another clip.')
    edit(d=>{
      d.clips.push({id:uid(),track:row,start,pattern:a.id,length:sourceLength(a,!!c)})
      const t=d.tracks?.[row]
      if(t?.mode==='instrument') {
        if(a.notes.length&&a.notes.every(n=>n.channel===t.channel))setTrack(d,row,{pattern:a.id})
      } else if(c&&bus)linkAudioTrack(d,row,bus,c.id)
      else if(!t?.mode)setTrack(d,row,{name:a.name,color:a.color,pattern:a.id})
    })
    selectPattern(a.id)
    choose(row)
  }
  function drop(e:DragEvent,row:number) {
    const voice=[...synths,...kits].find(([type])=>type===e.dataTransfer.getData('application/x-daw-voice'))
    const source=p.patterns.find(a=>a.id===e.dataTransfer.getData('application/x-orion-pattern'))
    const fx=e.dataTransfer.getData('application/x-daw-effect') as EffectType
    const files=Array.from(e.dataTransfer.files)
    const media=props.audioDrop&&files.length&&files.every(f=>f.type.startsWith('audio/')||/\.(wav|wv|aiff?|flac|mp3|aac|m4a|ogg|webm|opus)$/i.test(f.name))
    if(!voice&&!source&&!media&&!Object.hasOwn(effects,fx))return
    e.preventDefault()
    e.stopPropagation()
    if(voice)return instrument(row,voice,e.shiftKey)
    if(source)return patternDrop(row,source)
    if(media) {
      choose(row)
      props.audioDrop!(files,row,0,true)
      return
    }
    const bus=p.tracks?.[row]?.insert
    if(!bus)return error('Choose an instrument or audio track before dropping an effect.')
    const slot=emptySlot(p.inserts[bus]!)
    if(slot<0)return error('All effect slots on this insert are in use.')
    if(fx!=='native')edit(d=>setEffect(d,bus,slot,fx))
    openMixer?.(bus)
  }
  return {activate,open,options,drop}
}
