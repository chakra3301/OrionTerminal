import { canRoute } from './audioRouting'
import { linkAudioTrack, unusedInsert } from './editorsLinks'
import { embeddedBytes, placeAudio, type Sample } from './media'
import { makeInsert, uid, type Project } from './model'
import { cloneProject } from './project'

// Reserve a contiguous block. Never reuse a muted, hidden or empty but
// deliberately configured track, including a lane holding only automation.
function findRows(p:Project,after:number,count:number) {
  const used=new Set(p.mutedTracks)
  for(const clip of p.clips)used.add(clip.track)
  for(const lane of p.automation)for(const clip of lane.clips??[])used.add(clip.track)
  for(let i=0;i<500;i++)if(p.tracks?.[i])used.add(i)
  for(let i=0;i<500;i++){
    const start=(after+1+i)%500
    if(start+count>500)continue
    let n=0
    while(n<count&&!used.has(start+n))n++
    if(n===count)return start
  }
  throw new Error('There are no '+count+' adjacent empty Playlist tracks.')
}

export function splitPlacement(p:Project,samples:Sample[],step:number,origin?:{channel:string;clip:string;mute:boolean}) {
  const count=samples.length
  if(!count||count>16)throw new Error('Choose at least one stem and up to 16.')
  if(p.channels.length+count>512||p.patterns.length+count>1024||
    p.patterns.reduce((n,a)=>n+a.notes.length,count)>250000||
    p.automation.reduce((n,l)=>n+(l.clips?.length??0),p.clips.length+count)>100000)
    throw new Error('The stems would exceed the project limits.')
  if(samples.reduce((n,f)=>n+f.sample.length,embeddedBytes(p.channels))>=235*1024*1024)
    throw new Error('These stems are too large for a portable project. Try a shorter selection.')
  const d=cloneProject(p)
  const clip=origin&&d.clips.find(c=>c.id===origin.clip)
  const pattern=clip&&d.patterns.find(a=>a.id===clip.pattern)
  const source=origin&&d.channels.find(c=>c.id===origin.channel)
  const note=pattern?.notes[0]
  if(origin&&(!clip||!source?.audioClip||!pattern||pattern.notes.length!==1||note?.channel!==source.id))
    throw new Error('The original audio clip is unavailable. Reopen it from the Playlist.')
  const first=findRows(d,clip?.track??d.clips.reduce((i,c)=>Math.max(i,c.track),-1),count)
  let selected:{id:string;pattern:string}|undefined
  for(const [i,file] of samples.entries()){
    const track=first+i
    const free=unusedInsert(d)
    const c=placeAudio(d,file,{step:clip?.start??step,track})
    const a=d.patterns.at(-1)!
    const next=d.clips.at(-1)!
    if(clip&&source&&pattern&&note){
      // Normalize the original mix once before separation. Normalizing
      // individual stems independently would change their relative levels.
      Object.assign(c,{
        volume:source.volume,pan:source.pan,multiplier:source.multiplier,tune:source.tune,bend:source.bend,
        bendRange:source.bendRange,ignoreMasterPitch:source.ignoreMasterPitch,cutoff:source.cutoff,
        sampleStart:source.sampleStart,sampleEnd:source.sampleEnd,reverse:source.reverse,loopSample:source.loopSample,
        attack:source.attack,release:source.release,normalize:false,sampler:source.sampler&&{...source.sampler},
      })
      a.length=pattern.length
      a.notes=[{...note,channel:c.id,id:uid()}]
      Object.assign(next,{start:clip.start,length:clip.length,offset:clip.offset,gain:clip.gain,fadeIn:clip.fadeIn,
        fadeOut:clip.fadeOut,fadeInCurve:clip.fadeInCurve,fadeOutCurve:clip.fadeOutCurve})
    }
    if(free){
      while(d.inserts.length<=free)d.inserts.push(makeInsert(d.inserts.length))
      const bus=d.inserts[free]!
      if(source?.insert&&canRoute(d.inserts,free,source.insert))bus.route=source.insert
      linkAudioTrack(d,track,free,c.id)
    }else c.insert=source?.insert??0
    selected??={id:c.id,pattern:a.id}
  }
  if(clip&&origin?.mute)clip.muted=true
  return {project:d,selected:selected!,first}
}
