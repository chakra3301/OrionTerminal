import type { Note, Project } from './model'

// Loading a project must never start plugin code. Trust is local to this open
// project, is not serialized and applies to an exact approved snapshot only.
export type NativeBus={bus:number;insert:number}
export const nativeBlockSizes=[128,256,512]
export function validNativeBlock(id:string,block:number){
  return (id.startsWith('cp:')||id.startsWith('v3:'))&&nativeBlockSizes.includes(block)
}
// channel -1 maps each piano roll colour to an independent MIDI channel.
export type NativeMidi={channel:number;pressure:boolean;release:boolean;sendRange:boolean}
export const defaultNativeMidi:NativeMidi={channel:0,pressure:false,release:false,sendRange:true}
export function validNativeMidi(value:unknown):value is NativeMidi{
  const m=value as NativeMidi
  return !!m&&typeof m==='object'&&!Array.isArray(m)&&Object.keys(m).length===4&&
    Number.isInteger(m.channel)&&m.channel>=-1&&m.channel<16&&
    typeof m.pressure==='boolean'&&typeof m.release==='boolean'&&typeof m.sendRange==='boolean'
}
export function nativeExpression(midi:NativeMidi,note?:Pick<Note,'modX'|'color'|'release'>):[number,number,number]{
  const value=(v=.5)=>Math.max(0,Math.min(127,Math.round(v*127)))
  return [midi.channel===-1?note?.color??0:midi.channel,midi.release?value(note?.release):0,
    midi.pressure?value(note?.modX):-1]
}
export type NativeParameter=`native${number}`
export type NativeControl={
  id:number;name:string;min:number;max:number;initial:number;integer:boolean;log:boolean
}
export type NativePatch={
  id:string
  name:string
  classIndex?:number
  preset?:number
  program?:number
  fixedBlock?:number
  midi?:NativeMidi
  params:[number,number][]
  state?:string
  outputs?:NativeBus[]
  controls?:NativeControl[]
}
export type NativeFxPatch=NativePatch & {instance:string;output?:number;sidechain?:NativeBus}
export type NativeSlot={insert:number;slot:number}

// Floating wrappers stay attached to the original channel or mixer slot while
// browsing the rest of a project. Replacing or moving that target invalidates it.
export function nativeTarget(project:Project,channel:string,slot?:NativeSlot){
  const c=project.channels.find(ch=>ch.id===channel)
  if(!c)return
  if(!slot)return JSON.stringify([channel,c.voice,c.native?.id,c.native?.classIndex??0])
  const bus=project.inserts[slot.insert]
  if(!bus)return
  const fx=bus.effects[slot.slot]
  return JSON.stringify([channel,slot.insert,slot.slot,fx?.type,fx?.native?.instance,fx?.native?.id,fx?.native?.classIndex??0])
}

const enabled=new Map<string,Set<string|undefined>>()
function approve(id:string,state?:string){
  const states=enabled.get(id)??new Set<string|undefined>()
  states.add(state)
  enabled.set(id,states)
}
const key=(p:NativePatch)=>p.id+'.'+(p.classIndex??0)
const index=(x:unknown,max:number)=>typeof x==='number'&&Number.isInteger(x)&&x>=0&&x<=max
export function isNativeParameter(key:string):key is NativeParameter {
  return /^native(?:0|[1-9]\d{0,9})$/.test(key)&&Number(key.slice(6))<=0xffffffff
}
export function nativeParam(p:NativePatch|undefined,key:string) {
  if(isNativeParameter(key))return p?.controls?.find(control=>control.id===Number(key.slice(6)))
}
export function nativeValue(p:NativePatch|undefined,key:string,reset=false){
  const control=nativeParam(p,key)
  if(!control)return 0
  const {min,max,initial,log}=control
  const value=reset?initial:p?.params.find(([id])=>id===control.id)?.[1]??initial
  const bounded=Math.max(min,Math.min(max,value))
  return log?Math.log(bounded/min)/Math.log(max/min):(bounded-min)/(max-min)
}
export function nativeRaw(control:NativeControl,value:number) {
  const {min,max,integer,log}=control
  value=Math.max(0,Math.min(1,value))
  const raw=log?min*(max/min)**value:min+(max-min)*value
  return Math.max(min,Math.min(max,integer?Math.round(raw):raw))
}
export function setNativeValue(p:NativePatch|undefined,key:string,value:number){
  const control=nativeParam(p,key)
  if(!p||!control||!Number.isFinite(value))return
  const pair=p.params.find(([id])=>id===control.id)
  const raw=nativeRaw(control,value)
  if(pair)pair[1]=raw
  else if(p.params.length<1024)p.params.push([control.id,raw])
}
export function clearReplacedNative(project:Project,previous:NativePatch|undefined,next:NativePatch,
  location:{channel:string}|{insert:number;slot:number}) {
  if(!previous?.controls?.length||key(previous)===key(next))return
  const prefix='channel' in location?'ch:'+location.channel+':':'fx:'+location.slot+':native:'
  const keep=(row:{insert:number;target:string})=>('insert' in location&&location.insert!==row.insert)||
    !row.target.startsWith(prefix)||!isNativeParameter(row.target.slice(prefix.length))
  for(const timeline of [project,...project.alternates??[]])timeline.automation=timeline.automation.filter(keep)
  for(const pat of project.patterns)if(pat.events)pat.events=pat.events.filter(keep)
  if(project.links)project.links=project.links.filter(keep)
}
function validControls(values:unknown):values is NativeControl[]{
  if(!Array.isArray(values)||values.length>128)return false
  const ids=new Set<number>()
  for(const c of values) {
    if(!c||typeof c!=='object'||Object.keys(c).length!==7||!index(c.id,0xffffffff)||ids.has(c.id)||
      typeof c.name!=='string'||!c.name.trim()||c.name.length>180||typeof c.integer!=='boolean'||typeof c.log!=='boolean'||
      !Number.isFinite(c.min)||!Number.isFinite(c.max)||!Number.isFinite(c.initial)||c.max<=c.min||
      !Number.isFinite(c.max-c.min)||c.log&&(c.min<=0||!Number.isFinite(c.max/c.min))||
      c.initial<c.min||c.initial>c.max)return false
    ids.add(c.id)
  }
  return true
}
const gm='61756d75646c73206170706c'
export const maxNativeState=512*1024
export function nativeStateBytes(state:string){
  return (state.length-1-state.indexOf(':'))/4*3-(state.endsWith('==')?2:state.endsWith('=')?1:0)
}
export function validNativeState(id:string,state:unknown):state is string {
  if(typeof state!=='string'||state.length>65+4*Math.ceil(maxNativeState/3))return false
  const i=state.indexOf(':')
  if(id.length===24?i!==24||!state.startsWith(id):i!==64||!/^[0-9a-f]{64}:/.test(state))return false
  const bytes=nativeStateBytes(state)
  return bytes>0&&bytes<=maxNativeState&&(state.length-i-1)%4===0&&/^[A-Za-z0-9+/]+={0,2}$/.test(state.slice(i+1))
}
export function sameNative(a?:NativePatch,b?:NativePatch) {
  return a===b||!!a&&!!b&&a.id===b.id&&a.classIndex===b.classIndex&&a.program===b.program&&
    a.midi?.channel===b.midi?.channel&&a.midi?.pressure===b.midi?.pressure&&
    a.midi?.release===b.midi?.release&&a.midi?.sendRange===b.midi?.sendRange&&
    a.fixedBlock===b.fixedBlock&&sameRouting(a,b)&&
    a.preset===b.preset&&a.state===b.state&&a.params.length===b.params.length&&
    a.params.every(([k,v],i)=>k===b.params[i]![0]&&v===b.params[i]![1])
}
// Exposed controls travel with audio blocks. Changing one must not restart a
// worker, release held notes, or erase the delay and envelope history.
export function sameNativeSession(a:NativePatch,b:NativePatch) {
  if(a===b)return true
  if(!a.controls?.length&&!b.controls?.length)return sameNative(a,b)
  if(!a.controls?.length||!b.controls||a.controls.length!==b.controls.length||
    !a.controls.every((c,i)=>{
      const d=b.controls![i]!
      return c.id===d.id&&c.min===d.min&&c.max===d.max&&c.integer===d.integer&&c.log===d.log
    }))return false
  const exposed=new Set(a.controls.map(c=>c.id))
  const pinned=(p:NativePatch)=>({...p,params:p.params.filter(([id])=>!exposed.has(id))})
  return sameNative(pinned(a),pinned(b))
}
function sameRouting(a:NativePatch,b:NativePatch) {
  const left=a as NativeFxPatch,right=b as NativeFxPatch
  return left.output===right.output&&left.sidechain?.bus===right.sidechain?.bus&&
    left.sidechain?.insert===right.sidechain?.insert&&a.outputs?.length===b.outputs?.length&&
    (a.outputs??[]).every((x,i)=>x.bus===b.outputs?.[i]?.bus&&x.insert===b.outputs?.[i]?.insert)
}
function validBus(value:unknown):value is NativeBus {
  const b=value as NativeBus
  return !!b&&typeof b==='object'&&!Array.isArray(b)&&Object.keys(b).length===2&&
    b.bus>0&&index(b.bus,31)&&index(b.insert,500)
}
export function isNativePatch(value:unknown):value is NativePatch {
  return validPatch(value,false)
}
export function isNativeFx(value:unknown):value is NativeFxPatch {
  if(!validPatch(value,true))return false
  const {instance,output,sidechain}=value as NativeFxPatch
  return typeof instance==='string'&&/^[a-zA-Z0-9_-]{8,80}$/.test(instance)&&
    (output===undefined||index(output,31))&&(sidechain===undefined||validBus(sidechain)&&sidechain.insert>0)
}
function validPatch(value:unknown,fx:boolean):value is NativePatch {
  if(!value||typeof value!=='object'||Array.isArray(value))return false
  const p=value as NativePatch
  if(typeof p.name!=='string'||!p.name.trim()||p.name.length>180||typeof p.id!=='string')return false
  if(!/^(?:cp|v3):[0-9a-f]{64}$/.test(p.id)&&!(fx?
    /^(?:61756678|61756d66)[0-9a-f]{16}$/:/^61756d75[0-9a-f]{16}$/).test(p.id))return false
  if(p.classIndex!==undefined&&(p.id.length===24||!index(p.classIndex,255)))return false
  if(p.preset!==undefined&&(p.id.startsWith('cp:')||!index(p.preset,p.id.length===24?0x7fffffff:255)))return false
  if(p.program!==undefined&&(p.id!==gm||!index(p.program,127)))return false
  if(p.midi!==undefined&&(fx||!validNativeMidi(p.midi)))return false
  if(p.fixedBlock!==undefined&&!validNativeBlock(p.id,p.fixedBlock))return false
  if(p.state!==undefined&&!validNativeState(p.id,p.state))return false
  if(p.controls!==undefined&&!validControls(p.controls))return false
  if(p.outputs!==undefined&&(!Array.isArray(p.outputs)||p.outputs.length>7||
    (fx&&(p as NativeFxPatch).output&&p.outputs.length)||
    !p.outputs.every((entry,i)=>validBus(entry)&&entry.bus>(p.outputs![i-1]?.bus??0))))return false
  if(!Array.isArray(p.params)||p.params.length>1024)return false
  const seen=new Set<number>()
  for(const entry of p.params){
    if(!Array.isArray(entry)||entry.length!==2||!index(entry[0],0xffffffff)||seen.has(entry[0])||
      !Number.isFinite(entry[1]))return false
    seen.add(entry[0])
  }
  return Object.keys(p).every(k=>(fx&&['instance','output','sidechain'].includes(k))||
    ['id','name','classIndex','preset','program','params','state','outputs','controls','midi','fixedBlock'].includes(k))
}

export function cloneNative(p:NativePatch):NativePatch {
  return {id:p.id,name:p.name,classIndex:p.classIndex,preset:p.preset,program:p.program,state:p.state,
    midi:p.midi&&{...p.midi},fixedBlock:p.fixedBlock,
    params:p.params.map(([id,v])=>[id,v]),outputs:p.outputs?.map(b=>({...b})),controls:p.controls?.map(c=>({...c}))}
}

export function nativeEnabled(p:NativePatch){return !!enabled.get(key(p))?.has(p.state)&&isNativePatch(p)}
export function nativeReturns(ch:{voice:string;native?:NativePatch}) {
  return ch.voice==='native'&&ch.native?.outputs?.length&&nativeEnabled(ch.native)?ch.native.outputs:[]
}
export function enableNative(p:NativePatch){
  if(!isNativePatch(p))throw new Error('Invalid native instrument settings.')
  approve(key(p),p.state)
}
export function resetNative(){enabled.clear()}
export function cloneNativeFx(p:NativeFxPatch):NativeFxPatch {
  return {...cloneNative(p),instance:p.instance,output:p.output,sidechain:p.sidechain&&{...p.sidechain}}
}
const fxKey=(p:NativeFxPatch)=>'fx.'+key(p)+'.'+p.instance
export function nativeFxEnabled(p:NativeFxPatch){return !!enabled.get(fxKey(p))?.has(p.state)&&isNativeFx(p)}
export function enableNativeFx(p:NativeFxPatch){
  if(!isNativeFx(p))throw new Error('Invalid native effect settings.')
  approve(fxKey(p),p.state)
}
