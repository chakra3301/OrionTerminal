import { clamp, uid, type Note, type Pattern } from './model'
import { propertyLabels, propertyLevel, drawProperty, type Parameter } from './editorsParameters'
import { noteName } from './editorsTimeline'
import { stepNote } from './project'

export type GraphKey=Parameter|'pitch'|'shift'|'repeat'
export const graphLabels:Record<GraphKey,string>={
  pitch:'Note',velocity:'Velocity',release:'Release',fine:'Fine pitch',pan:'Pan',
  modX:propertyLabels.modX,modY:propertyLabels.modY,shift:'Shift',repeat:'Repeat',
}
export const cell=(n:Note)=>Math.floor(n.start+1e-6)
export { isRackHit as stepHit } from './rackLoops'

export function stepsIn(notes:Note[]) {
  const slots=new Map<number,Note[]>()
  for(const n of notes) {
    const i=cell(n),row=slots.get(i)
    if(row)row.push(n)
    else slots.set(i,[n])
  }
  for(const rows of slots.values())if(rows.length>1)rows.sort((a,b)=>a.start-b.start||a.pitch-b.pitch)
  return slots
}

export function paintSteps(pattern:Pattern,channel:string,steps:number[],erase:boolean,remember:boolean) {
  const pending=new Set(steps)
  if(erase&&!remember){
    pattern.notes=pattern.notes.filter(n=>n.channel!==channel||!pending.has(cell(n)))
    return
  }
  const existing=new Set<number>()
  for(const n of pattern.notes)if(n.channel===channel&&pending.has(cell(n))){
    existing.add(cell(n))
    if(erase)n.muted=true
    else delete n.muted
  }
  if(!erase)for(const i of pending)if(!existing.has(i)&&i>=0&&i<pattern.length)pattern.notes.push(rackNote(channel,i))
}
export function rackNote(channel:string,start:number):Note{
  const note=stepNote(channel,start)
  return {...note,rackStep:note.id}
}
function family(first:Note,notes:Note[]){
  return first.rackStep?notes.filter(n=>n.rackStep===first.rackStep):[first]
}

export function graphLevel(key:GraphKey,notes:Note[]) {
  const n=notes[0]!
  if(key==='pitch')return clamp((n.pitch-48)/24,0,1)
  if(key==='fine')return clamp(.5+(n.fine??0)/200,0,1)
  if(key==='shift')return clamp((n.start-cell(n))/.99,0,1)
  if(key==='repeat')return clamp((family(n,notes).length-1)/7,0,1)
  return propertyLevel(n,key)
}

export function graphText(key:GraphKey,notes:Note[]) {
  const n=notes[0]!
  if(key==='pitch')return noteName(n.pitch)
  if(key==='fine')return (n.fine??0)+' cents'
  if(key==='pan')return !n.pan?'Center':Math.round(Math.abs(n.pan)*100)+(n.pan<0?'% L':'% R')
  if(key==='repeat')return family(n,notes).length+' hits'
  return Math.round(100*graphLevel(key,notes))+'%'
}

// Retriggers are ordinary piano-roll notes, so exports, controller routing
// and other editors all get the same attacks. Preserve simultaneous pitches.
function retrigger(notes:Note[],count:number|undefined,shift:number|undefined,length:number) {
  const groups=new Map<string,Note[]>()
  for(const n of notes){
    const id=n.rackStep??n.id
    const previous=groups.get(id)
    if(previous)previous.push(n)
    else groups.set(id,[n])
  }
  const output:Note[]=[]
  for(const [id,rows] of groups) {
    const first=rows[0]!
    const n=count??rows.length
    const step=cell(first)
    const end=Math.min(step+1,length)
    if(step>=end||n>8){output.push(...rows);continue}
    const origin=shift===undefined?first.start:step+Math.min(.99*shift,.99*(end-step))
    const interval=(end-origin)/n
    for(let i=0;i<n;i++) {
      const base=rows[i]??first
      const hit={...base,rackStep:id,id:rows[i]?.id??uid(),start:origin+i*interval}
      if(n>1||rows.length>1)hit.length=Math.max(1e-7,interval)
      output.push(hit)
    }
  }
  return output
}

export function setGraph(key:GraphKey,notes:Note[],value:number|null,length:number):Note[] {
  if(!notes.length)return []
  const v=value===null?null:clamp(value,0,1)
  if(key==='repeat')return retrigger(notes,1+Math.round((v??0)*7),undefined,length)
  if(key==='shift')return retrigger(notes,undefined,v??0,length)
  return notes.map(row=>{
    const n={...row}
    if(key==='pitch'){
      n.pitch=clamp(n.pitch-notes[0]!.pitch+48+Math.round((v??.5)*24),0,127)
      n.rackStep??=n.id
    } else if(key==='fine')n.fine=Math.round(((v??.5)-.5)*200)
    else if(key==='velocity'&&v===null)n.velocity=.82
    else drawProperty(n,key,v)
    return n
  })
}

export type GraphPoint={step:number;value:number}
export function drawGraph(slots:Map<number,Note[]>,key:GraphKey,from:GraphPoint,to:GraphPoint,
  reset:boolean,scale:boolean) {
  const values=new Map<number,number|null>()
  const anchor=slots.get(from.step)
  if(scale&&anchor&&!reset){
    const delta=to.value-graphLevel(key,anchor)
    for(const [i,notes] of slots)values.set(i,clamp(graphLevel(key,notes)+delta,0,1))
  } else {
    const direction=from.step>to.step?-1:1
    for(let at=from.step; ;at+=direction){
      const t=to.step===from.step?1:(at-from.step)/(to.step-from.step)
      if(slots.has(at))values.set(at,reset?null:from.value+(to.value-from.value)*t)
      if(at===to.step)break
    }
  }
  return values
}
