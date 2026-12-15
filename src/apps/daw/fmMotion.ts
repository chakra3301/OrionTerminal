import type { FmOperator, FmSettings } from './fm'
import { cloneEnvelope, fmArtRelease, validEnvelope, type FmEnvelope } from './fmArt'
import type { FmBus } from './fmRouting'

export type FmLfo={amount:FmEnvelope;speed:number;sync:boolean;song:boolean;shape?:number;skew?:number;pulse?:number}
export type FmMap={key?:number[];velocity?:number[];unison?:number[];x?:number[];y?:number[];lfo?:FmLfo}
export interface FmMotion {panEnv?:FmEnvelope; maps?:FmMap[]}
export type FmDestination=FmOperator|FmBus
export function fmLfoRate(speed:number) {return 32*(10001**speed-1)/10000}
export function fmLfoSpeed(hz:number) {return Math.log1p(10000*hz/32)/Math.log(10001)}
export function makeLfo():FmLfo {
  return {speed:fmLfoSpeed(2),sync:false,song:false,
    amount:{points:[{time:0,level:.625,tension:0,shape:0}],loop:-1,hold:-1}}
}
export function fmMap(part:FmMotion,destination:number):FmMap {
  return (part.maps??=Array.from({length:4},()=>({})))[destination]!
}
export function fmMapped(m?:FmMap) {
  return !!m&&(m.key||m.velocity||m.unison||m.x||m.y||m.lfo)!==undefined
}
export function fmNeutral(filter:boolean,dest:number) {
  return dest===1||!filter&&dest===2?1:.5
}
export function cloneMotion(part:FmMotion):FmMotion {
  return {panEnv:cloneEnvelope(part.panEnv),maps:part.maps?.map(m=>({
    key:m.key?.slice(),velocity:m.velocity?.slice(),unison:m.unison?.slice(),x:m.x?.slice(),y:m.y?.slice(),
    lfo:m.lfo&&{...m.lfo,amount:cloneEnvelope(m.lfo.amount)!},
  }))}
}
export function validMotion(m:FmMotion,check:(a?:number[])=>boolean) {
  if(!validEnvelope(m.panEnv))return false
  if(m.maps===undefined)return true
  if(!Array.isArray(m.maps)||m.maps.length!==4)return false
  for(const p of m.maps){
    if(!p||Array.isArray(p)||typeof p!=='object'||![p.key,p.velocity,p.x,p.y,p.unison].every(check))return false
    const l=p.lfo
    if(l!==undefined&&(!l||!l.amount||!validEnvelope(l.amount)||!Number.isFinite(l.speed)||
      l.speed<0||l.speed>1||[l.shape,l.skew,l.pulse].some(n=>n!==undefined&&(!Number.isFinite(n)||Math.abs(n)>1))||
      typeof l.sync!=='boolean'||typeof l.song!=='boolean'))return false
  }
  return true
}
export function fmTarget(part:FmDestination,i:number):FmEnvelope|undefined {
  if(i===0)return part.panEnv
  if(i===1)return part.volumeEnv
  if('input' in part)return i===2?part.cutoffEnv:part.resonanceEnv
  return i===2?part.modEnv:part.pitchEnv
}
// The stage controls stretch the source segments. The sustain knobs add
// signed offsets at the hold point. Keep source landmarks intact so tempo
// changes and successive edits never accumulate rounding errors.
export function scaledFm(e:FmEnvelope,s:Pick<FmSettings,'stages'>,filter:boolean,bpm:number):FmEnvelope {
  const i=filter?4:0
  const tempo=e.bpm?e.bpm/bpm:1
  if(!s.stages&&!e.knobs&&tempo===1)return e
  const control=(n:number)=>(e.knobs?.[n]??.5)*4*(s.stages?.[i+n]??.5)
  const sustain=2*((e.knobs?.[2]??.5)+(s.stages?.[i+2]??.5)-1)
  const held=e.hold<0?e.points.length-1:e.hold
  let time=0
  const points=e.points.map((p,j)=>{
    const delta=p.time-(e.points[j-1]?.time??0)
    time+=delta*tempo*control(j>held?3:j<=(e.attack??1)?0:1)
    const level=j===held?Math.max(0,Math.min(1,p.level+sustain)):p.level
    return {...p,time,level}
  })
  return {...e,points}
}

// Include the current tempo and strike-time automation in the voice
// lifetime. Otherwise a longer release is truncated at its imported value.
export function fmRelease(s:FmSettings,bpm:number) {
  function tail(e:FmEnvelope,filter:boolean){
    if(e.hold<0)return 0
    const r=fmArtRelease(e)
    return r*(e.bpm?e.bpm/bpm:1)*4*(e.knobs?.[3]??.5)*(s.stages?.[filter?7:3]??.5)
  }
  return Math.min(30,Math.max(.01,...s.operators.filter(o=>o.enabled&&o.output)
    .map(o=>o.volumeEnv?tail(o.volumeEnv,false):o.release),
    ...(s.routing?.filters.map(f=>f.volumeEnv?tail(f.volumeEnv,true):0)??[])))
}
