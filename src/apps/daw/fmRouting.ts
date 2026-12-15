import type { FmSettings } from './fm'
import { cloneMotion, validMotion, type FmMotion } from './fmMotion'
import { cloneEnvelope, validEnvelope, type FmEnvelope } from './fmArt'

export type FmFilterControls=Pick<FmSettings,'filter'|'cutoff'|'resonance'|'cutoffX'|'cutoffY'|'resonanceX'|'resonanceY'>
export type FmBus=FmFilterControls&FmMotion&{
  input:number[]; aux?:number; output:number; next:number; stages:number
  bands?:number[]
  volumeEnv?:FmEnvelope; cutoffEnv?:FmEnvelope; resonanceEnv?:FmEnvelope
}
export type FmRouting={direct:number[];aux?:number[];filters:FmBus[];primary:number}
export const cloneRouting=(r?:FmRouting)=>r&&({
  primary:r.primary,aux:r.aux?.slice(),direct:r.direct.slice(),filters:r.filters.map(f=>({...f,...cloneMotion(f),input:f.input.slice(),bands:f.bands?.slice(),
    cutoffX:f.cutoffX?.slice(),cutoffY:f.cutoffY?.slice(),resonanceX:f.resonanceX?.slice(),resonanceY:f.resonanceY?.slice(),
    volumeEnv:cloneEnvelope(f.volumeEnv),cutoffEnv:cloneEnvelope(f.cutoffEnv),resonanceEnv:cloneEnvelope(f.resonanceEnv),
  })),
})
function level(x:number){
  return Number.isFinite(x)&&Math.abs(x)<=1
}
function amounts(xs:number[]){
  return Array.isArray(xs)&&xs.length===6&&Array.from(xs).every(level)
}
export function validRouting(r:FmRouting|undefined,valid:(f:FmFilterControls)=>boolean) {
  if(r===undefined)return true
  if(!r||!Number.isInteger(r.primary)||r.primary<0||r.primary>2||
    !amounts(r.direct)||r.aux!==undefined&&!amounts(r.aux)||!Array.isArray(r.filters)||r.filters.length!==3)return false
  for(const f of r.filters)if(!f||!valid(f)||!validMotion(f,a=>valid({...f,cutoffX:a}))||!amounts(f.input)||!level(f.output)||f.aux!==undefined&&!level(f.aux)||!level(f.next)||
    f.bands!==undefined&&(!Array.isArray(f.bands)||f.bands.length!==3||!Array.from(f.bands).every(x=>level(x)&&x>=0))||
    !Number.isInteger(f.stages)||f.stages<0||f.stages>5||!validEnvelope(f.volumeEnv)||
    !validEnvelope(f.cutoffEnv)||!validEnvelope(f.resonanceEnv))return false
  return true
}
export function fmBands(f:FmBus){
  return f.bands??[f.filter==='lowpass'||f.filter==='notch'?1:0,
    f.filter==='bandpass'?1:0,f.filter==='highpass'||f.filter==='notch'?1:0]
}
export function routeFilter(s:FmSettings,i:number):FmBus{
  const routing=s.routing!,f=routing.filters[i]!
  return i===routing.primary?{...f,filter:s.filter,cutoff:s.cutoff,resonance:s.resonance,
    cutoffX:s.cutoffX,cutoffY:s.cutoffY,resonanceX:s.resonanceX,resonanceY:s.resonanceY}:f
}
export function addRouting(s:FmSettings) {
  if(!s.routing){
    const dry=s.filter==='off'
    s.routing={primary:0,direct:s.operators.map(()=>dry?1:0),
      filters:Array.from({length:3},(_,i)=>({
        input:s.operators.map(()=>!dry&&!i?1:0),stages:1,output:1,next:0,
        filter:'lowpass',cutoff:7500,resonance:1,
      }))}
  }
  return s.routing
}
