import { audioExt } from './persistence'
import { isMixerPreset, type Library, type LibraryEntry, type VisibleFile } from './library'
import { clamp } from './model'

const normalized=(value:string)=>value.normalize('NFKC').toLowerCase()
export const libraryKinds=['All files','Samples','Scores','Scripts','Projects','Generators','Effects','SoundFonts'] as const
export type FileKind=typeof libraryKinds[number]
export function kindOf(file:LibraryEntry):FileKind {
  if(audioExt.test(file.name))return 'Samples'
  if(/\.(?:mid|midi|fsc)$/i.test(file.name))return 'Scores'
  if(/\.(?:pyscript|orionscript)$/i.test(file.name))return 'Scripts'
  if(/\.sf2$/i.test(file.name))return 'SoundFonts'
  if(/\.(gmsynth|dmpatch|tbio|mrp)$/i.test(file.name))return 'Generators'
  if(file.kind==='mixer-track'||/\.orionmix$/i.test(file.name))return 'Effects'
  if(/\.fst$/i.test(file.name))return isMixerPreset(file.relative)?'Effects':'Generators'
  return 'Projects'
}

export const splitTags=(v:string)=>[...new Set(normalized(v).split(',').map(t=>t.trim().slice(0,38)).filter(Boolean))].slice(0,24)
type Token={words:string[];negate:boolean}
// A wildcard means a sequence of ordered literal substrings. Compiling a user
// string into one nested regular expression would stall searches on long paths.
export function searchExpression(query:string) {
  const groups:Token[][]=[[]]
  let negate=false
  const tokens=normalized(query).slice(0,256).match(/-?"[^"]*"|[^\s]+/g)??[]
  for(let raw of tokens) {
    if(raw==='or'||raw==='|'){if(groups.at(-1)!.length)groups.push([]);negate=false;continue}
    if(raw==='and')continue
    if(raw==='not'){negate=true;continue}
    if(raw.startsWith('-')&&raw.length>1){negate=true;raw=raw.slice(1)}
    const words=raw.replace(/^"|"$/g,'').split('*').filter(Boolean)
    if(words.length)groups.at(-1)!.push({words,negate})
    negate=false
  }
  const clauses=groups.filter(g=>g.length)
  return (source:string)=>{
    if(!clauses.length)return true
    const value=normalized(source)
    return clauses.some(clause=>clause.every(({words,negate})=>{
      let pos=0
      for(const word of words){
        const start=value.indexOf(word,pos)
        if(start<0)return negate
        pos=start+word.length
      }
      return !negate
    }))
  }
}

export type Filters={kind:FileKind;query:string;tags:string[];all:boolean;stars:boolean}
export const defaultFilters:Filters={kind:'All files',query:'',tags:[],all:false,stars:false}
export type Tags=Map<string,string[]>
export function fileKey(library:Library,entry:{relative:string}) {
  const str=(library.root??library.name)+'/'+entry.relative
  let a=2166136261,b=0
  for(let i=0;i<str.length;i++) {
    const n=str.charCodeAt(i)
    a=Math.imul(a^n,16777619)
    b=Math.imul(b,31)+n|0
  }
  return 'file.'+(a>>>0).toString(36)+'.'+(b>>>0).toString(36)
}
export function filterEntries(library:Library,filter:Filters,tags:Tags,favorites:Set<string>) {
  const test=searchExpression(filter.query)
  const rows:VisibleFile[]=[]
  library.entries.forEach((file,index)=>{
    if(filter.kind!=='All files'&&kindOf(file)!==filter.kind)return
    if(filter.stars&&!favorites.has(fileKey(library,file)))return
    const labels=tags.get(file.relative)
    if(filter.tags.length&&!filter.tags[filter.all?'every':'some'](t=>labels?.includes(t)))return
    if(test(file.relative+(labels?' '+labels.join(' '):'')))rows.push({index,depth:0})
  })
  return rows
}
const tagKey=(library:Library)=>'orion.daw.tags.'+fileKey(library,{relative:''})
export function loadTags(library:Library):Tags {
  const tags:Tags=new Map()
  try {
    const rows:unknown=JSON.parse(localStorage.getItem(tagKey(library))??'[]')
    if(Array.isArray(rows))for(const row of rows.slice(-10000)) {
      if(Array.isArray(row)&&typeof row[0]==='string'&&typeof row[1]==='string')tags.set(row[0],splitTags(row[1]))
    }
  }catch{/* session only */}
  return tags
}
export function saveTags(library:Library,tags:Tags) {
  try {
    localStorage.setItem(tagKey(library),JSON.stringify([...tags].slice(-10000).map(([path,names])=>[path,names.join(',')])))
    return true
  }catch{return false}
}
export function previewTempo(name:string,duration:number,beats=0,embedded?:number) {
  const label=/(?:^|[^\d])(\d{2,3}(?:[._]\d{1,2})?)[ \-_]*bpm\b/i.exec(name.replace(/_/g,' '))
  const bpm=beats>0?embedded??60*beats/duration:label?parseFloat(label[1]!):NaN
  if(duration>.5&&Number.isFinite(bpm)&&bpm>=10&&bpm<=522)return clamp(bpm,10,522)
}
