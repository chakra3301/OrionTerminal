import { Reader, safeName } from './formatsBinary'
import { defaultBassTone, defaultPhrase, defaultTransistor, isTransistorPatch, transistorNames, type TransistorPatch } from './transistor'

const utf8=new TextDecoder()
const header=2491 // 59-byte header and 128 program assignments
const toneWords=100
const steps=32
const stride=21

// Revisions 3 through 5 contain two sets of controls per tone. Native
// renders select the second set (edit buffer) and the first 16 steps.
export function readTransistor(data:Uint8Array,warnings?:Set<string>,binding?:(offset:number)=>void):TransistorPatch|undefined {
  if(data.length<190000||data.length>384*1024)return
  try{
    const r=new Reader(data)
    const v=new DataView(data.buffer,data.byteOffset,data.byteLength)
    const i=(n:number)=>v.getInt32(n,true)
    const f=(n:number)=>v.getFloat32(n,true)
    const double=(n:number)=>v.getFloat64(n,true)
    const version=v.getUint16(48,true)
    if(i(0)<1||i(0)>2||i(28)!==data.length-36||i(40)!==data.length-48||version<3||version>5)return
    const p=defaultTransistor()
    p.selected=i(50)
    p.follow=!!data[58]
    if(!p.programs[p.selected])return
    for(let n=0;n<128;n++){
      const at=59+19*n
      p.programs[n]={phrase:i(at+7),tone:i(at+11),transpose:i(at+15)}
    }
    const title=()=>{
      const length=r.dword(true)
      if(length<1||length>512)throw new Error('Invalid Transistor Bass name.')
      return safeName(utf8.decode(r.take(length)),96)
    }
    r.take(header)
    let offset=-1
    for(let n=0;n<128;n++) {
      const values=()=>{
        const name=title()
        const start=data.length-r.remaining
        r.take(toneWords*4)
        return {name,start,values:Array.from({length:transistorNames.length},(_,k)=>f(start+k*4))}
      }
      const saved=values(),edit=values()
      p.tones[n]={name:edit.name||saved.name,values:edit.values}
      if(edit.values.some((x,k)=>x!==saved.values[k]))p.tones[n]!.saved=saved.values
      if(p.programs[p.selected]!.tone===n)offset=edit.start
    }
    for(let n=0;n<128;n++){
      const revision=r.word(true)
      if(revision>2)return
      const name=title()
      const at=data.length-r.remaining
      const time=at+6+steps*stride
      r.take(6+steps*stride+(revision?25:17))
      const phrase=p.phrases[n]=defaultPhrase()
      phrase.name=name
      phrase.length=i(at+2)
      phrase.swing=double(time+9)
      phrase.gate=revision?double(time+17):.66
      for(let j=0;j<16;j++) {
        const k=at+6+j*stride
        if(v.getUint16(k,true)!==1)return
        phrase.steps[j]={pitch:i(k+3),gate:!!data[k+7],slide:!!data[k+2],accent:!!data[k+20]||f(k+16)>.83}
      }
    }
    if(r.remaining!==(version===5?28:24))return
    p.sequencer=!!r.dword(true)
    p.engine=version===5?i(data.length-4):0
    if(!isTransistorPatch(p))return
    warnings?.add('Transistor Bass uses Orion synthesis. Programs, tone edits and 16-step sequences are editable. Filters, effects and note transitions are approximate.')
    binding?.(offset)
    return p
  }catch{return}
}

export function writeTransistor(p:TransistorPatch=defaultTransistor()){
  if(!isTransistorPatch(p))throw new Error('Invalid Transistor Bass program bank.')
  const encoder=new TextEncoder()
  const base=defaultBassTone(),fallback=defaultPhrase()
  const names=(items:Record<number,{name:string}>,defaultName:string)=>
    Array.from({length:128},(_,k)=>encoder.encode((items[k]?.name??defaultName)+'\0'))
  const tones=names(p.tones,base.name),phrases=names(p.phrases,fallback.name)
  const size=header+tones.reduce((n,s)=>n+2*(4+s.length+4*toneWords),0)+
    phrases.reduce((n,s)=>n+6+s.length+6+steps*stride+25,0)+28
  const out=new Uint8Array(size),v=new DataView(out.buffer)
  let cursor=0
  const u=(x:number|boolean)=>{out[cursor++]=Number(x)}
  const i=(x:number)=>{v.setInt32(cursor,x,true);cursor+=4}
  const f=(x:number)=>{v.setFloat32(cursor,x,true);cursor+=4}
  const d=(x:number)=>{v.setFloat64(cursor,x,true);cursor+=8}
  const title=(s:Uint8Array)=>{i(s.length);out.set(s,cursor);cursor+=s.length}
  ;[2,1,8,0,1,3,2,size-36,0,0,size-48,0].forEach(i)
  u(5);u(0);i(p.selected);i(p.selected);u(p.follow)
  for(const program of p.programs){
    u(0);u(0);u(1);i(0);i(program.phrase);i(program.tone);i(program.transpose)
  }
  for(const [n,name] of tones.entries()){
    const t=p.tones[n]??base
    for(const values of [t.saved??t.values,t.values]){
      title(name)
      values.forEach(f)
      cursor+=(toneWords-values.length)*4
    }
  }
  for(const [n,name] of phrases.entries()){
    const s=p.phrases[n]??fallback
    u(2);u(0);title(name);u(0);u(0);i(s.length)
    for(let j=0;j<steps;j++){
      const step=(j<16?s:fallback).steps[j%16]!
      u(1);u(0);u(step.slide);i(step.pitch);u(step.gate);d(.5);f(.5);u(step.accent)
    }
    d(125);u(0);d(s.swing);d(s.gate)
  }
  i(p.sequencer?4:0);i(0);i(0);i(0);f(1);i(4);i(p.engine)
  return out
}
