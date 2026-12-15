import { copyClipLfo } from './automationLfo'
import { chTarget, controllerLimit, decodeTarget, type Target } from './automation'
import { pointCount } from './editorsPlacement'
import { cloneLabel, planRows } from './editorsRows'
import { audioSources } from './editorsSources'
import { embeddedBytes } from './media'
import { cloneBusRoutes } from './mixerMove'
import { makeMixerPreset } from './mixerState'
import { uid, type Automation, type Project } from './model'
import { copyPattern } from './project'
import { cloneRows } from './rackCommands'
import { cloneLayers } from './routingLayers'

export type CloneFlags={groups:boolean;patterns:boolean;audio:boolean;instruments:boolean;mixer:boolean;automation:boolean;routing:boolean}
export function cloneDefaults(p:Project,rows:Set<number>):CloneFlags {
  const linked=[...rows].some(i=>p.tracks?.[i]?.mode)
  return {groups:true,patterns:true,audio:true,instruments:linked,mixer:linked,automation:true,routing:true}
}
function rowsToCopy(p:Project,selection:Set<number>,groups:boolean) {
  const rows=new Set(selection)
  if(groups)for(const i of selection)if(!p.tracks?.[i]?.grouped){
    for(let j=i+1;j<500&&p.tracks?.[j]?.grouped;j++)rows.add(j)
  }
  return rows
}

// A repeated clip in the selection must keep pointing to one repeated
// source in the copy. Allocate identities per source, never per occurrence.
export function planTrackClone(p:Project,selection:Set<number>,flags:CloneFlags) {
  const rows=rowsToCopy(p,selection,flags.groups)
  const plan=planRows(p,rows,'clone',flags.automation)
  if(typeof plan==='string')return plan
  const original=[...rows].sort((a,b)=>a-b)
  const destination=[...plan.rows]
  const placed=new Set(p.clips.filter(c=>rows.has(c.track)).map(c=>c.pattern))
  const audio=audioSources(p)
  const channelIds=new Set<string>()
  const busIds=new Set<number>()
  const copyMidi=flags.instruments||flags.mixer,copyAudio=flags.audio||flags.mixer
  for(const i of rows) {
    const track=p.tracks?.[i]
    if(track?.pattern)placed.add(track.pattern)
    if(track?.channel&&(track.mode==='audio'?copyAudio:copyMidi))channelIds.add(track.channel)
    if(flags.mixer&&track?.insert)busIds.add(track.insert)
  }
  const patterns=p.patterns.filter(a=>placed.has(a.id)&&(audio.has(a.id)?copyAudio:flags.patterns||copyMidi))
  for(const a of patterns)if(audio.has(a.id)||copyMidi)for(const n of a.notes)channelIds.add(n.channel)
  const layers=p.layers?.filter(l=>channelIds.has(l.source))??[]
  for(const layer of layers)for(const branch of layer.branches)channelIds.add(branch.target)
  const channels=p.channels.filter(c=>channelIds.has(c.id))
  if(flags.mixer)for(const c of channels)if(c.insert)busIds.add(c.insert)
  if(channels.length+p.channels.length>512)return 'These copies exceed 512 channels. Share instruments or audio sources.'
  if(p.inserts.length+busIds.size>501)return 'These copies exceed 500 inserts. Share the original mixer tracks.'
  const buses=new Map([...busIds].sort((a,b)=>a-b).map((i,j)=>[i,p.inserts.length+j]))
  const routes=buses.size&&flags.routing?cloneBusRoutes(p.inserts,buses):undefined
  if(typeof routes==='string')return routes
  if(patterns.length+p.patterns.length>1024)return 'These copies exceed 1,024 patterns. Share the original clip sources.'
  let notes=0,eventCount=0,eventPoints=0
  for(const a of [...p.patterns,...patterns]){
    notes+=a.notes.length
    for(const lane of a.events??[]){
      eventCount++
      eventPoints+=lane.points.length
    }
  }
  if(notes>250000)return 'These copies exceed 250,000 notes. Share the original patterns.'
  if(eventCount>4096||eventPoints>1_000_000)return 'The extra event data exceeds the project limit. Share the original patterns.'
  const instruments=new Map(channels.map(c=>[c.id,uid()]))
  const inserts=new Map(channels.map(c=>[c.id,buses.get(c.insert)??c.insert]))
  const scores=new Map(patterns.map(a=>[a.id,uid()]))
  if(p.markers){
    const shared=p.markers.filter(m=>m.pattern!==undefined)
    const added=shared.filter(m=>scores.has(m.pattern!)).length
    if(p.markers.length+added>1024||p.alternates?.some(a=>(a.markers?.length??0)+shared.length+added>1024))
      return 'The copied patterns would exceed 1,024 timeline markers. Share the original patterns.'
  }
  const labels=new Set(p.patterns.map(a=>a.name))
  const names=new Map(patterns.map(a=>[a.id,cloneLabel(a.name,labels)]))
  function target(t:Target):Target|undefined {
    const value=decodeTarget(t.target)
    if(!value||value.kind==='global')return
    if(value.kind==='channel'){
      const id=instruments.get(value.id)
      if(id)return {insert:inserts.get(value.id)!,target:chTarget(id,value.key)}
    }else if(buses.has(t.insert))return {insert:buses.get(t.insert)!,target:t.target}
  }

  const controls=(p.controllers??[]).flatMap(link=>{
    const dst=target(link)
    return dst?[{...link,...dst,channel:link.channel?instruments.get(link.channel)??link.channel:undefined,
      source:buses.get(link.source)??link.source}]:[]
  })
  if(controls.length+(p.controllers?.length??0)>controllerLimit)return 'There is no room for the copied controller links.'
  const lanes=new Map<string,Target>()
  let points=pointCount(p),shared=false
  if(flags.automation)for(const lane of p.automation){
    const copy=lane.clips?.filter(c=>rows.has(c.track))
    if(copy&&!copy.length)continue
    const next=target(lane)
    if(next){
      points+=lane.points.length
      lanes.set(lane.id,next)
    }else if(copy)shared=true
    for(const clip of copy??[])points+=clip.points?.length??(next?0:lane.points.length)
  }
  if(points>1_000_000||p.automation.length+lanes.size>1024)
    return 'The extra curves would exceed the automation limit. Disable automation clips or clone fewer tracks.'
  const allChannels=[...p.channels,...channels]
  let bytes=embeddedBytes(allChannels)+allChannels.reduce((n,c)=>n+(c.native?.state?.length??0),0)
  for(const [i,t] of p.inserts.entries())for(const f of t.effects)if(f)
    bytes+=((f.native?.state?.length??0)+(f.nativeState?.length??0)+(f.impulse?.pcm.length??0))*(buses.has(i)?2:1)
  if(bytes>240*1024*1024)return 'The copies would exceed the portable project size. Share the audio or mixer inserts.'

  function cloneAutomation(d:Project){
    const extra:Automation[]=[]
    for(const lane of d.automation) {
      const copy=lane.clips?.filter(c=>planClips.has(c.id))
      const next=lanes.get(lane.id)
      if(next){
        if(copy?.length)lane.clips=lane.clips!.filter(c=>!planClips.has(c.id))
        extra.push({...lane,...next,id:uid(),points:lane.points.map(n=>({...n})),lfo:copyClipLfo(lane.lfo),clips:copy})
      }else if(copy?.length){
        // A second global lane for the same knob would compete with the
        // original. Use an independent point override on its placement.
        lane.clips=lane.clips!.map(c=>!c.points&&planClips.has(c.id)?{...c,points:lane.points.map(n=>({...n})),lfo:copyClipLfo(lane.lfo)}:c)
      }
    }
    d.automation.push(...extra)
  }
  const planClips=plan.clips
  const native=[...buses.keys()].some(i=>p.inserts[i]!.effects.some(f=>f?.native))
  const linked=original.filter(i=>p.tracks?.[i]?.mode).length
  return {rows:plan.rows,clips:plan.clips,original,destination,shared,native,linked,extraSends:routes?.extra??0,
    counts:{patterns:patterns.length,channels:channels.length,buses:buses.size,lanes:lanes.size},
    apply(d:Project) {
      plan.apply(d)
      const used=new Set(p.inserts.map(t=>t.name))
      // Fresh inserts go after existing ones, preserving every existing
      // detector number. Reuse the parent bus unless it is copied too.
      for(const [old] of buses){
        const row=p.inserts[old]!
        const next=makeMixerPreset(row.name,row).state
        next.name=cloneLabel(row.name,used)
        next.muted=row.muted
        if(row.route)next.route=buses.get(row.route)??row.route
        d.inserts.push(next)
      }
      routes?.apply(d)
      if(instruments.size){
        cloneRows(d,instruments)
        const ids=new Set(instruments.values())
        for(const c of d.channels)if(ids.has(c.id)){
          c.insert=buses.get(c.insert)??c.insert
          if(flags.mixer&&!flags.routing&&c.native)delete c.native.outputs
          else for(const s of c.native?.outputs??[])s.insert=buses.get(s.insert)??s.insert
        }
        if(layers.length){
          const clones=cloneLayers(layers)!
          for(const l of clones){
            l.source=instruments.get(l.source)!
            for(const b of l.branches)b.target=instruments.get(b.target)!
            for(const m of l.macros)for(const link of m.links)link.target=instruments.get(link.target)!
          }
          ;(d.layers??=[]).push(...clones)
        }
      }
      for(const a of patterns){
        const next=copyPattern(d,a,undefined,scores.get(a.id))
        next.name=names.get(a.id)!
        next.color=a.color
        for(const n of next.notes)n.channel=instruments.get(n.channel)??n.channel
        if(next.rackLoop)next.rackLoop.points=Object.fromEntries(Object.entries(next.rackLoop.points).map(([id,x])=>[instruments.get(id)??id,x]))
        for(const event of next.events??[])Object.assign(event,target(event))
      }
      if(scores.size)d.clips=d.clips.map(c=>planClips.has(c.id)?{...c,pattern:scores.get(c.pattern)??c.pattern}:c)
      if(flags.automation)cloneAutomation(d)
      if(controls.length)(d.controllers??=[]).push(...controls.map(t=>({...t})))

      if(d.tracks){
        const channels=new Map(d.channels.map(c=>[c.id,c]))
        d.tracks={...d.tracks}
        for(const [j,from] of original.entries()){
          const old=p.tracks?.[from],to=destination[j]!,row=d.tracks[to]
          if(!old||!row)continue
          const t=d.tracks[to]={...row}
          if(old.pattern)t.pattern=scores.get(old.pattern)??old.pattern
          const insert=old.insert&&buses.get(old.insert)
          if(!insert||!old.mode)continue
          const channel=old.channel&&instruments.get(old.channel)
          if(old.mode==='instrument'&&!channel)continue
          Object.assign(t,{insert,mode:old.mode,channel,linkedMute:old.linkedMute})
          const label={name:t.name,color:t.color,icon:t.icon}
          if(channel)Object.assign(channels.get(channel)!,label)
          Object.assign(d.inserts[insert]!,label)
        }
      }
    },
  }
}
export type ClonePlan=Exclude<ReturnType<typeof planTrackClone>,string>
