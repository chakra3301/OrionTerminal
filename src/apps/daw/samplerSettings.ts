import { clamp, type Channel } from './model'

// Non-destructive source operations. Integer controls keep their exact wire
// positions so opening a file and touching a different knob preserves them.
export const edgeNames=['Out only','Transient','Transient bleed','Generic','Smooth','Crossfade'] as const
export const preRanges={
  preBoost:[0,64,0],preFadeIn:[0,1024,0],preFadeOut:[0,1024,0],
  preDelay:[-2048,2048,0],prePogo:[-256,256,0],
  preRing:[0,256,0],preFrequency:[0,256,128],
  preCrossfade:[0,1024,0],preTrim:[0,256,0],
} as const
export const preSwitches=['preDc','preClip','preInvert','prePan','preSwap','preLoop'] as const
export type SampleProcessing = Partial<Record<keyof typeof preRanges,number> &
  Record<typeof preSwitches[number],boolean> & {preOffset:number;preEdge:number}>
export interface SamplerSettings extends SampleProcessing {
  mode?: 'resample' | 'stretch'
  sourceBpm?: number
  beats?: number // explicit source length in quarter notes, independent of PPQ
  time?: number // length multiplier, applied after tempo matching
  root?: number
  fine?: number // cents
  declick?: number // edge fade, seconds
  oneShot?: boolean // FL Sampler without a volume envelope plays through note-off
  hold?: number
  decay?: number
  sustain?: number
  lfoRate?: number // Hz, or cycles per beat with sync
  lfoWave?: 'sine'|'square'|'triangle'|'sawtooth'
  lfoSync?: boolean
  lfoVolume?: number
  lfoPan?: number
  polyphony?: number // zero is unrestricted
  cut?: number
  cutBy?: number
}

const ranges:Record<string,[number,number,boolean?]>={
  beats:[1/192,65536],preOffset:[0,1],preEdge:[0,5,true],
  sourceBpm:[10,522], time:[.125,8], root:[0,127,true], fine:[-100,100], declick:[0,.2],
  hold:[0,30], decay:[0,30], sustain:[0,1], lfoRate:[.02,20], lfoVolume:[0,1], lfoPan:[-1,1],
  polyphony:[0,64,true], cut:[0,99,true], cutBy:[0,99,true],
}
for(const [key,[lo,hi]] of Object.entries(preRanges))ranges[key]=[lo,hi,true]
const switches=new Set<string>(['oneShot','lfoSync',...preSwitches])

export function isSamplerSettings(value:unknown):value is SamplerSettings {
  if(!value || typeof value!=='object' || Array.isArray(value))return false
  for(const [key,v] of Object.entries(value)) {
    if(key==='mode'){if(v!=='stretch'&&v!=='resample')return false}
    else if(switches.has(key)){if(typeof v!=='boolean')return false}
    else if(key==='lfoWave'){
      if(!['sine','square','triangle','sawtooth'].includes(v))return false
    } else {
      if(!Object.hasOwn(ranges,key))return false
      if(v===undefined)continue
      const [min,max,integer]=ranges[key]!
      if(!Number.isFinite(v)||v<min||v>max||(integer&&!Number.isInteger(v)))return false
    }
  }
  return true
}

export function cloneSampler(s?:SamplerSettings) {return s&&{...s}}

export function sampleSeconds(c:Channel) {
  return (c.duration??0)*((c.sampleEnd??1)-(c.sampleStart??0))
}

// Old Orion channels infer one-shots from short notes. Explicit FL Sampler
// settings apply equally to step hits and ordinary piano-roll notes. Loops,
// the channel gate and enabled volume envelopes still need their key-up.
export function sampleTrigger(c:Channel,short:boolean,forcedGate=false) {
  if(forcedGate)return false
  if(c.voice!=='sample'||c.audioClip||c.font||c.drum||c.slices||c.granular||c.traveller)return short
  if(c.loopSample||c.modulation?.[18]||c.sampler?.sustain!==undefined)return false
  return c.sampler?.oneShot??short
}

// A step has no explicit key-up. Its volume envelope may sustain until
// the source ends or transport stops. Do not stretch timed piano notes,
// loop points, generated multisamples or Playlist audio regions.
export function heldSampleStep(c:Channel) {
  return c.voice==='sample'&&!!c.sample&&!c.audioClip&&!c.loopSample&&!c.sampler?.preLoop&&
    !c.font&&!c.drum&&!c.slices&&!c.granular&&!c.traveller&&!!(c.modulation?.[18]||c.sampler?.sustain!==undefined)
}

export function sampleTempo(s:SamplerSettings|undefined,duration:number) {
  return s?.beats&&duration>0?60*s.beats/duration:s?.sourceBpm
}

export function lengthFactor(s:SamplerSettings|undefined,bpm:number,duration=0) {
  return (s?.time??1)*((sampleTempo(s,duration)??bpm)/bpm)
}

// Stretch once at the channel's pitch. Subsequent piano keys transpose the
// prepared sample relative to its root without allocating a copy per key.
export function sampleRates(c:Channel,pitch:number,bpm:number) {
  const s=c.sampler
  const key=2**((pitch-(s?.root??60))/12)
  const tune=2**(clamp(c.tune+(s?.fine??0)/100,-120,120)/12)
  const length=lengthFactor(s,bpm,sampleSeconds(c))
  return s?.mode==='stretch'
    ? {stretch:length*tune,rate:key*tune}
    : {stretch:1,rate:key*tune/length}
}

export function lfoHz(s:SamplerSettings,bpm:number) {
  return (s.lfoRate??2)*(s.lfoSync?bpm/60:1)
}

export function lfoAt(wave:SamplerSettings['lfoWave'],phase:number) {
  if(wave==='square')return phase<.5?1:-1
  if(wave==='sawtooth')return phase<.5?2*phase:2*phase-2
  if(wave==='triangle')return 2/Math.PI*Math.asin(Math.sin(phase*2*Math.PI))
  return Math.sin(phase*2*Math.PI)
}

export function envelope(c:Channel) {
  const attack=Math.max(.0001,c.attack)
  const hold=attack+(c.sampler?.hold??0)
  const decay=hold+(c.sampler?.decay??.25)
  const sustain=c.sampler?.sustain??1
  const level=(time:number)=>time<attack?time/attack:time<hold?1:time<decay?
    1+(sustain-1)*(time-hold)/(decay-hold):sustain
  return {attack,hold,decay,sustain,level}
}
