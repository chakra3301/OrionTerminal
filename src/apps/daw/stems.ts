import { compileScore, visitWindow, type TimeRange } from './audioPlan'
import { slotProject } from './fxSwitch'
import { effectReturns } from './mixerReturns'
import { performanceProject } from './patternEvents'
import { sendAudibility, channelGates, triggerEnabled } from './mixerPlayback'
import { routingPlan } from './audioRouting'
import { layerSolo } from './routingLayers'
import { nativeFxEnabled, nativeReturns } from './unitNative'
import type { Mode, Project } from './model'

// Identify actual voices after layer splits and the playlist's cut/mute
// decisions. Never export a detector-only destination as a silent bus.
export function mixerTracks(p:Project,mode:Mode,pattern:string,range?:TimeRange) {
  const score=compileScore(p,mode,pattern,range)
  const solo=layerSolo(p)
  const sources=new Set<number>()
  const playback=slotProject(performanceProject(p,mode,pattern),mode)
  const gates=channelGates(playback,mode)
  visitWindow(score,score.span.start,score.span.end,true,(channel,_note,step,elapsed)=>{
    if(channel.voice!=='midiout'&&triggerEnabled(gates,channel,elapsed?score.clock.step(score.clock.time(step)-elapsed):step)&&(!solo.size||solo.has(channel.id))){
      sources.add(channel.insert)
      for(const output of nativeReturns(channel))if(p.inserts[output.insert])sources.add(output.insert)
    }
  })
  const routes=routingPlan(p.inserts,[...sources])
  const heard=sendAudibility(playback,mode,score.span,routes.blocked)
  const audible=(i:number)=>routes.audible.has(i)&&!p.inserts[i]!.muted
  const tracks=new Set([...sources].filter(i=>routes.inputs.has(i)&&audible(i)))
  for(const index of tracks) {
    const row=playback.inserts[index]!
    for(const edge of routes.edges[index]!)if(heard(index,edge)&&audible(edge.insert))tracks.add(edge.insert)
    for(const fx of row.effects){
      if(!fx||fx.native&&!nativeFxEnabled(fx.native))continue
      for(const {insert} of effectReturns(row,fx,index))if(audible(insert))tracks.add(insert)
    }
  }
  return [...tracks].sort((a,b)=>a-b)
}

export function stemName(p:Project,index:number,format:string) {
  const name=p.inserts[index]!.name.replace(/[^\p{L}\p{N}_. -]/gu,'_').trim()
  const prefix=String(index).padStart(3,'0')
  return prefix+' '+(Array.from(name).slice(0,60).join('')||'Insert')+'.'+format
}

export function stemBatchSize(frames:number) {
  // Bound each multichannel buffer independently of the archive size.
  return Math.max(1,Math.min(8,Math.floor(128*1024*1024/(frames*8))))
}
