// Routing is independent of a physical endpoint. A project may remember
// a numbered MIDI port but never grants access to a device.
export type MidiControl={
  cc:number;value:number;slot?:number;channel?:number
  name?:string;short?:string;disabled?:boolean
  kind?:'cc'|'rpn'|'nrpn'|'pressure'
  lo?:number;hi?:number
}
export type MidiOutPatch={
  port:number
  channel:number
  program?:number
  bank?:number
  bankPart?:'msb'|'lsb'
  cc?:MidiControl[]
  colorChannels?:boolean
  sendControls?:boolean
  page?:number
  pages?:string[]
}
export const defaultMidiOut=():MidiOutPatch=>({port:0,channel:0})
export function cloneMidiOut(patch:MidiOutPatch):MidiOutPatch{
  return {...patch,pages:patch.pages?.slice(),cc:patch.cc?.map(c=>({...c}))}
}
const valid=(n:number,max=127)=>Number.isInteger(n)&&n>=0&&n<=max
const opt=(n:number|undefined,max:number)=>n===undefined||valid(n,max)
const label=(s:unknown)=>s===undefined||typeof s==='string'&&s.length<=255
const flag=(b:unknown)=>b===undefined||typeof b==='boolean'
export const isWide=(c:MidiControl)=>c.kind==='rpn'||c.kind==='nrpn'
export function isMidiOut(value:unknown):value is MidiOutPatch{
  const p=value as MidiOutPatch
  if(!p||typeof p!=='object'||!valid(p.port,255)||!valid(p.channel,15)
    ||!opt(p.program,127)||!opt(p.bank,16383)||!opt(p.page,7)
    ||p.bankPart!==undefined&&p.bankPart!=='msb'&&p.bankPart!=='lsb'
    ||!flag(p.colorChannels)||!flag(p.sendControls)
    ||p.pages!==undefined&&(!Array.isArray(p.pages)||p.pages.length>8||!p.pages.every(v=>typeof v==='string'&&label(v))))return false
  if(p.cc===undefined)return true
  if(!Array.isArray(p.cc)||p.cc.length>72)return false
  const slots=new Set<number>()
  for(const [index,c] of p.cc.entries()){
    if(!c||typeof c!=='object'||c.kind!==undefined&&!['cc','rpn','nrpn','pressure'].includes(c.kind))return false
    const slot=c.slot??index,max=isWide(c)?16383:127
    if(!valid(slot,71)||slots.has(slot)||!valid(c.cc,isWide(c)?16383:119)||!valid(c.value,max)||
       !opt(c.channel,15)||!flag(c.disabled)||!label(c.name)||!label(c.short)||
       !opt(c.lo,max)||!opt(c.hi,max)||(c.lo??0)>(c.hi??max))return false
    slots.add(slot)
  }
  return true
}
