import { cloneSlices, sliceCues, waveRate, type SliceCues, type SlicePatch, type SliceRegion } from './formatsSlices'
import { clamp, uid, type Channel, type Note, type Project } from './model'
import { resizePattern } from './project'
import { zeroCrossing, type Span, type Wave } from './waveData'
import { onsetCuts } from './waveSlices'

const midi=128
export const sliceLabel=(region:SliceRegion,index:number)=>region.name||'Slice '+(index+1)
export const framesIn=(duration:number,p:SlicePatch)=>clamp(Math.round(duration*p.rate),1,0xffffffff)
export const cueEnd=(patch:SlicePatch,index:number,total:number)=>Math.min(total,patch.regions[index+1]?.start??total)
export function decodedRange(patch:SlicePatch,index:number,total:number,wave:Wave):Span {
  const frames=wave.left.length
  const start=clamp(Math.round((patch.regions[index]?.start??0)*frames/total),0,frames-1)
  return [start,clamp(Math.round(cueEnd(patch,index,total)*frames/total),start+1,frames)]
}
export function loopBeats(duration:number,bpm:number) {
  const exact=duration*bpm/60
  // Prefer whole bars near the project tempo, allowing triplets and odd loops.
  const beats=exact>=3.6&&Math.abs(Math.round(exact/4)*4-exact)<exact*.14?Math.round(exact/4)*4:
    exact>=1?Math.round(exact):Math.max(.125,Math.round(exact*8)/8)
  return clamp(beats,.125,999)
}
export function setBeats(p:SlicePatch,duration:number,beats:number) {
  p.beats=clamp(beats,.125,999)
  p.bpm=clamp(60*p.beats/duration,10,999)
}
export function assignKeys(p:SlicePatch,first:number) {
  p.firstKey=clamp(Math.round(first),0,127)
  for(let i=0;i<p.regions.length;i++)p.regions[i]!.key=p.firstKey+i
}

export function remapKey(p:SlicePatch,index:number,key:number) {
  const r=p.regions[index]
  if(!r||!Number.isInteger(key)||key<0||key>=midi)return
  const prior=p.regions.find(other=>other.key===key)
  if(prior)prior.key=r.key
  r.key=key
}

function resetMarkers(p:SlicePatch,starts:number[],total:number) {
  const unique=[...new Set(starts.map(Math.round).filter(x=>x>=0&&x<total))].sort((a,b)=>a-b)
  if(unique.length>midi)throw new Error('Only 128 slices can be triggered by MIDI notes. Use fewer divisions.')
  p.regions=unique.map(start=>({start,key:0,name:'',reverse:false}))
  assignKeys(p,Math.min(p.firstKey,midi-p.regions.length))
}

export function sliceByGrid(p:SlicePatch,total:number,divisions:number) {
  const count=clamp(Math.ceil(divisions-1e-7),1,total)
  if(count>midi)throw new Error('Only 128 slices can be triggered by MIDI notes. Use fewer divisions.')
  resetMarkers(p,Array.from({length:count},(_,i)=>i*total/Math.max(1,divisions)),total)
}
export function detectSlices(p:SlicePatch,total:number,wave:Wave,sensitivity:number) {
  const cuts=onsetCuts(wave,sensitivity,midi-1)
  resetMarkers(p,[0,...cuts.map(pos=>pos*total/wave.left.length)],total)
}
export function alignSlice(frame:number,total:number,wave:Wave) {
  return Math.round(zeroCrossing(wave,Math.round(frame*wave.left.length/total))*total/wave.left.length)
}
export function moveMarker(p:SlicePatch,index:number,frame:number,total:number) {
  const low=(p.regions[index-1]?.start??-1)+1
  const high=cueEnd(p,index,total)-1
  if(low<=high&&p.regions[index])p.regions[index]!.start=clamp(Math.round(frame),low,high)
}

export function findSlice(p:SlicePatch,frame:number) {
  let lo=-1,hi=p.regions.length
  while(hi-lo>1) {
    const mid=(lo+hi)>>>1
    if(p.regions[mid]!.start<=frame)lo=mid
    else hi=mid
  }
  return lo
}
export function addMarker(p:SlicePatch,frame:number,total:number) {
  const start=clamp(Math.round(frame),0,total-1)
  const index=findSlice(p,start)
  if(p.regions[index]?.start===start)return index
  if(p.regions.length>=midi)return -1
  const ordered=p.regions.every((r,i)=>r.key===p.firstKey+i)
  const used=new Set(p.regions.map(r=>r.key))
  let key=p.firstKey
  while(used.has(key))key=(key+1)%midi
  p.regions.splice(index+1,0,{start,key,name:'',reverse:false})
  if(ordered&&p.firstKey+p.regions.length<=midi)assignKeys(p,p.firstKey)
  return index+1
}
export function dropMarker(p:SlicePatch,index:number) {
  if(p.regions.length<2||index<0||index>=p.regions.length)return
  const ordered=p.regions.every((r,i)=>r.key===p.firstKey+i)
  if(index===0)p.regions[1]!.start=p.regions[0]!.start
  p.regions.splice(index,1)
  if(ordered)assignKeys(p,p.firstKey)
}

export function sampleInfo(c:Channel) {
  if(!c.sample)return
  const encoded=c.sample.slice(c.sample.indexOf(',')+1)
  if(!encoded.startsWith('UklGR'))return
  const binary=atob(encoded)
  const bytes=new Uint8Array(binary.length)
  for(let i=0;i<binary.length;i++)bytes[i]=binary.charCodeAt(i)
  return {rate:waveRate(bytes),cues:sliceCues(bytes)}
}

export function fromCues(p:SlicePatch,cues:SliceCues,duration:number) {
  p.rate=cues.rate
  if(cues.beats>0)setBeats(p,duration,cues.beats)
  p.regions=cues.regions.map((r,index)=>({...r,key:p.firstKey+index}))
}

// Retain the original WAV timebase for ZIP/FST exchange. Decoded Web Audio
// buffers may be resampled to a different rate for playback and display.
export function openSlices(c:Channel,bpm:number) {
  if(c.voice!=='sample'||c.drum||c.font||c.audioClip||c.slices)return
  const info=sampleInfo(c)
  const p:SlicePatch={plugin:'Fruity Slicer',rate:info?.rate??44100,beats:0,bpm,firstKey:60,tune:0,
    fit:1,mode:2,fadeIn:0,fadeOut:0,toEnd:false,regions:[]}
  c.slices=p
  if(!c.duration)return
  setBeats(p,c.duration,loopBeats(c.duration,bpm))
  if(info?.cues)fromCues(p,info.cues,c.duration)
  else sliceByGrid(p,framesIn(c.duration,p),clamp(p.beats*2,1,64))
}

export function updateSlices(old:Channel,c:Channel,edited:boolean) {
  if(!old.slices||c.voice!=='sample'||!c.duration)return
  if(!old.sample&&c.slices?.regions.length)return
  const prior=old.slices
  if(!edited||!old.duration) {
    c.slices=undefined
    openSlices(c,prior.bpm)
    return
  }
  const info=sampleInfo(c)
  const p=c.slices=cloneSlices(prior)
  // A WAV saved from the waveform editor may be rendered at a new rate.
  if(info?.cues) {
    fromCues(p,info.cues,c.duration)
    // The wave editor saved adjusted positions. Retain the original MIDI
    // triggers and playback directions, which WAV labels cannot describe.
    const timeline=new Map(prior.regions.map(r=>[Math.round(r.start*p.rate/prior.rate),r]))
    const used=new Set<number>()
    const missing:SliceRegion[]=[]
    for(const [index,next] of p.regions.entries()) {
      const previous=prior.regions.length===p.regions.length?prior.regions[index]:timeline.get(next.start)
      if(previous) {
        Object.assign(next,{key:previous.key,reverse:previous.reverse,name:previous.name})
        used.add(previous.key)
      } else missing.push(next)
    }
    let key=p.firstKey
    for(const next of missing) {
      while(used.has(key))key++
      next.key=key++
    }
  }
  else {
    const total=framesIn(old.duration,p)
    p.rate=info?.rate??44100
    const next=framesIn(c.duration,p)
    for(const r of p.regions)r.start=clamp(Math.round(r.start*next/total),0,next-1)
  }
  if(p.beats)setBeats(p,c.duration,p.beats)
}

export const grooves=['Normal','Reverse','Random','Flatten','Shift up','Shift down','Quantize','Swing','Accentuate beats',
  'Pitch up beats','Widen stereo','Crazy','Stutter half','Stutter quarter','Original length'] as const
export type Groove=typeof grooves[number]
export type SliceSelection=[first:number,last:number]
export function sliceScore(c:Channel,bpm:number,mode:Groove,range?:SliceSelection,random=Math.random) {
  const p=c.slices!
  const duration=c.duration??0
  const total=framesIn(duration,p)
  const from=range?.[0]??0
  const rows=p.regions.slice(from,(range?.[1]??p.regions.length-1)+1)
  if(!duration||!rows.length)return
  const end=cueEnd(p,from+rows.length-1,total)
  const origin=range?rows[0]!.start:0
  if(end<=origin)return
  const beats=mode==='Original length'?duration*bpm/60:p.beats||duration*p.bpm/60
  const rate=clamp(beats*4,1/1024,1e6)/total
  const steps=Math.max((end-origin)*rate,1/1024)
  const keys=rows.map(r=>r.key)
  switch(mode) {
    case 'Reverse': keys.reverse();break
    case 'Random':
      for(let i=keys.length-1;i>0;i--) {
        const n=Math.floor(random()*(i+1))
        const prev=keys[n]!
        keys[n]=keys[i]!
        keys[i]=prev
      }
      break
    case 'Shift up': keys.push(keys.shift()!);break
    case 'Shift down': keys.unshift(keys.pop()!);break
    case 'Flatten': keys.fill(keys[0]!);break
  }
  const placed=rows.map(({start})=>(start-origin)*rate)
  if(mode==='Quantize'||mode==='Swing') {
    // Keep the original order even if transient subdivisions exceed the grid.
    let grid=1
    const gaps=placed.slice(1).map((n,i)=>n-placed[i]!).filter(g=>g>1e-7)
    while(grid>Math.min(...gaps,1)*1.3)grid/=2
    for(let i=0;i<placed.length;i++) {
      const slot=Math.round(placed[i]!/grid)
      placed[i]=clamp((slot+(mode==='Swing'&&slot%2?.3:0))*grid,0,Math.max(0,steps-.0001))
    }
  }
  const notes:Note[]=[]
  let skipped=0
  for(let i=0;i<rows.length;i++) {
    const pitch=keys[i]!
    const at=placed[i]!
    const next=placed[i+1]??steps
    if(pitch>127||at<0||at>=steps||next-at<1e-7){skipped++;continue}
    const repeat=mode==='Stutter half'?2:mode==='Stutter quarter'?4:1
    const length=Math.max(1e-7,(next-at)/repeat)
    for(let j=0;j<repeat;j++) {
      const n:Note={id:uid(),channel:c.id,start:at+length*j,length,pitch,velocity:.85}
      if(mode==='Accentuate beats')n.velocity=at%4<.125||at%4>3.875?1:.72
      if(mode==='Pitch up beats'&&Math.floor(at/4)%2===0)n.fine=200
      if(mode==='Widen stereo')n.pan=i%2?.45:-.45
      if(mode==='Crazy') {
        n.pan=random()*1.6-.8
        n.velocity=.42+random()*.58
        n.fine=Math.round((random()-.5)*12)*100
      }
      notes.push(n)
    }
  }
  return {notes,steps,skipped}
}

// Leave the rest of the rack and unrelated channel notes untouched.
export function dumpSlices(d:Project,pattern:string,c:Channel,mode:Groove,range?:SliceSelection) {
  const score=sliceScore(c,d.bpm,mode,range)
  const target=d.patterns.find(a=>a.id===pattern)
  if(!target||!score?.notes.length)return
  const rest=target.notes.filter(n=>n.channel!==c.id)
  target.notes=rest.concat(score.notes)
  const steps=rest.length?Math.max(target.length,score.steps):score.steps
  if(steps!==target.length)resizePattern(d,pattern,steps)
}
