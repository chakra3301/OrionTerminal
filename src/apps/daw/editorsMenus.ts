import type { MouseEvent } from 'react'
import { usePopup, type MenuItem } from './controls'
import { canSplit, copyPattern, splitChannels } from './project'
import { uid, type Clip, type Pattern } from './model'
import { detachTrack } from './editorsLinks'
import type { RowAction } from './editorsRows'
import type { Process } from './editorsTools'
import { meterMap } from './editorsMeter'
import { markChange } from './editorsMarkerTools'
import { repeatSource, representsAudio, sourceLength, transposeSources } from './editorsSources'
import { chTarget, type Target } from './automation'
import { playlistItems } from './editorsPlacement'
import { updateItems } from './editorsTimeline'
import { usedTargets } from './editorsEvents'
import { duplicateItems } from './editorsSelection'
import { fixedHeight, groupTrack, resetTrackSize, resizeTrack, setTrack, trackGroup, trackHeight } from './editorsTracks'
import { processors, type Processor } from './editorsCompose'
import type { SourceMenu } from './editorsAudioControls'
import type { EditorProps } from './Editors'

export function usePlaylistMenus(
  {project, edit, selectPattern,openPiano,openEvents,runEditorJob,recording}:EditorProps,
  select:(ids:Set<string>)=>void,
  mute:(row:number,solo:boolean,group?:boolean)=>void,
  automate:(target:Target,row:number)=>void,
  audio:SourceMenu,
  trackOptions:(e:MouseEvent,row:number)=>MenuItem[],
  takeOptions:(clip:Clip)=>MenuItem[],
  commands:{
    bounce:(row?:number,song?:boolean,clip?:string)=>void
    merge:(ids:Set<string>)=>void
    renderPatterns:(ids:Set<string>,quick:boolean)=>void
    link:(source:Pattern,ids:Set<string>,clone?:boolean)=>void
    levels:(c:Clip)=>MenuItem[]
    selected:Set<string>
    tracks:Set<number>
    unit:number
    arrangeRows:(action:RowAction|'options',row?:number)=>void
    audio:ReadonlyMap<string,unknown>
  },
) {
  const {bounce,link,merge,selected}=commands
  const popup = usePopup()
  const {menu,rename} = popup
  const canClone = (p:Pattern) => project.patterns.length<1024 &&
    project.patterns.reduce((n,a)=>n+a.notes.length,p.notes.length)<=250000
  const renamePattern = (p:Pattern) => rename({
    title:'Pattern name and color',value:p.name,color:p.color,
    save:(name,color)=>edit(d=>{
      const pattern=d.patterns.find(a=>a.id===p.id)
      if (pattern) Object.assign(pattern,{name,color})
    }),
  })
  function clone(p:Pattern, clip?:Clip) {
    const id=uid()
    edit(d=>{
      copyPattern(d,p,undefined,id)
      if (clip) {
        const target=d.clips.find(c=>c.id===clip.id)
        if (target) target.pattern=id
      }
    })
    selectPattern(id)
  }

  function patternMenu(e:MouseEvent,p:Pattern,c?:Clip,patterns=new Set([p.id])) {
    e.stopPropagation()
    const anchor=e.currentTarget
    const sample=p.notes.length===1&&project.channels.find(ch=>representsAudio(p,ch))
    const length=sourceLength(p,!!sample)
    const items: MenuItem[]=[
      ...(c?takeOptions(c):[]),
      ...(sample?audio(e,p,sample,c):[]),
      {text:'Edit in Piano roll',run:()=>openPiano(p.id,p.notes[0]?.channel)},
      ...(openEvents?[{text:'Edit pattern events…',hint:p.events?.length?String(p.events.length):'',run:()=>{
        const show=(target?:Target)=>{selectPattern(p.id);openEvents(target)}
        if(!p.events||p.events.length<2)return show(p.events?.[0])
        menu({...e,currentTarget:anchor,preventDefault:()=>{}},usedTargets(project,p).map(t=>({
          text:project.inserts[t.insert]!.name+' · '+t.name,run:()=>show(t),
        })))
      }}]:[]),
      {text:'Rename and color…',run:()=>renamePattern(p)},
      ...(sample?[]:[{text:c?'Make unique':'Clone pattern',disabled:!canClone(p),run:()=>clone(p,c)}]),
      {text:'Select all instances',hint:patterns.size>1?String(patterns.size):undefined,run:()=>select(new Set(project.clips.filter(clip=>patterns.has(clip.pattern)).map(clip=>clip.id)))},
    ]
    if(!sample) {
      const ids=c&&!selected.has(c.id)?new Set([c.id]):selected
      const clips=project.clips.filter(a=>ids.has(a.id)&&!commands.audio.has(a.pattern))
      const valid=!!ids.size&&clips.length===ids.size
      if(c)items.push({text:'Change pattern source…',disabled:!valid,run:()=>menu(
        {...e,currentTarget:anchor,preventDefault:()=>e.preventDefault()},
        project.patterns.filter(a=>!commands.audio.has(a.id)).map(a=>({
          text:a.name,checked:clips.every(c=>c.pattern===a.id),color:a.color,run:()=>link(a,ids),
        })))})
      else items.push(
        {text:'Transpose…',hint:patterns.size>1?patterns.size+' patterns':'Semitones',run:()=>rename({
          title:'Transpose '+(patterns.size>1?patterns.size+' patterns':p.name)+' in semitones',
          value:'0',save:value=>{
            const operation=transposeSources(project,patterns,Number(value))
            if(typeof operation==='string')queueMicrotask(()=>popup.message('Transpose',operation))
            else if(Number(value))edit(operation)
          },
        })},
        {text:'Link selected clips to this pattern',disabled:!valid,run:()=>link(p,ids)},
        {text:'Quick render as audio clip',hint:patterns.size>1?String(patterns.size):undefined,
          disabled:!runEditorJob||!!recording,run:()=>commands.renderPatterns(patterns,true)},
        {text:'Render as audio clip…',hint:patterns.size>1?String(patterns.size):undefined,
          disabled:!runEditorJob||!!recording,run:()=>commands.renderPatterns(patterns,false)})
      if(c) {
        const {signature}=meterMap(project).at(c.start)
        items.push({text:'Use current time signature',hint:signature.numerator+'/'+signature.denominator,run:()=>{
          const markers=markChange(project,{kind:'signature',step:0,pattern:p.id},{signature:{...signature}})
          if(!markers)return popup.message('Time signature','This pattern has no room for a new signature marker.')
          edit(d=>{d.markers=markers})
        }})
        if(project.triggerPatterns&&c.length+(c.offset??0)>length+1e-7)items.push({
          text:'Fill clip with linked repetitions',disabled:!!c.take||(c.offset??0)>=length,
          run:()=>{
            const passes=repeatSource(project,c,p)
            if(typeof passes==='string')return popup.message('Repeat pattern',passes)
            edit(d=>updateItems(d,null,passes))
            select(new Set(passes.map(q=>q.id)))
          },
        })
      }
      if(ids.size>1&&valid)items.push(
        {text:'Make unique as one pattern',disabled:!canClone(p)||!clips.every(c=>c.pattern===p.id),run:()=>link(p,ids,true)},
        {text:'Merge selected clips',hint:'⌘G',run:()=>merge(ids)})
      items.push({text:'Split by channel',disabled:!canSplit(project,p),run:()=>edit(d=>splitChannels(d,p.id))})
    }
    if (c) {
      const change=(values:Partial<Clip>)=>edit(d=>{
        const target=d.clips.find(clip=>clip.id===c.id)
        if (target) Object.assign(target,values)
      })
      items.push(null,
        {text:'Consolidate to audio…',hint:'⌘⌥C',disabled:!runEditorJob||!!recording,run:()=>bounce(undefined,false,c.id)},
        {text:'Gain and fades',children:commands.levels(c)},null,
        {text:'Reset trim',disabled:!c.offset&&c.length===length,run:()=>change({offset:0,length})},
        {text:'Mute clip',checked:c.muted,run:()=>change({muted:!c.muted})},
        {text:'Delete clip',run:()=>edit(d=>{d.clips=d.clips.filter(clip=>clip.id!==c.id)})})
    }
    menu(e,items)
  }
  function renameTrack(row:number) {
    rename({
      title:'Track name and color',value:project.tracks?.[row]?.name ?? 'Track '+(row+1),
      color:project.tracks?.[row]?.color ?? '#53616c',
      save:(name,color)=>edit(d=>setTrack(d,row,{name,color})),
    })
  }
  function trackMenu(e:MouseEvent,row:number) {
    const anchor=e.currentTarget
    const all=playlistItems(project)
    const targets=commands.tracks.has(row)?commands.tracks:new Set([row])
    const clips=all.filter(c=>targets.has(c.track))
    const patterns=new Set(clips.flatMap(c=>'pattern' in c?[c.pattern]:[]))
    const midi=new Set(clips.flatMap(c=>'pattern' in c&&!commands.audio.has(c.pattern)?[c.id]:[]))
    const channels=new Set<string>()
    for(const a of project.patterns)if(patterns.has(a.id))for(const n of a.notes)channels.add(n.channel)
    const preferred=new Set(project.channels.filter(c=>channels.has(c.id)).map(c=>c.insert))
    const choose=(key:'volume'|'pan')=>{
      const entries:MenuItem[]=[]
      for(const c of project.channels)if(channels.has(c.id))
        entries.push({text:c.name,hint:'Channel',color:c.color,run:()=>automate({insert:c.insert,target:chTarget(c.id,key)},row)})
      for(const insert of preferred)
        entries.push({text:project.inserts[insert]!.name,hint:insert?'Insert '+insert:'Master',run:()=>automate({insert,target:key},row)})
      if(entries.length)entries.push(null)
      project.inserts.forEach((bus,insert)=>{
        if(!preferred.has(insert))entries.push({text:bus.name,hint:insert?'Insert '+insert:'Master',run:()=>automate({insert,target:key},row)})
      })
      if(channels.size<project.channels.length)entries.push(null)
      for(const c of project.channels)if(!channels.has(c.id))
        entries.push({text:c.name,hint:'Channel',color:c.color,run:()=>automate({insert:c.insert,target:chTarget(c.id,key)},row)})
      return entries
    }
    const members=trackGroup(project,row)
    const parent=members[0]!
    const folded=!!project.tracks?.[parent]?.collapsed
    const {unit}=commands
    const t=project.tracks?.[row]
    const fixed=fixedHeight(t)
    const batch=(callback:(d:EditorProps['project'],i:number)=>void)=>edit(d=>{for(const i of targets)callback(d,i)})
    const plural=targets.size===1?'track':targets.size+' tracks'
    const act=(action:RowAction)=>commands.arrangeRows(action,row)
    const occupied = new Set(all.map(c => c.track))
    const muteClips=(value:boolean)=>edit(d=>{
      for(const c of d.clips)if(targets.has(c.track)&&!c.takeLane)c.muted=value
    })
    const next=Array.from({length:499-row},(_,n)=>row+1+n).find(target=>
      !project.tracks?.[target] && !occupied.has(target))
    menu(e,[
      {text:'Rename and color…',run:()=>renameTrack(row)},
      ...trackOptions(e,row),
      {text:'Reset name, color and icon',hint:targets.size>1?String(targets.size):undefined,
        run:()=>batch((d,i)=>setTrack(d,i,{name:'Track '+(i+1),color:'#53616c',icon:undefined}))},
      {text:'Select track clips',disabled:!clips.length,run:()=>select(new Set(clips.map(c=>c.id)))},
      {text:'Clone '+plural+'…',hint:'⌘⇧B',disabled:recording,run:()=>commands.arrangeRows('options',row)},
      {text:'Consolidate track(s)…',hint:'⌘⌥C',disabled:!patterns.size||!runEditorJob||!!recording,run:()=>bounce(row)},
      {text:'Track clips',hint:String(clips.length),disabled:!clips.length,children:[
        {text:'Merge pattern clips',disabled:midi.size<2,run:()=>merge(midi)},
        {text:'Mute source clips',disabled:!clips.some(c=>'pattern' in c&&!c.takeLane&&!c.muted),run:()=>muteClips(true)},
        {text:'Unmute source clips',disabled:!clips.some(c=>'pattern' in c&&!c.takeLane&&c.muted),run:()=>muteClips(false)},
        {text:'Clear track clips',run:()=>edit(d=>updateItems(d,null,[],new Set(clips.map(c=>c.id))))},
      ]},
      {text:'Mute',checked:project.mutedTracks.includes(row),disabled:t?.muteLock,run:()=>mute(row,false)},
      {text:'Solo',checked:project.mutedTracks.length===500-targets.size&&[...targets].every(i=>!project.mutedTracks.includes(i)),disabled:t?.muteLock,run:()=>mute(row,true)},
      {text:'Lock mute state',hint:'Shift+click',checked:t?.muteLock,run:()=>batch((d,i)=>setTrack(d,i,{muteLock:!t?.muteLock}))},
      {text:'Automate volume…',children:choose('volume')},
      {text:'Automate pan…',children:choose('pan')},
      null,
      {text:'Size',hint:targets.size>1?plural:trackHeight(t,unit)+' px',children:[
        ...[1/3,.5,.75,1,1.25,1.5,2,2.5,3].map(value=>({text:Math.round(value*100)+'%',checked:!fixed&&(t?.height??48)===48*value,
          run:()=>batch((d,i)=>setTrack(d,i,{height:48*value,heightLock:false}))})),null,
        {text:'Lock to this size',checked:fixed,run:()=>batch((d,i)=>resizeTrack(d,i,trackHeight(d.tracks?.[i],unit),unit,!fixed))},
        {text:'Reset height',hint:'Alt+click',run:()=>batch(resetTrackSize)},
      ]},
      {text:'Group with above track',hint:'G',shortcut:'g',checked:parent!==row,disabled:!row,run:()=>edit(d=>groupTrack(d,row))},
      ...(members.length>1?[
        {text:folded?'Expand group':'Collapse group',run:()=>edit(d=>setTrack(d,parent,{collapsed:!folded}))},
        {text:'Auto color group',run:()=>edit(d=>{
          const color=t?.color??'#53616c'
          for(const i of members)setTrack(d,i,{color})
        })},
        {text:'Select group clips',run:()=>select(new Set(all.filter(c=>members.includes(c.track)).map(c=>c.id)))},
        {text:'Mute group',checked:members.every(i=>project.mutedTracks.includes(i)),run:()=>mute(row,false,true)},
        {text:'Solo group',run:()=>mute(row,true,true)},
      ]:[]),
      null,
      {text:'Arrange '+plural,children:[
        {text:'Move up',disabled:targets.has(0)||recording,run:()=>act('up')},
        {text:'Move down',disabled:targets.has(499)||recording,run:()=>act('down')},
        {text:'Insert '+plural+' above',disabled:recording,run:()=>act('insert')},
        {text:'Clone with shared sources',disabled:recording,run:()=>act('clone')},
        {text:'Delete '+plural+'…',disabled:recording,run:()=>menu({...e,currentTarget:anchor,preventDefault:()=>e.preventDefault()},[
          {text:'Cancel',run:()=>{}},
          {text:'Delete '+plural+' and '+all.filter(c=>targets.has(c.track)).length+' clips',run:()=>act('delete')},
        ])},
        {text:'Clone to empty track',disabled:targets.size!==1||next===undefined || !clips.length || all.length+clips.length>100000,
          run:()=>{
            if(next===undefined)return
            const copies=duplicateItems(clips).map(c=>({...c,track:next}))
            edit(d=>{
              updateItems(d,null,copies)
              const source=d.tracks?.[row]
              if (source) d.tracks={...d.tracks,[next]:{...detachTrack(source),name:source.name.slice(0,152)+' #2'}}
              d.mutedTracks=d.mutedTracks.filter(n=>n!==next)
            })
            select(new Set(copies.map(c=>c.id)))
          }},
      ]},
    ])
  }
  return {trackMenu,renameTrack,patternMenu,renamePattern}
}

export function noteTools(run:(tool:Process)=>void, transpose:(steps:number)=>void, dialog:(name:Processor)=>void):MenuItem[] {
  return [
    ...Object.entries(processors).map(([name,key])=>({
      text:name+'…',hint:key?'⌥'+key:undefined,run:()=>dialog(name as Processor),
    })),
    null,
    {text:'Quick tools',children:[
      {text:'Quick legato',hint:'⌘L',run:()=>run('legato')},
      {text:'Glue touching notes',hint:'⌘G',run:()=>run('glue')},
      {text:'Chop to grid',hint:'⌘U',run:()=>run('chop')},
      {text:'Arpeggiate up',run:()=>run('arpUp')},
      {text:'Arpeggiate down',run:()=>run('arpDown')},
      {text:'Strum low to high',run:()=>run('strumUp')},
      {text:'Strum high to low',run:()=>run('strumDown')},
      {text:'Humanize timing and velocity',run:()=>run('humanize')},
    ]},
    {text:'Transpose and flip',children:[
      {text:'Transpose up one octave',run:()=>transpose(12)},
      {text:'Transpose down one octave',run:()=>transpose(-12)},
      {text:'Transpose up one semitone',run:()=>transpose(1)},
      {text:'Transpose down one semitone',run:()=>transpose(-1)},
      {text:'Flip pitches',run:()=>run('flip')},
      {text:'Reverse time',run:()=>run('reverse')},
    ]},
  ]
}
