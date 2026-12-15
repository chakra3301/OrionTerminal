import { dbGain, gainDb, maxClipGain } from './clipGain'
import { clamp, type Channel, type Clip, type Pattern, type Project } from './model'
import type { TempoMap } from './tempo'
import type { Wave } from './waveData'
import { audioSeconds } from './editorsAudio'
import { sourceLength } from './editorsSources'
import { clipLevel, type ClipParameter } from './editorsTimeline'

export type Fade='fadeIn'|'fadeOut'
const sign=(key:Fade)=>key==='fadeIn'?1:-1
const edge=(c:Clip,key:Fade)=>key==='fadeIn'?c.start:c.start+c.length
export function fadeMs(c:Clip,key:Fade,clock:TempoMap,value=c[key]??0){
  const at=edge(c,key),direction=sign(key)
  return direction*(clock.time(at+direction*value)-clock.time(at))*1000
}
export function fadeSteps(c:Clip,key:Fade,clock:TempoMap,ms:number){
  const at=edge(c,key),direction=sign(key)
  return clipLevel(c,key,direction*(clock.step(clock.time(at)+direction*ms/1000)-at))
}

export function setClipValue(clip:Clip,key:ClipParameter,value:number){
  clip[key]=clipLevel(clip,key,value)
  if(key==='fadeIn')delete clip.autoIn
  if(key==='fadeOut')delete clip.autoOut
}

export function clipTargets(project:Project,selected:Set<string>,audio:Map<string,unknown>,anchor:Clip){
  if(selected.size<=1||!selected.has(anchor.id))return new Map([[anchor.id,anchor]])
  const rows=new Map<string,Clip>()
  const sound=audio.has(anchor.pattern)
  for(const c of project.clips)if(selected.has(c.id)&&audio.has(c.pattern)===sound)rows.set(c.id,c)
  return rows
}

// Compute every tick from the immutable grab point. This preserves relative
// gains even after dragging past a limit and then reversing the gesture.
export function dragLevels(rows:Map<string,Clip>,anchor:Clip,key:ClipParameter,value:number,clock:TempoMap) {
  const difference=key==='gain'?gainDb(value)-Math.max(-96,gainDb(anchor.gain??1)):
    fadeMs(anchor,key,clock,value)-fadeMs(anchor,key,clock)
  return (d:Project)=>{
    for(const clip of d.clips){
      const source=rows.get(clip.id)
      if(!source)continue
      const amount=source.id===anchor.id?value:key==='gain'?dbGain(gainDb(source.gain??1)+difference):
        fadeSteps(source,key,clock,fadeMs(source,key,clock)+difference)
      setClipValue(clip,key,amount)
    }
  }
}

// Cache peak queries for a decoded source. A 96 MiB stereo file needs less
// than 400 KiB for the range maximum tree, independent of clip count.
export function sourcePeaks(wave:Wave,c:Channel){
  const {left,right}=wave,n=left.length,block=512
  const size=2**Math.ceil(Math.log2(Math.max(1,n/block)))
  const maxima=new Float32Array(size*2)
  function scan(first:number,last:number){
    let peak=0
    for(let i=first;i<last;i++)peak=Math.max(peak,Math.abs(left[i]!),Math.abs(right[i]!))
    return peak
  }
  for(let i=0;i*block<n;i++)maxima[size+i]=scan(i*block,Math.min(n,(i+1)*block))
  for(let i=size-1;i>0;i--)maxima[i]=Math.max(maxima[i*2]!,maxima[i*2+1]!)
  function peak(first:number,last:number){
    if(first>=last)return 0
    let i=Math.ceil(first/block),j=Math.floor(last/block)
    if(i>=j)return scan(first,last)
    let value=Math.max(scan(first,i*block),scan(j*block,last))
    for(i+=size,j+=size;i<j;i>>=1,j>>=1){
      if(i&1)value=Math.max(value,maxima[i++]!)
      if(j&1)value=Math.max(value,maxima[--j]!)
    }
    return value
  }
  const low=clamp(Math.round((c.sampleStart??0)*n),0,n-1)
  const high=clamp(Math.round((c.sampleEnd??1)*n),low+1,n)
  const original=peak(low,high)
  const scale=c.normalize&&original>1e-6?1/original:1
  const skip=clamp(Math.round((high-low)*(c.sampler?.preOffset??0)),0,high-low-1)
  const frame=(t:number)=>Math.round(skip+(high-low-skip)*t)
  return (from:number,to:number)=>{
    const a=frame(clamp(from,0,1)),b=frame(clamp(to,0,1))
    return scale*(c.reverse?peak(high-b,high-a):peak(low+a,low+b))
  }
}

// Analyze only material exposed by this occurrence, before the clip's own
// gain and fade envelope. Work in elapsed seconds through tempo changes.
export function placementPeak(peak:ReturnType<typeof sourcePeaks>,a:Pattern,c:Channel,clip:Clip,bpm:number,clock:TempoMap){
  const period=sourceLength(a,true),note=a.notes[0]!
  const end=clip.start+clip.length
  const first=clip.start-(clip.offset??0)%period
  let largest=0
  for(let i=0;first+i*period<end;i++){
    if(i>=2&&!clock.dynamic)break // first partial cycle, then one full cycle
    if(i>=65536)throw Error('Shorten this loop before normalizing it with automated tempo.')
    const base=first+i*period,start=base+note.start
    const finish=Math.min(end,base+period,note.length<=1&&!c.loopSample?Infinity:start+note.length)
    if(finish<=Math.max(start,clip.start))continue
    const time=clock.time(start)
    const seconds=audioSeconds(c,note.pitch,c.sampler?.mode==='stretch'?bpm:clock.bpm(Math.max(clip.start,start)))
    if(!(seconds>0))continue
    const from=(clock.time(Math.max(start,clip.start))-time)/seconds
    const to=(clock.time(finish)-time)/seconds
    if(!c.loopSample)largest=Math.max(largest,peak(from,to))
    else if(Math.floor(from)===Math.floor(to))largest=Math.max(largest,peak(from%1,to%1))
    else if(to-from>=1)return peak(0,1)
    else largest=Math.max(largest,peak(from%1,1),peak(0,to%1))
  }
  return largest
}

export function normalizedLevels(rows:Map<string,Clip>,peaks:Map<string,number>,group:boolean){
  const gains=new Map<string,number>()
  let loudest=0,limit=Infinity
  for(const [id,c] of rows){
    const raw=peaks.get(id)??0
    if(!Number.isFinite(raw)||raw<=1e-6)continue
    if(!group)gains.set(id,Math.min(maxClipGain,1/raw))
    else if(c.gain!==0){
      loudest=Math.max(loudest,raw*(c.gain??1))
      limit=Math.min(limit,maxClipGain/(c.gain??1))
    }
  }
  if(group&&loudest>0){
    const ratio=Math.min(limit,1/loudest)
    for(const [id,c] of rows)if((peaks.get(id)??0)>1e-6)gains.set(id,Math.min(maxClipGain,(c.gain??1)*ratio))
  }
  return gains
}

export async function normalizeClips(project:Project,rows:Map<string,Clip>,audio:Map<string,Channel>,clock:TempoMap,
  group:boolean,signal:AbortSignal,status:(label:string)=>void,load:(c:Channel)=>Promise<Wave>){
  const sources=new Map<Channel,Clip[]>()
  for(const c of rows.values()){
    const channel=audio.get(c.pattern)
    if(!channel?.sample||!channel.duration)throw Error('Relink the selected samples before normalizing.')
    let list=sources.get(channel)
    if(!list)sources.set(channel,list=[])
    list.push(c)
  }
  const peaks=new Map<string,number>()
  const patterns=new Map(project.patterns.map(a=>[a.id,a]))
  let count=0
  for(const [channel,clips] of sources){
    signal.throwIfAborted()
    status('Analyzing '+(++count)+' of '+sources.size+' · '+channel.name)
    const peak=sourcePeaks(await load(channel),channel)
    signal.throwIfAborted()
    let next=performance.now()+15
    for(const c of clips){
      peaks.set(c.id,placementPeak(peak,patterns.get(c.pattern)!,channel,c,project.bpm,clock))
      if(performance.now()>next){
        await new Promise(resolve=>setTimeout(resolve,0))
        signal.throwIfAborted()
        next=performance.now()+15
      }
    }
  }
  const gains=normalizedLevels(rows,peaks,group)
  if(!gains.size)throw Error('The selected audio contains no peak to normalize.')
  return (d:Project)=>{
    for(const c of d.clips)if(gains.has(c.id))c.gain=gains.get(c.id)
  }
}
