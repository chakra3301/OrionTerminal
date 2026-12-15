import { clamp, type Note } from './model'
import { drawProperty, expression, propertyLevel, type Parameter } from './editorsParameters'

export type Curve={center:number;gain:number;timeCurve:number;amount:number;invert:boolean}
export const neutral:Curve={center:0,gain:100,timeCurve:0,amount:0,invert:false}
export type KeyMap=Record<number,number[]>
export type LevelMap=Partial<Record<Parameter,Curve>>
export interface Vfx {
  colors?:number // bitmask of accepted note colors, default all
  remapColors?:number[] // output color per input, after the mask
  trigger?:number // mutually exclusive latching switch, shared between branches
  keys?:KeyMap // omitted = identity, empty output list = blocked
  levels?:LevelMap
  keyGain?:number[] // 128 normalized weights, indexed before key remapping
  velocityGain?:number[]
  absoluteVelocity?:boolean
}
export const tones=8
export const splitterOff={keyGain:undefined,velocityGain:undefined,absoluteVelocity:undefined}
export const vfxOff={colors:undefined,remapColors:undefined,trigger:undefined,keys:undefined,levels:undefined,...splitterOff}
export const hasSplitter=(b:Vfx)=>!!(b.keyGain||b.velocityGain||b.absoluteVelocity)
export const hasVfx=(b:Vfx)=>b.colors!==undefined||!!b.remapColors||b.trigger!==undefined||!!b.keys||!!b.levels||hasSplitter(b)
export const midiKeys=Array.from({length:128},(_,i)=>i)
export const velocityIndex=(velocity:number)=>clamp(Math.round(velocity*128),0,127)
export function splitVelocity(b:Vfx,pitch:number,velocity:number) {
  return (b.absoluteVelocity?1:velocity)*(b.keyGain?.[pitch]??1)*(b.velocityGain?.[velocityIndex(velocity)]??1)
}

const record=(v:unknown)=>!!v&&typeof v==='object'&&!Array.isArray(v)
const key=(n:number)=>Number.isInteger(n)&&n>=0&&n<128
const valid=(n:number,min=-100,max=100)=>Number.isFinite(n)&&n>=min&&n<=max
export function validVfx(b:Vfx) {
  if(b.colors!==undefined&&(!Number.isInteger(b.colors)||b.colors<0||b.colors>65535))return false
  if(b.remapColors!==undefined&&(!Array.isArray(b.remapColors)||b.remapColors.length!==16||
    Array.from(b.remapColors).some(n=>!Number.isInteger(n)||n<0||n>15)))return false
  if(b.trigger!==undefined&&!key(b.trigger))return false
  if(b.absoluteVelocity!==undefined&&typeof b.absoluteVelocity!=='boolean')return false
  for(const values of [b.keyGain,b.velocityGain])if(values!==undefined) {
    if(!Array.isArray(values)||values.length!==128)return false
    for(const weight of values)if(!valid(weight,0,1))return false
  }
  if(b.keys!==undefined) {
    if(!record(b.keys))return false
    for(const [input,output] of Object.entries(b.keys)) {
      if(!key(+input)||String(+input)!==input||!Array.isArray(output)||output.length>tones)return false
      for(let i=0;i<output.length;i++)if(!key(output[i]!)||i&&output[i-1]!>=output[i]!)return false
    }
  }
  if(b.levels!==undefined) {
    if(!record(b.levels))return false
    for(const [field,c] of Object.entries(b.levels)) {
      if(!Object.hasOwn(expression,field)||!c||!record(c)||!valid(c.center)||!valid(c.gain,0,200)||
        !valid(c.timeCurve)||!valid(c.amount)||typeof c.invert!=='boolean')return false
    }
  }
  return true
}
export function cloneVfx<T extends Vfx>(b:T) {
  const copy={...b}
  if(b.remapColors)copy.remapColors=b.remapColors.slice()
  if(b.keyGain)copy.keyGain=b.keyGain.slice()
  if(b.velocityGain)copy.velocityGain=b.velocityGain.slice()
  if(b.keys)copy.keys=Object.fromEntries(Object.entries(b.keys).map(([k,a])=>[k,a.slice()]))
  if(b.levels)copy.levels=Object.fromEntries(Object.entries(b.levels).map(([k,c])=>[k,{...c}]))
  return copy
}

export function scaleLevel(level:number,s:Curve) {
  const center=.5+s.center/200
  const distance=level-center
  const range=distance>0?1-center:center
  const curved=range?Math.sign(distance)*range*(Math.abs(distance)/range)**(2**(s.timeCurve/50)):0
  return clamp(center+curved*(s.invert?-1:1)*s.gain/100+s.amount/100,0,1)
}
export function applyLevels(n:Note,levels?:LevelMap) {
  if(!levels)return
  for(const property of Object.keys(levels) as Parameter[])
    drawProperty(n,property,scaleLevel(propertyLevel(n,property),levels[property]!))
}

// Coalesce identity mappings. This keeps ordinary projects small and lets a
// deleted override restore unmodified MIDI rather than silencing its key.
export function mapKey(previous:KeyMap|undefined,input:number,output:number[]) {
  const next={...previous}
  const notes=[...new Set(output.filter(key))].sort((a,b)=>a-b).slice(0,tones)
  if(notes.length===1&&notes[0]===input)delete next[input]
  else next[input]=notes
  return Object.keys(next).length?next:undefined
}
export function mapAll(get:(n:number)=>number[]) {
  const result:KeyMap={}
  for(const n of midiKeys) {
    const notes=[...new Set(get(n).filter(key))].sort((a,b)=>a-b).slice(0,tones)
    if(notes.length!==1||notes[0]!==n)result[n]=notes
  }
  return Object.keys(result).length?result:undefined
}
export function mapChord(steps:number[]) {
  return mapAll(n=>steps.map(semitones=>n+semitones))
}
export function mapScale(root:number,intervals:number[],voices:number) {
  const allowed=midiKeys.filter(n=>intervals.includes((n-root+12)%12))
  if(!allowed.length)return
  return mapAll(n=>{
    const match=allowed.reduce((nearest,i)=>Math.abs(i-n)<Math.abs(nearest-n)?i:nearest,allowed[0]!)
    const i=allowed.indexOf(match)
    return Array.from({length:voices},(_,j)=>allowed[i+2*j]??128)
  })
}
