import { clamp, makeInsert, makePattern, stepsPerBar, type Arrangement, type Channel, type Pattern, type Project } from './model'

type Track=NonNullable<Arrangement['tracks']>[number]
type Link={mode:'audio'|'instrument'|'content';index:number}
type Rack=ReadonlyMap<number,{channel:Channel}>
const defaultColor=0x565148
const heightUnit=48

// Positive heights are pinned. Negative values retain the previous locked
// size while the visible row follows the Playlist's vertical zoom ratio.
export function writeHeight(view:DataView,track:Track|undefined,prior?:Track) {
  const fixed=track?.heightLock??(track?.height!==undefined)
  const height=track?.height??heightUnit
  if(fixed){
    if(!prior)view.setFloat32(13,1,true)
    view.setInt32(17,height,true)
  }else{
    view.setFloat32(13,height/heightUnit,true)
    const stored=prior?view.getInt32(17,true):0
    view.setInt32(17,-Math.max(1,Math.abs(stored)),true)
  }
}

// Event 238 uses one-based track IDs. Across the factory projects, mode 1
// references the insert of the audio clips in this lane. Mode 3 references
// the rack index of the instrument playing the linked pattern(s).
export class TrackLinks {
  private links=new Map<Arrangement,Map<number,Link>>()

  read(row:Arrangement,i:number,data:DataView,color:string) {
    if(i<0||i>=500)return
    if(!data.getUint8(12)&&!row.mutedTracks.includes(i))row.mutedTracks.push(i)
    const icon=data.getUint32(8,true)
    const ratio=data.byteLength>=17?data.getFloat32(13,true):1
    const height=data.byteLength>=21?data.getInt32(17,true):-1
    const content=data.byteLength>21&&data.getUint8(21)===1
    const grouped=data.byteLength>46&&data.getUint8(46)===1
    const collapsed=data.byteLength>61&&data.getUint8(61)===0
    const mode=data.byteLength>=61?data.getUint32(49,true):0
    const info:Track={name:'Track '+(i+1),color}
    if(icon&&icon<=65535)info.icon=icon
    if(grouped&&i)info.grouped=true
    if(collapsed)info.collapsed=true
    if(data.byteLength>47&&data.getUint8(47)===1)info.muteLock=true
    if(height>0){
      info.height=clamp(height,16,180)
      info.heightLock=true
    }else if(Number.isFinite(ratio)&&ratio>0&&ratio!==1){
      info.height=clamp(Math.round(ratio*heightUnit),16,180)
      info.heightLock=false
    }
    if(mode===1||mode===3||content){
      const links=this.links.get(row)??new Map<number,Link>()
      links.set(i,mode!==1&&mode!==3?{mode:'content',index:-1}
        :{mode:mode===1?'audio':'instrument',index:data.getInt32(mode===1?53:57,true)})
      this.links.set(row,links)
    }else if(!info.icon&&!info.grouped&&!info.collapsed&&!info.height&&!info.muteLock&&data.getUint32(4,true)===defaultColor)return
    const tracks=row.tracks??={}
    tracks[i]=info
  }

  resolve(project:Project,rack:Rack,warnings:Set<string>) {
    if(!this.links.size)return
    const owned=new Map<string,Map<string,Pattern>>()
    const empty=new Map<string,Pattern[]>()
    const available=new Set(project.channels.map(c=>c.id))
    const byId=new Map(project.channels.map(c=>[c.id,c]))
    const onlySource=new Map<string,Channel>()
    for(const p of project.patterns) {
      const id=p.notes[0]?.channel
      if(!id){
        const key=p.name+p.color
        const list=empty.get(key)??[]
        list.push(p)
        empty.set(key,list)
        continue
      }
      if(!p.notes.every(n=>n.channel===id))continue
      const source=byId.get(id)
      if(!source)continue
      onlySource.set(p.id,source)
      const patterns=owned.get(id)??new Map<string,Pattern>()
      patterns.set(p.id,p)
      owned.set(id,patterns)
    }
    const skipped=()=>warnings.add('Unresolved Playlist track links were left unassigned.')
    for(const [row,links] of this.links) {
      const placed=new Map<number,string[]>()
      for(const clip of row.clips) {
        const patterns=placed.get(clip.track)??[]
        patterns.push(clip.pattern)
        placed.set(clip.track,patterns)
      }
      for(const [i,link] of links) {
        const info=row.tracks?.[i]
        if(!info)continue
        const order=placed.get(i)??[]
        if(link.mode==='content'){
          // The native flag does not name a pattern. An empty row or a
          // mixture has no unambiguous source to lock to in Orion.
          if(order.length&&order.every(id=>id===order[0]))info.pattern=order[0]
          continue
        }
        if(link.mode==='audio'){
          if(link.index<0||link.index>500){skipped();continue}
          while(project.inserts.length<=link.index)project.inserts.push(makeInsert(project.inserts.length))
          info.mode='audio'
          info.insert=link.index
          if(link.index)info.linkedMute=true
          for(const id of order){
            const source=onlySource.get(id)
            if(source?.audioClip&&source.insert===info.insert){info.channel=source.id;break}
          }
          continue
        }
        const source=rack.get(link.index)?.channel
        if(!source||!available.has(source.id)||source.audioClip){skipped();continue}
        // FL does not store an Orion default-pattern ID. Prefer the first
        // pattern on this track that plays only the linked rack instrument.
        const programs=owned.get(source.id)
        const first=programs&&order.find(id=>programs.has(id))
        let pattern=first?programs!.get(first):programs?.values().next().value
        if(!pattern)pattern=empty.get(source.name+source.color)?.pop()
        if(!pattern){
          if(project.patterns.length>=1024){skipped();continue}
          pattern=makePattern(project.patterns.length+1,stepsPerBar(project))
          pattern.name=source.name
          pattern.color=source.color
          project.patterns.push(pattern)
        }
        if(!programs)owned.set(source.id,new Map([[pattern.id,pattern]]))
        info.mode='instrument'
        info.linkedMute=true
        info.insert=source.insert
        info.channel=source.id
        info.pattern=pattern.id
      }
    }
  }
}

export function writeTrack(project:Project,i:number,muted:boolean,bgr:(color:string)=>number) {
  const track=project.tracks?.[i]
  const data = new Uint8Array(project.inserts.length>126?70:66)
  const view = new DataView(data.buffer)
  view.setUint32(0,i+1,true)
  view.setUint32(4,track?bgr(track.color):defaultColor,true)
  view.setUint32(8,track?.icon??0,true)
  data[12] = muted ? 0 : 1
  writeHeight(view,track)
  data[21]=track?.pattern&&!track.mode?1:0
  data[30] = 5
  data[38] = 1
  data[46]=i&&track?.grouped?1:0
  data[47]=track?.muteLock?1:0
  data[61]=track?.collapsed?0:1
  const audio=track?.mode==='audio'&&track.insert!==undefined&&track.insert<=500?track.insert:-1
  const channel=track?.mode==='instrument'?project.channels.findIndex(c=>c.id===track.channel):-1
  view.setUint32(49,audio>=0?1:channel>=0?3:0,true)
  view.setInt32(53,audio,true)
  view.setInt32(57,channel,true)
  return data
}
