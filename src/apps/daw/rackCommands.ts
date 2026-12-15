import { cutSelf } from './channelFunctions'
import { unusedInsert } from './editorsLinks'
import { makeInsert, uid, type Channel, type Note, type Pattern, type Project } from './model'
import { removeChannel, resizePattern } from './project'
import { isRackHit } from './rackLoops'

export type RackCommand='cut'|'copy'|'paste'|'clone'|'delete'|'zip'|'unzip'|'moveUp'|'moveDown'|'rotateLeft'|'rotateRight'|
  'group'|'route'|'ungroup'|'playlist'|'selectAll'|'selectNone'|'next'|'previous'|'nextGroup'|'previousGroup'|
  'extendUp'|'extendDown'|'toggleAssignments'|'cutSelf'|'restretch'|'mute'|'solo'
export interface RackCommands {
  selected?:()=>string[]
  select?:(ids:string[])=>void
  key:(e:KeyboardEvent,typing:boolean)=>boolean
  run:(cmd:RackCommand,id?:string)=>void
}
export function rackKey(e:Pick<KeyboardEvent,'key'|'code'|'metaKey'|'ctrlKey'|'altKey'|'shiftKey'>,typing=false):RackCommand|undefined{
  const {code,altKey:alt,shiftKey:shift}=e
  const mod=e.metaKey||e.ctrlKey
  const key=code||e.key
  if(alt&&mod)return !shift&&key==='KeyR'?'restretch':undefined
  if(mod&&shift)return key==='ArrowLeft'?'rotateLeft':key==='ArrowRight'?'rotateRight':undefined
  if(alt&&!shift)return ({
    KeyC:'clone',KeyG:'group',KeyZ:'zip',KeyU:'unzip',KeyM:'toggleAssignments',Delete:'delete',Backspace:'delete',
    ArrowUp:'moveUp',ArrowDown:'moveDown',
  } as Partial<Record<string,RackCommand>>)[key]
  if(alt)return
  if(!shift&&/^Digit[0-9]$/.test(code))return mod?'solo':typing?undefined:'mute'
  if(mod)return ({
    KeyC:'copy',KeyV:'paste',KeyX:'cut',KeyL:'route',KeyA:'selectAll',Enter:'playlist',NumpadEnter:'playlist',
  } as Partial<Record<string,RackCommand>>)[key]
  if(key==='ArrowUp')return shift?'extendUp':'previous'
  if(key==='ArrowDown')return shift?'extendDown':'next'
  if(key==='PageDown')return 'previousGroup'
  if(key==='PageUp')return 'nextGroup'
}

export type RackClipboard=Note[][]
export function copyScores(pattern:Pattern,ids:string[]):RackClipboard{
  const channels=new Map(ids.map(id=>[id,[] as Note[]]))
  for(const n of pattern.notes)channels.get(n.channel)?.push({...n})
  return [...channels.values()]
}
export function clearScores(pattern:Pattern,ids:Set<string>){
  pattern.notes=pattern.notes.filter(n=>!ids.has(n.channel))
}
export function pasteScores(p:Project,pattern:Pattern,destinations:string[],clipboard:RackClipboard){
  if(!clipboard.length||!destinations.length)return
  const into=destinations.slice(0,clipboard.length)
  clearScores(pattern,new Set(into))
  let span=pattern.length
  const ids=new Map<string,string>()
  const remap=(old:string)=>{
    if(!ids.has(old))ids.set(old,uid())
    return ids.get(old)!
  }
  for(const [index,channel] of into.entries())for(const src of clipboard[index]!){
    const note={...src,id:uid(),channel}
    if(note.group)note.group=remap(note.group)
    if(note.rackStep)note.rackStep=remap(note.rackStep)
    span=Math.max(span,Math.min(1e6,Math.ceil(note.start+note.length-1e-6)))
    pattern.notes.push(note)
  }
  if(span>pattern.length)resizePattern(p,pattern.id,span)
}
export function rotateScores(pattern:Pattern,ids:Set<string>,direction:1|-1,snap:number){
  const piano=new Set<string>()
  for(const note of pattern.notes)if(ids.has(note.channel)&&!isRackHit(note))piano.add(note.channel)
  for(const note of pattern.notes)if(ids.has(note.channel)&&note.start<pattern.length){
    const step=piano.has(note.channel)?snap||1/24:1
    const moved=note.start+step*direction
    note.start=(moved%pattern.length+pattern.length)%pattern.length
  }
}
export function moveRows(rows:Channel[],selected:Set<string>,dir:number,visible:Set<string>){
  // Swap only adjacent visible rows. A filtered-out track keeps its index.
  let vacancy=-1
  for(let i=dir<0?0:rows.length-1;i>=0&&i<rows.length;i-=dir){
    const c=rows[i]!
    if(!visible.has(c.id))continue
    if(selected.has(c.id)){
      if(vacancy<0)continue
      rows[i]=rows[vacancy]!
      rows[vacancy]=c
    }
    vacancy=i
  }
}
export function cloneRows(p:Project,ids:Map<string,string>){
  if(p.channels.length+ids.size>512)return
  const names=new Set(p.channels.map(c=>c.name))
  p.channels=p.channels.flatMap(c=>{
    const id=ids.get(c.id)
    if(!id)return [c]
    const base=c.name.replace(/ #\d+$/,'').slice(0,150)
    let n=2
    while(names.has(base+' #'+n))n++
    const copy={...structuredClone(c),name:base+' #'+n,id,solo:false}
    names.add(copy.name)
    // A clone cannot silence the source through its self-cut number.
    if(copy.sampler?.cut&&copy.sampler.cutBy===copy.sampler.cut){
      copy.sampler.cut=0
      copy.sampler.cutBy=0
    }
    return [c,copy]
  })
  for(const [source,id] of ids){
    const origin=p.channels.find(c=>c.id===source)
    if(origin?.sampler?.cut&&origin.sampler.cut===origin.sampler.cutBy)cutSelf(p.channels,id)
  }
}
export function removeRows(p:Project,ids:string[]){
  if(ids.length>=p.channels.length)return
  for(const id of ids)removeChannel(p,id)
}
export function routeRows(p:Project,selected:Set<string>){
  const routes=new Map<string,number>()
  const check={...p,inserts:p.inserts.slice()}
  for(const ch of p.channels)if(selected.has(ch.id)){
    const index=unusedInsert(check)
    if(!index)return
    check.inserts[index]=makeInsert(index)
    check.inserts[index]!.name='Reserved'
    routes.set(ch.id,index)
  }
  for(const c of p.channels)if(routes.has(c.id)){
    const insert=c.insert=routes.get(c.id)!
    if(!p.inserts[insert])p.inserts.push(makeInsert(insert))
    Object.assign(p.inserts[insert]!,{name:c.name,color:c.color})
  }
  return routes
}
