import { renderMix } from './audio'
import type { RenderTap } from './audioMixer'
import type { MixerControls } from './MixerLevel'
import type { Effect, InternalLink } from './model'
import type { Wave } from './waveData'
import { encodeMovie } from './videoEncoder'
import { movieRate } from './videoFile'
import { visualDimensions, visualOf } from './visualizer'
import { visualTimeline } from './visualTimeline'
import { VisualFiles } from './visualMedia'
import { VisualMeter, type VisualSignal } from './visualSound'
import { VisualRender } from './visualRender'
import { compileScore } from './audioPlan'
import { performanceProject } from './patternEvents'

type Timeline=NonNullable<MixerControls['timeline']>
const controllerId=(l:InternalLink)=>JSON.stringify([l.channel,l.source,l.slot,l.output])
function renderTaps(inputs:Set<number>,links:InternalLink[],insert:number,slot:number){
  const taps:RenderTap[]=[0]
  const indices=new Map<number,number>()
  const channels=new Map<string,number>()
  for(const i of inputs){
    indices.set(i,taps.length*2)
    taps.push(i===0?{insert,slot}:i)
  }
  let current:InternalLink[]=[]
  for(const link of links){
    const key=controllerId(link)
    if(channels.has(key))continue
    if(!current.length||current.length===2){current=[];taps.push({signals:current})}
    channels.set(key,(taps.length-1)*2+current.length)
    current.push(link)
  }
  if(taps.length>8)throw Error('Use fewer mixer inputs or controllers for this video export. Seven stereo pairs are available.')
  return {taps,indices,channels}
}

export async function renderVideo(fx:Effect,insert:number,slot:number,timeline:Timeline,mbps:number,
  signal:AbortSignal,progress:(label:string,n:number)=>void){
  const {source,mode,pattern,range}=timeline
  const patch=visualOf(fx)
  const {width,height}=visualDimensions(patch)
  const plan=visualTimeline(fx,insert,slot,source,mode,pattern)
  const clock=compileScore(performanceProject(source,mode,pattern),mode,pattern,range)
  const first=clock.clock.time(clock.span.start)
  const {taps,indices,channels}=renderTaps(plan.inputs,plan.links,insert,slot)
  const canvas=document.createElement('canvas')
  canvas.width=width
  canvas.height=height
  const display=new VisualRender()
  const files=new VisualFiles()
  try{
    signal.throwIfAborted()
    await files.sync(patch)
    progress('Mixing',0)
    const sound=await renderMix(source,mode,pattern,false,range,movieRate,signal,n=>progress('Mixing',n*.26),taps)
    const data=Array.from({length:sound.numberOfChannels},(_,i)=>sound.getChannelData(i))
    const wave=(i:number):Wave=>({left:data[i]!,right:data[i+1]!,rate:movieRate})
    const signals=new Map<number,VisualSignal>()
    const meters=Array.from(indices,([i,index])=>({i,data:wave(index),meter:new VisualMeter()}))
    async function draw(seconds:number){
      const time=first+seconds
      const center=Math.round(seconds*movieRate)
      for(const t of meters)signals.set(t.i,t.meter.read(t.data,center,seconds))
      const frame=plan.sample(time,link=>{
        const index=channels.get(controllerId(link))
        const n=index!==undefined?data[index]?.[center]:undefined
        return n!==undefined&&n>=0?n:undefined
      },signals)
      display.draw(canvas,frame,signals,await files.frame(patch,time))
      return canvas
    }
    return await encodeMovie({width,height,fps:patch.fps,bitrate:Math.round(mbps*1000000),signal},wave(0),draw,
      n=>progress('Encoding',.26+n*.74))
  }finally{
    files.destroy()
    display.destroy()
    canvas.width=canvas.height=0
  }
}
