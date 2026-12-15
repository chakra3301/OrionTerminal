import { clamp, uid, type Note } from './model'
import { drawProperty, propertyLevel, type Parameter } from './editorsParameters'
import type { Settings } from './editorsCompose'
import { inScale, processNotes } from './editorsTools'
import { scaleLevel } from './routingVfx'
import { endOf } from './editorsTimeline'
import { chopOverlaps } from './editorsTemplate'
import { protectedVoice, tieVoices } from './editorsVoices'

export const touchPresets={
  Staccatissimo:{gate:24,amount:0,tail:-30,legato:false},
  Staccato:{gate:48,amount:0,tail:-20,legato:false},
  Portato:{gate:80,amount:-5,tail:-5,legato:true},
  Tenuto:{gate:100,amount:0,tail:0,legato:true},
  Legato:{gate:105,amount:0,tail:5,legato:true},
  Marcato:{gate:68,amount:18,tail:-12,legato:false},
  'Ensure gap':{gate:100,amount:0,tail:0,legato:true,gapMs:12},
  'Just chop chords':{gate:100,amount:0,tail:0,legato:false,chopChords:true},
}
export const artTools=['Articulate','Key switches','Flam','Claw machine','Limit','Flip','Scale levels'] as const
type Tool=typeof artTools[number]
export const isArtTool=(tool:string):tool is Tool=>artTools.some(name=>name===tool)
export const snapModes=['Nearest','Down','Up','Alternate'] as const
export const triggerModes=['Once','Each chord','Each bar'] as const
export type ArtSettings={
  selectionOnly:boolean; gapMs:number; tail:number; absolute:boolean; before:boolean; group:boolean; milliseconds:number; bpm:number
  gridCount:number; drop:number; compensate:boolean; minimum:number
  low:number; high:number; wrap:boolean; rounding:typeof snapModes[number]
  horizontal:boolean; vertical:boolean; keepStarts:boolean
  control:Parameter; gain:number; center:number; invert:boolean
  trigger:number; triggerMode:typeof triggerModes[number]; triggerLength:number
}
export function artDefaults(bpm=120):ArtSettings {
  return {
    selectionOnly:true,gapMs:0,tail:0,absolute:true,before:true,group:true,milliseconds:24,bpm,
    gridCount:16,drop:4,compensate:true,minimum:.005,
    low:48,high:83,wrap:false,rounding:'Nearest',horizontal:true,vertical:false,keepStarts:false,
    control:'velocity',gain:100,center:0,invert:false,
    trigger:24,triggerMode:'Once',triggerLength:.25,
  }
}
const min=1e-7
function articulate(notes:Note[],s:Settings,context?:Note[]) {
  const source=s.chopChords?chopOverlaps(notes):notes
  if(!source)return null
  const play=source.filter(n=>!protectedVoice(n))
  const tied=s.legato?tieVoices(play,s.selectionOnly?undefined:context):play
  let state=s.seed>>>0
  const gap=s.gapMs*s.bpm/15000
  return tied.map((n,i)=>{
    state=(Math.imul(state,1664525)+1013904223)>>>0
    const variation=1+(state/2**31-1)*s.randomLength/100
    const length=n.length*s.gate/100*variation
    // A gap is a maximum length constraint, never a reason to stretch a
    // pre-existing rest. Leave the last note untouched if there is no next.
    const changed=n!==play[i]
    const limit=gap&&changed?Math.min(play[i]!.length,n.length-gap):Infinity
    return {
      ...n,length:Math.max(min,Math.min(length,limit)),
      velocity:clamp(n.velocity+s.amount/100,.01,1),
      ...(s.tail?{release:clamp((n.release??.5)+s.tail/100,0,1)}:{}),
    }
  }).concat(source.filter(protectedVoice))
}

function flam(notes:Note[],s:Settings) {
  const distance=s.absolute?s.milliseconds*s.bpm/15000:s.spread
  const out:Note[]=[]
  if(!distance)return notes
  for(const n of notes) {
    if(n.slide||n.muted||n.velocity===0){out.push(n);continue}
    const group=s.group?n.group??uid():n.group
    const gap=Math.min(distance,Math.max(min,n.length*.9))
    const before=s.before?Math.min(n.start,gap):0
    const delay=gap-before
    const grace={...n,group,id:uid(),velocity:clamp(n.velocity*s.levels/100,0,1),portamento:false,
      start:n.start-before,length:gap}
    // At the start of the pattern there is no negative time for the grace
    // stroke. Keep the first attack at zero and delay the main note instead.
    out.push(grace,{...n,group,start:n.start+delay,length:Math.max(min,n.length-delay)})
    if(out.length>250000)return null
  }
  return out
}

function switches(notes:Note[],s:Settings,channel:string,origin:number) {
  const targets=notes.filter(n=>n.channel===channel&&!n.slide&&!n.muted&&n.pitch!==s.trigger)
  const onset=new Map<number,number>()
  for(const note of targets) {
    const group=s.triggerMode==='Each chord'?note.start:s.triggerMode==='Each bar'?Math.floor(note.start/s.bar):0
    onset.set(group,Math.min(note.start,onset.get(group)??Infinity))
  }
  if(!onset.size)onset.set(0,origin)
  const existing=new Set(notes.filter(n=>n.channel===channel&&n.pitch===s.trigger&&!n.muted).map(n=>n.start))
  const out:Note[]=[]
  for(const at of [...onset.values()].sort((a,b)=>a-b)) {
    const ahead=s.absolute?s.milliseconds*s.bpm/15000:s.spread
    const start=Math.max(0,at-ahead)
    if(existing.has(start))continue
    existing.add(start)
    out.push({id:uid(),channel,pitch:s.trigger,start,length:s.triggerLength,color:s.color,velocity:s.levels/100})
    if(out.length+notes.length>250000)return null
  }
  return out.concat(notes)
}

// Each group of slots follows its own continuous time curve. Removed slots
// are packed together and optionally expanded back to the original period.
function claw(notes:Note[],s:Settings,anchor:number) {
  const out:Note[]=[]
  const period=s.gridCount*s.interval
  const drop=s.drop>1?s.drop:0
  const removed=drop?Math.floor(s.gridCount/drop):0
  const span=s.gridCount-removed
  const scale=(s.compensate?s.gridCount:span)*s.interval
  const ease=(v:number)=>v**(2**(s.timeCurve/50))
  let splits=0
  for(const n of notes) {
    if(n.muted||n.slide){out.push(n);continue}
    const first=Math.floor((n.start-anchor)/s.interval)
    const last=Math.ceil((endOf(n)-anchor)/s.interval-1e-9)
    if((splits+=last-first)>500000)return null
    let retained=false
    for(let i=first;i<last;i++) {
      const cycle=Math.floor(i/s.gridCount)
      const slot=i-cycle*s.gridCount
      if(drop&&(slot+1)%drop===0)continue
      const index=slot-(drop?Math.floor(slot/drop):0)
      const begin=anchor+i*s.interval
      const time=(t:number)=>anchor+cycle*period+scale*ease((index+clamp((t-begin)/s.interval,0,1))/span)
      const start=time(n.start)
      const length=time(endOf(n))-start
      if(length<Math.max(s.minimum,min))continue
      out.push({...n,start:Math.max(0,start),length,id:retained?uid():n.id})
      retained=true
      if(out.length>250000)return null
    }
  }
  return out
}

function limit(notes:Note[],s:Settings) {
  const allowed=Array.from({length:128},(_,n)=>n).filter(n=>n>=s.low&&n<=s.high&&inScale(n,s.root,s.scale))
  if(!allowed.length)return []
  const low=allowed[0]!,high=allowed.at(-1)!
  const lookup=(up:boolean)=>Array.from({length:128},(_,pitch)=>{
    let key=pitch+s.transpose
    if(key>high)key-=12*Math.ceil((key-high)/12)
    if(key<low)key+=12*Math.ceil((low-key)/12)
    if(s.wrap)key-=Math.floor((key-low)/12)*12
    key=clamp(key,low,high)
    const i=allowed.findIndex(n=>n>=key)
    const upper=allowed[i]!,lower=allowed[i-1]??upper
    return upper===key||s.rounding==='Up'||s.rounding==='Alternate'&&up||
      s.rounding==='Nearest'&&upper-key<key-lower?upper:lower
  })
  const above=lookup(true),below=lookup(false)
  return notes.map((n,i)=>({...n,pitch:(i%2?above:below)[n.pitch]!}))
}

function flip(notes:Note[],s:Settings) {
  let out=notes
  if(s.horizontal) {
    if(s.keepStarts) {
      const starts=[...new Set(notes.map(n=>n.start))].sort((a,b)=>a-b)
      const positions=new Map(starts.map((t,i)=>[t,starts[starts.length-1-i]!]))
      out=notes.map(n=>({...n,start:positions.get(n.start)!}))
    } else out=processNotes(notes,'reverse',s.interval)!
  }
  return s.vertical?processNotes(out,'flip',s.interval)!:out
}

export function shapeNotes(notes:Note[],s:Settings,channel:string,origin:number,context?:Note[]) {
  switch(s.tool) {
    case 'Articulate':return articulate(notes,s,context)
    case 'Key switches':return switches(notes,s,channel,origin)
    case 'Flam':return flam(notes,s)
    case 'Claw machine':return claw(notes,s,origin)
    case 'Limit':return limit(notes,s)
    case 'Flip':return flip(notes,s)
    case 'Scale levels':return notes.map(n=>{
      const next={...n}
      drawProperty(next,s.control,scaleLevel(propertyLevel(n,s.control),s))
      return next
    })
    default:return notes
  }
}
