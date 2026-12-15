import { clamp, type Channel } from './model'

// Values follow the channel knobs' discrete scales. Keeping the original
// integers lets a time preset survive edits at different project PPQs.
export const functionRanges={
  shift:[0,1024,0],gate:[0,1447,1447],swing:[0,128,128],
  slide:[0,1660,500],low:[0,127,0],high:[0,127,127],
  direction:[0,5,0],range:[1,6,1],chord:[-2,88,-1],time:[0,1447,1024],
  arpGate:[0,96,48],repeat:[1,8,1],
  feedback:[0,25600,0],pan:[-6400,6400,0],pitch:[-1200,1200,0],echoes:[1,10,4],
  delay:[0,3840,144],modX:[-128,128,0],modY:[-128,128,0],
  levelPan:[-6400,6400,0],levelX:[-256,256,0],levelY:[-256,256,0],
  keyMid:[0,131,60],keyPan:[-256,256,0],keyX:[-256,256,0],keyY:[-256,256,0],
  velocityMid:[0,131,100],velocityPan:[-256,256,0],velocityX:[-256,256,0],velocityY:[-256,256,0],
} as const
export const functionFlags={
  mono:false,porta:false,fullPorta:true,truncate:false,arpSlide:false,pingPong:false,fat:false,addRoot:false,
} as const
export type FunctionKey=keyof typeof functionRanges
export type FunctionFlag=keyof typeof functionFlags
export type ChannelFunctions=Partial<Record<FunctionKey,number>&Record<FunctionFlag,boolean>>

export function isChannelFunctions(value:unknown):value is ChannelFunctions {
  if(!value||typeof value!=='object'||Array.isArray(value))return false
  for(const [k,v] of Object.entries(value)){
    if(Object.hasOwn(functionFlags,k)){
      if(typeof v!=='boolean')return false
    }else if(Object.hasOwn(functionRanges,k)){
      const [lo,hi]=functionRanges[k as FunctionKey]
      if(!Number.isInteger(v)||v<lo||v>hi)return false
    }else return false
  }
  const f=value as ChannelFunctions
  return (f.low??0)<=(f.high??127)
}
export const fnValue=(s:ChannelFunctions|undefined,k:FunctionKey)=>s?.[k]??functionRanges[k][2]
export const fnFlag=(s:ChannelFunctions|undefined,k:FunctionFlag)=>s?.[k]??functionFlags[k]

export function cutSelf(channels:Channel[],id:string) {
  const c=channels.find(row=>row.id===id)
  if(!c)return false
  if(c.sampler?.cut&&c.sampler.cutBy===c.sampler.cut){
    c.sampler={...c.sampler,cut:0,cutBy:0}
    return true
  }
  const used=new Set(channels.flatMap(r=>[r.sampler?.cut,r.sampler?.cutBy]))
  for(let cut=1;cut<=99;cut++)if(!used.has(cut)){
    c.sampler={...c.sampler,cut,cutBy:cut}
    return true
  }
  return false
}

// Measured from channel gate, shift and arpeggiator sweeps. All three
// share a nonlinear knob quantized to 48 subdivisions of a sixteenth.
export const knobTicks=(raw:number)=>Math.round(48*(27**(raw/1024)-1)/26)
export const timeKnob=(steps:number)=>clamp(Math.round(1024*Math.log1p(steps*26)/Math.log(27)),0,1660)
export function channelTime(raw:number,beat=4,ppq=960) {
  const ticks=knobTicks(raw)
  return Math.round(ticks*ppq/192)*beat/ppq
}
export function durationText(raw:number,ppq=960) {
  const ticks=Math.round(channelTime(raw,4,ppq)*ppq/4)
  const unit=Math.max(1,Math.round(ppq/4))
  return Math.floor(ticks/unit)+':'+String(ticks%unit).padStart(2,'0')
}
export function keyAllowed(c:Channel,key:number) {
  return key>=(c.misc?.low??0)&&key<=(c.misc?.high??127)
}

// Multi-samplers split transposition between choosing a zone and tuning
// its sample. The mixer supplies master pitch continuously, so compensate
// the integer part we already used for key selection at note-on.
export function sampleKey(c:Channel,key:number,master=0) {
  const offset=60-(c.sampler?.root??60)
  const fine=(c.sampler?.fine??0)/100
  if(!c.misc?.addRoot)return {key,tune:offset+fine}
  const global=c.ignoreMasterPitch?0:Math.round(master)
  return {key:key+offset+global,tune:fine-global}
}
