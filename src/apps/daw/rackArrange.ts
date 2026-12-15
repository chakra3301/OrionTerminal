import { audioSources } from './editorsSources'
import { palette, type Channel, type Project } from './model'

export type RackOrder='Color'|'Name'|'Track number'|'Type'
function rgb(hex:string){
  const value=parseInt(hex.slice(1),16)
  return [value>>>16,value>>8&255,value&255] as const
}
function hue(hex:string){
  const [r,g,b]=rgb(hex),max=Math.max(r,g,b),min=Math.min(r,g,b)
  if(max===min)return 6
  return ((r===max?(g-b)/(max-min):g===max?2+(b-r)/(max-min):4+(r-g)/(max-min))+6)%6
}

export function sortRack(p:Project,visible:Set<string>,by:RackOrder){
  const rows=p.channels.filter(c=>visible.has(c.id))
  const layers=new Set(p.layers?.map(l=>l.source))
  const type=(c:Channel)=>layers.has(c.id)?0:c.audioClip?3:c.voice==='sample'?2:1
  const collator=new Intl.Collator(undefined,{numeric:true,sensitivity:'base'})
  rows.sort((a,b)=>{
    if(by==='Color')return hue(a.color)-hue(b.color)
    if(by==='Name')return collator.compare(a.name,b.name)
    if(by==='Type')return type(a)-type(b)
    return (layers.has(a.id)?-1:a.insert)-(layers.has(b.id)?-1:b.insert)
  })
  let i=0
  for(const [n,c] of p.channels.entries())if(visible.has(c.id))p.channels[n]=rows[i++]!
}

export function rackRange(visible:string[],selected:string[],from:string,to:string){
  const a=visible.indexOf(from),b=visible.indexOf(to)
  if(a<0||b<0)return selected
  const change=new Set(visible.slice(Math.min(a,b),Math.max(a,b)+1))
  const held=new Set(selected)
  const remove=held.size>1&&held.has(from)
  const result=visible.filter(id=>change.has(id)?!remove:held.has(id))
  return result.length?result:[from]
}

export function rackGradient(from:string,to:string,size:number) {
  const left=rgb(from),right=rgb(to)
  return Array.from({length:size},(_,i)=>{
    const t=i/Math.max(1,size-1)
    return '#'+left.map((n,j)=>Math.round(n+t*(right[j]!-n)).toString(16).padStart(2,'0')).join('')
  })
}

export function rackRandom(size:number) {
  let previous=0
  return Array.from({length:size},(_,i)=>{
    previous=(previous+(i?1:0)+Math.floor(Math.random()*(palette.length-(i?1:0))))%palette.length
    return palette[previous]!
  })
}

export function transposeRack(p:Project,selected:Set<string>,amount:number,only?:string){
  if(!Number.isInteger(amount)||Math.abs(amount)>127)return 'Enter a whole number of semitones between −127 and +127.'
  const clips=audioSources(p)
  const ids=new Set<string>()
  for(const row of p.patterns){
    if(only&&row.id!==only||clips.has(row.id))continue
    for(const note of row.notes)if(selected.has(note.channel)){
      const pitch=note.pitch+amount
      if(pitch<0||pitch>127)return 'A note in “'+row.name+'” would fall outside MIDI range. Try a smaller change.'
      ids.add(row.id)
    }
  }
  if(!ids.size)return 'No notes to transpose. Playlist audio clips keep their original triggers.'
  return (d:Project)=>{
    for(const a of d.patterns)if(ids.has(a.id))for(const note of a.notes)if(selected.has(note.channel))note.pitch+=amount
  }
}
