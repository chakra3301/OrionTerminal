import { makeInsert, type Arrangement, type Channel, type Project } from './model'

export type Track=NonNullable<Project['tracks']>[number]
type Playlist=Pick<Arrangement,'tracks'|'clips'|'mutedTracks'>
type Label={name:string;color?:string;icon?:number}

export function audioTrackFor(p:Project,bus:number) {
  if(!p.tracks)return
  for(const [row,t] of Object.entries(p.tracks))if(t.mode==='audio'&&t.insert===bus)return Number(row)
}

export function recordingTrack(p:Project,bus:number,start:number,length:number) {
  const first=audioTrackFor(p,bus)
  if(first===undefined)return
  const busy=new Set<number>(),occupied=new Set<number>()
  for(const c of p.clips) {
    occupied.add(c.track)
    if(c.start<start+length&&start<c.start+c.length)busy.add(c.track)
  }
  for(const a of p.automation)for(const c of a.clips??[])occupied.add(c.track)
  if(!busy.has(first))return first
  let row=first+1
  while(row<500&&p.tracks?.[row]?.grouped) {
    if(!p.tracks[row]!.mode&&!busy.has(row))return row
    row++
  }
  for(let i=row;i<500;i++)if(!occupied.has(i)&&!p.tracks?.[i]&&!p.mutedTracks.includes(i))return i
  return first
}

export function unusedInsert(p:Project) {
  const used=new Set(p.channels.map(c=>c.insert))
  for(const ch of p.channels)for(const output of ch.native?.outputs??[])used.add(output.insert)
  for(const group of [p,...p.alternates??[]])for(const t of Object.values(group.tracks??{}))if(t.insert)used.add(t.insert)
  for(const bus of p.inserts) {
    if(bus.route)used.add(bus.route)
    for(const send of bus.sends??[])used.add(send.insert)
  }
  for(let i=1;i<=500;i++) {
    const bus=p.inserts[i]
    if(!bus||!used.has(i)&&!bus.effects.some(Boolean)&&!bus.sends?.length&&!bus.route&&!bus.noOutput&&bus.name==='Insert '+i)return i
  }
}

export function detachTrack(t:Track):Track {
  const next={...t}
  delete next.mode
  delete next.insert
  delete next.channel
  delete next.pattern
  delete next.linkedMute
  return next
}

function assignment(d:Project,row:number,insert:number,c?:Channel) {
  if(row<0||row>=500||insert<1||insert>500)return
  while(d.inserts.length<=insert)d.inserts.push(makeInsert(d.inserts.length))
  const tracks=d.tracks??={}
  const old=tracks[row]
  const keep=old&&!old.mode&&(old.name!=='Track '+(row+1)||old.color!=='#53616c')?old:undefined
  const bus=d.inserts[insert]!
  const name=keep?.name??c?.name??bus.name
  const color=keep?.color??c?.color??bus.color??'#6d94aa'
  const icon=keep?.icon??c?.icon??bus.icon
  const label={name,color,icon}
  if(c)Object.assign(c,label,{insert})
  Object.assign(bus,label)
  const next={...old,...label,channel:c?.id,insert,linkedMute:true}
  const muted=!!c?.muted||bus.muted
  if(muted&&!d.mutedTracks.includes(row))d.mutedTracks.push(row)
  return next
}

// A recording row may have no clips yet. The mixer link survives replacing
// or removing the original sample, and subsequent takes retain their names.
export function linkAudioTrack(d:Project,row:number,insert:number,channel?:string) {
  const source=d.channels.find(c=>c.id===channel)
  const linked=assignment(d,row,insert,source)
  if(!linked)return
  d.tracks![row]={...linked,mode:'audio',pattern:undefined}
  const patterns=new Set(d.clips.filter(c=>c.track===row).map(c=>c.pattern))
  const ids=new Set<string>()
  for(const a of d.patterns)if(patterns.has(a.id)&&a.notes.length===1)ids.add(a.notes[0]!.channel)
  for(const c of d.channels)if(c.audioClip&&ids.has(c.id))c.insert=insert
}

export function linkInstrumentTrack(d:Project,row:number,insert:number,channel:string,pattern:string) {
  const source=d.channels.find(c=>c.id===channel)
  if(!source||!d.patterns.some(a=>a.id===pattern))return
  const linked=assignment(d,row,insert,source)
  if(linked)d.tracks![row]={...linked,mode:'instrument',pattern}
}

export function setLinkedMute(d:Project,row:number,muted:boolean) {
  const t=d.tracks?.[row]
  if(!t?.linkedMute||!t.mode)return
  const target=t.mode==='audio'?t.insert&&d.inserts[t.insert]:d.channels.find(c=>c.id===t.channel)
  if(target)target.muted=muted
}

function changed(a:Label|undefined,b:Label|undefined) {
  return !!a&&!!b&&(a.name!==b.name||a.color!==b.color||a.icon!==b.icon)
}

// Called once at the project edit boundary. The draft has already restored
// untouched arrays, so changes below must copy only the rows they modify.
export function syncTrackLinks(previous:Project,d:Project) {
  if(!d.tracks&&!d.alternates?.some(row=>row.tracks))return
  if(previous.channels===d.channels&&previous.inserts===d.inserts&&previous.patterns===d.patterns&&
    previous.clips===d.clips&&previous.tracks===d.tracks&&previous.alternates===d.alternates)return
  const changedArrangement=(previous.arrangement?.id??'main')!==(d.arrangement?.id??'main')
  const channels=new Map(d.channels.map((c,i)=>[c.id,i]))
  const originals=new Map(previous.channels.map(c=>[c.id,c]))
  const patterns=new Map(d.patterns.map(a=>[a.id,a]))
  function patchChannel(index:number,changes:Partial<Channel>) {
    if(d.channels===previous.channels)d.channels=d.channels.slice()
    d.channels[index]={...d.channels[index]!,...changes}
  }
  function patchTrack(owner:Playlist,key:number,next:Track) {
    if(owner===d) {
      if(d.tracks===previous.tracks)d.tracks={...d.tracks}
      d.tracks![key]=next
      return
    }
    const index=d.alternates!.indexOf(owner as Arrangement)
    if(d.alternates===previous.alternates)d.alternates=d.alternates!.slice()
    const row={...d.alternates![index]!}
    row.tracks={...row.tracks,[key]:next}
    d.alternates![index]=row
  }
  const groups=[d,...d.alternates??[]]
  const active=new Map<number,Track>()
  for(let i=0;i<groups.length;i++) {
    const list=groups[i]!
    let owner:Playlist=list
    for(const [key,t] of Object.entries(list.tracks??{})) {
      const row=Number(key)
      const prev=!i&&!changedArrangement?previous.tracks?.[row]:undefined
      const was=prev?.mode===t.mode&&prev?.channel===t.channel&&prev?.insert===t.insert?prev:undefined
      const cIndex=t.channel!==undefined?channels.get(t.channel):undefined
      const c=cIndex===undefined?undefined:d.channels[cIndex]
      const old=c&&originals.get(c.id)
      const invalidPattern=t.pattern!==undefined&&!patterns.has(t.pattern)
      let next=t
      if(t.mode==='instrument'&&(!c||invalidPattern)||t.mode&&(t.insert===undefined||!d.inserts[t.insert]))next=detachTrack(t)
      else {
        if(invalidPattern)next={...next,pattern:undefined}
        if(t.channel&&!c)next={...next,channel:undefined}
      }
      if(c&&old&&next.mode&&c.insert!==old.insert) {
        // Reassigning the rack output redirects its linked header. Sending
        // directly to the master releases the link rather than renaming it.
        next=c.insert?{...next,insert:c.insert}:detachTrack(next)
      }
      if(next.mode&&next.insert!==undefined) {
        const insert=next.insert
        const bus=d.inserts[insert]!
        const prior=previous.inserts[insert]
        // Imported instrument lanes can be connected straight to Master.
        // Keep that link, but never copy labels to or from the master bus.
        const moved=c&&old&&c.insert!==old.insert&&bus.name==='Insert '+insert
          &&!d.channels.some(other=>other.id!==c.id&&other.insert===insert)
        const source=changed(was,t)?t:changed(old,c)||moved?c:insert&&changed(prior,bus)?bus:undefined
        if(source) {
          const label={name:source.name,color:source.color??t.color,icon:source.icon}
          if(changed(t,label))next={...next,...label}
          if(cIndex!==undefined&&changed(c,label))patchChannel(cIndex,label)
          if(insert&&changed(bus,label)) {
            if(d.inserts===previous.inserts)d.inserts=d.inserts.slice()
            d.inserts[insert]={...bus,...label}
          }
        }
        if(!i&&next.mode==='audio')active.set(row,next)
        if(!i&&next.linkedMute) {
          const from=next.mode==='audio'?prior:old,to=next.mode==='audio'?bus:c
          if(from&&to&&from.muted!==to.muted&&to.muted!==d.mutedTracks.includes(row)) {
            d.mutedTracks=to.muted?[...d.mutedTracks,row]:d.mutedTracks.filter(n=>n!==row)
          }
        }
      }
      if(next!==t) {
        patchTrack(owner,row,next)
        if(i)owner=d.alternates![i-1]!
      }
    }
  }
  if(changedArrangement||!active.size||previous.clips===d.clips||previous.channels.length===d.channels.length)return
  // New file drops and recordings use the linked bus. Moving existing
  // clips between rows leaves other instances of their source alone.
  for(const clip of d.clips) {
    const a=patterns.get(clip.pattern)
    if(!a||a.notes.length!==1)continue
    const channel=a.notes[0]!.channel
    if(originals.has(channel))continue
    const index=channels.get(channel)
    if(index===undefined)continue
    const c=d.channels[index]!
    if(!c.audioClip)continue
    const target=active.get(clip.track)
    if(target?.insert) {
      if(c.insert!==target.insert)patchChannel(index,{insert:target.insert})
    } else if(!d.tracks?.[clip.track]) {
      let parent=clip.track-1
      while(parent>0&&d.tracks?.[parent]?.grouped)parent--
      const head=active.get(parent)
      if(head&&c.insert===head.insert)patchTrack(d,clip.track,{name:c.name,color:head.color,grouped:true})
    }
  }
}
