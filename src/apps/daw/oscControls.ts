import { audioExt } from './audioTypes'
import type { Channel } from './model'
import { cloneOsc3, defaultOsc3, waveNames, type Osc3Settings } from './synth'

export type OscTarget=`osc${number}`
export const oscKey=(n:number):OscTarget=>`osc${n}`
export const oscIndex=(key:OscTarget)=>Number(key.slice(3))

type Dial={name:string;min:number;max:number;reset:number}
const controls=new Map<number,Dial>()
const dial=(id:number,name:string,min:number,max:number,reset=0)=>controls.set(id,{name,min,max,reset})

for(let i=0;i<3;i++){
  const tag=7*i
  const title='Oscillator '+(i+1)+' '
  dial(tag,title+'pan',-64,64)
  dial(tag+1,title+'waveform',0,6)
  dial(tag+2,title+'coarse',-24,24,-24+12*i)
  dial(tag+3,title+'fine',-100,100)
  dial(tag+4,title+'stereo phase',-64,64)
  dial(tag+5,title+'stereo detune',-50,50)
  if(i<2)dial(tag+6,'Oscillator '+(i+2)+' mix',0,128,i?32:64)
}
dial(20,'Random phase',0,64)

export const modGroups=['Pan','Volume','Mod X','Mod Y','Pitch'] as const
export const modFilters=['Fast LP','LP','BP','HP','BS','LPx2','SVF LP','SVF LPx2'] as const
export const modTag=(group:number,field:number)=>23+17*group+field
export const modAt=(group:number,field:number)=>17*group+field
const names=['Options','Envelope','Delay','Attack','Hold','Decay','Sustain','Release','Amount',
  'LFO delay','LFO attack','LFO amount','LFO speed','LFO shape','Attack tension','Decay tension','Release tension']

// Five records in the same order as the instrument envelope tabs. Pitch
// depths are cents. All other amounts are signed fractions of 128.
export function initialRow(group:number){
  return [group===1?4:0,0,100,20000,20000,30000,50,20000,0,100,20000,0,32950,0,0,0,group===1?-101:0]
}
export const initialModulation=()=>[...modGroups.flatMap((_,i)=>initialRow(i)),0,0,256,0,0,0]
for(let group=0;group<5;group++){
  const row=initialRow(group)
  for(let field=1;field<=16;field++){
    if(!group&&(field<9||field>13)||field===8&&group===1)continue
    const depth=group===4?2400:128
    const [a,b]=field===1?[0,1]:field===6?[0,128]:field===8||field===11?[-depth,depth]:
      field===13?[0,2]:field>=14?[-128,128]:[field===12?200:100,65536]
    dial(modTag(group,field),modGroups[group]+' · '+names[field],a!,b!,row[field])
  }
}
dial(110,'Mod X · Filter cutoff',0,256,256)
dial(111,'Mod Y · Resonance',0,256)
dial(113,'Filter type',0,7)

export const oscDials=controls as ReadonlyMap<number,Dial>
export const isOscTarget=(key:string):key is OscTarget=>/^osc(0|[1-9]\d{0,2})$/.test(key)&&controls.has(Number(key.slice(3)))
export function hasModPanel(c:Channel){
  return c.voice==='osc3'||(c.voice==='sample'||!!c.source&&audioExt.test(c.source))&&!c.slices&&!c.granular&&!c.traveller&&!c.drum&&!c.font&&!c.audioClip
}
export function oscAvailable(c:Channel,k:OscTarget){
  return c.voice==='osc3'||(oscIndex(k)>20&&hasModPanel(c))
}

export function oscMix(s:Osc3Settings){
  const [a,b,c]=s.oscillators.map(o=>o.level) as [number,number,number]
  return [a+b?b/(a+b):s.hiddenMix??0,s.am?c:a+b+c?c/(a+b+c):0] as const
}
export function mixOscillators(s:Osc3Settings,mix2:number,mix3:number){
  const remaining=s.am?1:1-mix3
  s.oscillators[0]!.level=(1-mix2)*remaining
  s.oscillators[1]!.level=mix2*remaining
  s.oscillators[2]!.level=mix3
  if(remaining===0&&mix2)s.hiddenMix=mix2
  else delete s.hiddenMix
}
export function oscRaw(s:Osc3Settings,n:number){
  if(n===20)return s.phaseRandom*64
  if(n===6||n===13)return oscMix(s)[n===6?0:1]*128
  const osc=s.oscillators[Math.floor(n/7)]!
  switch(n%7){
    case 0:return osc.pan*64
    case 1:return waveNames.indexOf(osc.wave)
    case 2:return osc.coarse
    case 3:return osc.fine
    case 4:return osc.phase*64/180
    default:return osc.detune
  }
}

export function oscTime(value:number){
  return value<=100?0:.064*Math.expm1(Math.log(1001)*value/65536)
}
export function oscTimeValue(seconds:number){
  return Math.min(65536,Math.max(100,Math.round(65536*Math.log1p(seconds/.064)/Math.log(1001))))
}
export const oscTimeScale=(flags:number,bpm:number,mask=1)=>flags&mask?120/Math.max(10,bpm):1

// Older projects store ADSR on the channel. Keep those values when the
// first modulation control is added. A disabled envelope still has dials.
export function modFor(c:Channel){
  if(c.modulation)return c.modulation
  const state=initialModulation(),s=c.sampler
  if(s?.sustain!==undefined||s?.hold||s?.decay!==undefined||c.voice==='osc3'&&(c.attack!==0||c.release!==.01)){
    state.splice(18,7,-1,100,oscTimeValue(c.attack),oscTimeValue(s?.hold??0),
      oscTimeValue(s?.decay??.25),Math.round(128*(s?.sustain??1)),oscTimeValue(c.release))
    state[33]=0
  }
  return state
}

export function mirrorVolume(c:Channel,bpm:number){
  const state=c.modulation
  if(!state)return
  if(!state[18]){
    c.attack=0
    c.release=c.voice==='osc3'?.01:.006
    if(c.sampler){
      delete c.sampler.hold
      delete c.sampler.decay
      delete c.sampler.sustain
    }
    return
  }
  const scale=oscTimeScale(state[17]!,bpm)
  const seconds=(at:number)=>Math.min(30,scale*oscTime(state[at]!))
  c.attack=seconds(20)
  c.release=seconds(24)
  c.sampler={...c.sampler,hold:seconds(21),decay:seconds(22),sustain:Math.min(1,Math.max(0,state[23]!/128))}
}

export function readOscDial(ch:Channel,n:number,reset=false){
  const spec=controls.get(n)!
  if(reset)return spec.reset
  if(n<=20)return oscRaw(ch.osc3??defaultOsc3,n)
  const value=modFor(ch)[n-23]!
  return n<108&&(n-23)%17===1?Number(!!value):value
}
export const oscUnit=(n:number,value:number)=>{
  const {min,max}=controls.get(n)!
  return Math.max(0,Math.min(1,(value-min)/(max-min)))
}
export const oscValue=(n:number,x:number)=>{
  const {min,max}=controls.get(n)!
  return Math.round(min+Math.max(0,Math.min(1,x))*(max-min))
}
export const oscPosition=(ch:Channel,key:OscTarget,reset=false)=>oscUnit(oscIndex(key),readOscDial(ch,oscIndex(key),reset))

export function setOscDial(c:Channel,key:OscTarget,x:number,bpm=120){
  if(!oscAvailable(c,key))return
  const n=oscIndex(key),raw=oscValue(n,x)
  if(n>20){
    const state=c.modulation??=modFor(c)
    state[n-23]=n<108&&(n-23)%17===1?-raw:raw
    if(n>=41&&n<=47)mirrorVolume(c,bpm)
    return
  }
  const s=c.osc3??=cloneOsc3(defaultOsc3)
  if(n===20){s.phaseRandom=raw/64;return}
  if(n===6||n===13){
    const [a,b]=oscMix(s)
    mixOscillators(s,n===6?raw/128:a,n===13?raw/128:b)
    return
  }
  const o=s.oscillators[Math.floor(n/7)]!
  switch(n%7){
    case 0:o.pan=raw/64;break
    case 1:o.wave=waveNames[raw]!;break
    case 2:o.coarse=raw;break
    case 3:o.fine=raw;break
    case 4:o.phase=raw*180/64;break
    case 5:o.detune=raw;break
  }
}

export function validModulation(value:unknown):value is number[]{
  if(!Array.isArray(value)||value.length!==91)return false
  for(let i=0;i<91;i++){
    const v=value[i],d=controls.get(i+23)
    if(!Number.isInteger(v)||Math.abs(v)>65536)return false
    if(i<85&&i%17===1){if(Math.abs(v)>1)return false}
    else if(d&&(v<d.min||v>d.max))return false
  }
  return true
}
