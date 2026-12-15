import { makePattern, type Project } from './model'
import { stepNote } from './project'
import type { PercussionPatch } from './percussion'

type Beat=NonNullable<PercussionPatch['patterns']>[number]
const blank=(n:number):Beat=>({key:60+n,steps:16,data:btoa('d'.repeat(1024))})

export function kitBeat(p:PercussionPatch,index:number):Beat {
  return p.patterns?.[index]??blank(index)
}
export function beatData(b:Beat){
  return Uint8Array.from(atob(b.data),x=>x.charCodeAt(0))
}
export function changeBeat(p:PercussionPatch,index:number,fn:(b:Beat,cells:Uint8Array)=>void) {
  if(p.kind!=='drumaxx'||!Number.isInteger(index)||index<0||index>=16)return
  const patterns=p.patterns??=Array.from({length:16},(_,i)=>blank(i))
  const b=patterns[index]!,data=beatData(b)
  if(!b.steps)b.steps=16
  fn(b,data)
  b.data=btoa(String.fromCharCode(...data))
}
export function beatPattern(p:PercussionPatch,index:number,channel:string,patternNumber:number) {
  const b=kitBeat(p,index)
  const cells=beatData(b)
  const pat=makePattern(patternNumber,Math.max(1,b.steps))
  pat.name=(p.name.slice(0,110)+' · '+(index+1)).trim()
  // Bit 7 enables the cell. The other seven bits store strike strength.
  for(let step=0;step<b.steps;step++)p.pads?.forEach((a,i)=>{
    const v=cells[i*64+step]!
    if(v&128)pat.notes.push(stepNote(channel,step,a.key,1,Math.max(1,v&127)/127))
  })
  return pat
}

export function canAddBeat(p:Project,n:number) {
  return n>0&&p.patterns.length<1024&&p.patterns.reduce((total,a)=>total+a.notes.length,n)<=250000
}
