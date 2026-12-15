import type { Note } from './model'

export type CustomScale=`User · ${string}`
export type StampEvent=Omit<Note,'id'|'rackStep'|'channel'|'group'|'muted'>
export type StampShape={anchor:number;pivot:number;fit:boolean;colors:boolean;events:StampEvent[]}
export type KeyLabels=Record<number,string>
export type ScoreFile={section:'scales'|'stamps';file:File}
export function scoreAction(path:string){
  if(!/\.fsc$/i.test(path))return
  const name=path.replaceAll('\\','/')
  if(/^(?:.*\/)?reference scales\//i.test(name))return 'scales' as const
  if(/^(?:.*\/)?stamps\//i.test(name))return 'stamps' as const
}
export function scoreWidget(element:Element|null){
  const target=element?.closest<HTMLElement>('[data-score-widget]')?.dataset.scoreWidget
  if(target==='scales'||target==='stamps')return target
}
export type MusicData={scales:number[];stamps:StampShape;labels:KeyLabels}
export type Section=keyof MusicData
type Entries<T>=Array<{name:string;value:T}>
type Library={ [K in Section]:Entries<MusicData[K]> }
const key='orion.daw.score-library.1'
const range=(n:number,min=0,max=1)=>Number.isFinite(n)&&n>=min&&n<=max
const midi=(n:number)=>Number.isInteger(n)&&range(n,0,127)
const boolean=(v:unknown)=>v===undefined||typeof v==='boolean'
export const scaleTitle=(name:string):CustomScale=>`User · ${name}`
export const stampTitle=(name:string)=>'My stamp · '+name
export const maxStamp=256
export function ordered(degrees:number[]){return [...new Set(degrees)].sort((a,b)=>a-b)}
export function learnScale(notes:Note[],root:number,reference=false){
  const keys=new Set<number>()
  for(const n of notes)if(!n.slide&&!n.muted&&(!reference||n.pitch>=60&&n.pitch<=71))
    keys.add((n.pitch+12-root)%12)
  return ordered([...keys])
}
export function validScale(v:number[]){
  return Array.isArray(v)&&v.length>=3&&v.length<=12&&v[0]===0&&
    v.every((d,i)=>Number.isInteger(d)&&d<12&&(!i||d>v[i-1]!))
}
export function shapeSpan(v:StampShape){return v.events.reduce((max,n)=>Math.max(max,n.start+n.length),0)}
function validShape(v:StampShape){
  return !!v&&typeof v.fit==='boolean'&&typeof v.colors==='boolean'&&midi(v.anchor)&&range(v.pivot,0,1e6)&&
    Array.isArray(v.events)&&range(v.events.length,1,maxStamp)&&v.events.every(n=>!!n&&midi(n.pitch)&&
      range(n.start,0,1e6)&&range(n.length,1e-7,1e6)&&range(n.velocity)&&range(n.release??0)&&
      range(n.pan??0,-1,1)&&range(n.fine??0,-1200,1200)&&range(n.modX??0)&&range(n.modY??0)&&
      Number.isInteger(n.color??0)&&range(n.color??0,0,15)&&boolean(n.slide)&&boolean(n.portamento))&&
    v.events.some(n=>n.pitch===v.anchor)&&v.events.some(n=>n.start===v.pivot)
}
function event(n:StampEvent):StampEvent {
  const {pitch,velocity,start,length,release,pan,fine,modX,modY,color,slide,portamento}=n
  return {pitch,velocity,start,length,release,pan,fine,modX,modY,color,slide,portamento}
}
export function stampShape(notes:Note[],reference=false):StampShape {
  const raw=notes.filter(n=>!n.muted)
  if(!raw.length)throw Error('Select notes in the current piano roll first.')
  if(raw.length>maxStamp)throw Error('Use up to '+maxStamp+' notes per stamp.')
  const first=Math.min(...raw.map(n=>n.start))
  const events=raw.map(n=>({...event(n),start:n.start-first})).sort((a,b)=>a.start-b.start||a.pitch-b.pitch)
  // Factory stamp scores use C5 as the anchor. Their primary color can
  // start after a pickup, such as the second hit of a flam.
  const anchor=reference&&events.some(n=>n.pitch===60)?60:Math.min(...events.map(n=>n.pitch))
  const pivot=reference?(events.find(n=>!n.color&&!n.slide)?.start??0):0
  return {anchor,pivot,fit:events.every(n=>n.start===0),colors:!reference,events}
}
export function validLabels(value:KeyLabels){
  return !!value&&typeof value==='object'&&!Array.isArray(value)&&
    Object.entries(value).every(([k,v])=>String(+k)===k&&midi(+k)&&typeof v==='string'&&v.length<=160)
}
const valid={scales:validScale,stamps:validShape,labels:validLabels}
const nameOk=(v:string)=>typeof v==='string'&&!!v.trim()&&v.trim()===v&&v.length<=48
function entries<K extends Section>(data:Entries<MusicData[K]>,section:K):Entries<MusicData[K]> {
  const out:Entries<MusicData[K]>=[]
  if(!Array.isArray(data))return out
  const seen=new Set<string>()
  for(const row of data.slice(0,64)){
    if(!row||!nameOk(row.name)||seen.has(row.name)||!(valid[section] as (v:MusicData[K])=>boolean)(row.value))continue
    seen.add(row.name)
    const value=section==='stamps'?{...row.value,events:(row.value as StampShape).events.map(event)}:row.value
    out.push({name:row.name,value})
  }
  return out
}
export function parseLibrary(raw:string):Library {
  try{
    if(raw.length>6*1024*1024)throw Error()
    const data=JSON.parse(raw)
    return {scales:entries(data.scales,'scales'),stamps:entries(data.stamps,'stamps'),labels:entries(data.labels,'labels')}
  }catch{return {scales:[],stamps:[],labels:[]}}
}
function initial(){
  try{return parseLibrary(localStorage.getItem(key)??'{}')}catch{return parseLibrary('{}')}
}
let current=initial()
const listeners=new Set<()=>void>()
export const musicLibrary=()=>current
export function observeMusic(fn:()=>void){
  listeners.add(fn)
  return ()=>{listeners.delete(fn)}
}
export function saveMusic<K extends Section>(section:K,name:string,value?:MusicData[K]){
  const list=(current[section] as Entries<MusicData[K]>).filter(e=>e.name!==name)
  if(value!==undefined){
    if(!nameOk(name)||!(valid[section] as (v:MusicData[K])=>boolean)(value))throw Error('Invalid preset.')
    if(list.length>=64)throw Error('Remove a preset to make room. Each collection holds 64 presets.')
    list.unshift({name,value})
  }
  const next={...current,[section]:list}
  try{localStorage.setItem(key,JSON.stringify(next))}
  catch{throw Error('Local storage is unavailable or full. Export a score or remove older presets.')}
  current=next
  for(const fn of listeners)fn()
}

let scales:Library['scales']|undefined
let lookup=new Map<string,number[]>()
export function customDegrees(scale:string){
  if(scales!==current.scales){
    scales=current.scales
    lookup=new Map(scales.map(row=>[scaleTitle(row.name),row.value]))
  }
  return lookup.get(scale)
}
