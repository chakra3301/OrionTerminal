import { useEffect, useRef, useState } from 'react'
import { audioSeconds } from './editorsAudio'
import { sourceLength } from './editorsSources'
import type { Item } from './editorsTimeline'
import type { Channel, Clip, Pattern } from './model'
import type { TempoMap } from './tempo'
import { loadWave } from './waveAudio'
import type { Wave } from './waveData'

// One stereo residual minimum per eight frames. A minute at 44.1 kHz
// needs 646 KiB, and the original PCM is released after analysis.
export function crossingIndex({left,right,rate}:Wave){
  const n=left.length
  const best=new Uint16Array(Math.ceil(n/8)).fill(0xffff)
  for(let i=1;i<n;i++){
    const a=left[i-1]!,b=left[i]!,c=right[i-1]!,d=right[i]!
    if((a===b||a*b>0)&&(c===d||c*d>0))continue
    const residual=Math.min(8190,Math.round((Math.abs(b)+Math.abs(d))*4095))
    const code=residual*8+i%8
    if(code<best[i>>3]!)best[i>>3]=code
  }
  const radius=Math.ceil(rate*.004)
  function nearest(fraction:number){
    const frame=fraction*n
    let low=Infinity,result=fraction
    for(let i=Math.max(0,Math.floor((frame-radius)/8));i<best.length&&i*8<=frame+radius;i++){
      const code=best[i]!
      if(code===65535)continue
      const at=i*8+(code&7)
      const distance=Math.abs(at-frame)
      const score=(code>>3)/4095+distance/radius*.2
      if(distance<=radius&&score<low){low=score;result=at/n}
    }
    return result
  }
  return {bytes:best.byteLength,nearest}
}
export type CrossingIndex=ReturnType<typeof crossingIndex>
export function matchZero(index:CrossingIndex,a:Pattern,c:Channel,clip:Clip,clock:TempoMap,bpm:number,step:number){
  const period=sourceLength(a,true)
  const start=clip.start-(clip.offset??0)%period
  const cycle=(step-start)/period
  // A splice at an exact trigger boundary is already time-aligned.
  if(Math.abs(cycle-Math.round(cycle))<1e-9)return step
  const note=a.notes[0]!
  const onset=start+Math.floor(cycle)*period+note.start
  if(step<=onset||step>=onset+note.length)return step
  const duration=audioSeconds(c,note.pitch,c.sampler?.mode==='stretch'?bpm:clock.bpm(Math.max(clip.start,onset)))
  if(!(duration>0))return step
  const time=clock.time(onset)
  const phase=(clock.time(step)-time)/duration
  if(phase>=1&&!c.loopSample)return step
  const skip=c.sampler?.preOffset??0
  const low=c.sampleStart??0,high=c.sampleEnd??1
  const position=skip+(phase%1)*(1-skip)
  const fraction=low+(high-low)*(c.reverse?1-position:position)
  const target=index.nearest(fraction)
  if(fraction===target)return step
  const relative=(c.reverse?high-target:target-low)/(high-low)
  if(relative<skip||relative>=1)return step
  const aligned=clock.step(time+duration*(Math.floor(phase)+(relative-skip)/(1-skip)))
  return aligned<=onset||aligned>=onset+note.length||aligned>1e6?step:aligned
}

type Row={sample:Channel['sample'];index?:CrossingIndex}
export function useZeroCrossings(audio:Map<string,Channel>,patterns:Map<string,Pattern>,bpm:number,clock:TempoMap,
  message:(title:string,description:string)=>void){
  const [enabled,enable]=useState(false)
  const [loading,pending]=useState(false)
  const prepared=useRef(new Map<string,Row>())
  const waiting=useRef(new Map<string,Channel>())
  const active=useRef(false)
  const mounted=useRef(false)
  useEffect(()=>{mounted.current=true;return ()=>{mounted.current=false}},[])
  useEffect(()=>{
    const list=waiting.current
    const available=prepared.current
    list.clear()
    if(!enabled){available.clear();pending(false);return}
    const channels=new Map(Array.from(audio.values(),c=>[c.id,c]))
    for(const [id,entry] of available)if(channels.get(id)?.sample!==entry.sample||!channels.has(id))available.delete(id)
    for(const [id,c] of channels)if(!available.has(id))list.set(id,c)
    async function prepare(){
      let missing=0
      active.current=true
      pending(true)
      try{
        while(list.size&&mounted.current){
          const c=list.values().next().value!
          let index:CrossingIndex|undefined
          const occupied=Array.from(available.values()).reduce((n,v)=>n+(v.index?.bytes??0),0)
          if(c.sample&&c.duration&&occupied+c.duration*11025<=64*1024*1024&&!c.font&&!c.drum){
            try{
              const wave=await loadWave(c)
              if(list.get(c.id)?.sample===c.sample&&mounted.current)index=crossingIndex(wave)
            }catch{/* Offline and unsupported files continue to use grid snapping. */}
          }
          if(list.get(c.id)?.sample!==c.sample||!mounted.current)continue
          if(!index)missing++
          available.set(c.id,{sample:c.sample,index})
          list.delete(c.id)
        }
      } finally {
        active.current=false
        if(mounted.current){
          pending(false)
          if(missing&&available.size)message('Zero crossing edits',missing+' unavailable or oversized source(s) will use normal grid snapping.')
        }
      }
    }
    if(!active.current&&list.size)void prepare()
  },[audio,enabled])
  function align(item:Item,step:number){
    if(!('pattern' in item))return step
    const source=audio.get(item.pattern),a=patterns.get(item.pattern)
    if(!a||!source)return step
    const entry=prepared.current.get(source.id)
    return !entry?.index||entry.sample!==source.sample?step:matchZero(entry.index,a,source,item,clock,bpm,step)
  }
  return {enabled,loading,toggle:()=>enable(!enabled),align:enabled?align:undefined}
}
