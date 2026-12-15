import { clamp, uid, type Note, type Pattern } from './model'
import { endOf } from './editorsTimeline'
import { laneOrder, laneTime, phrases, protectedVoice } from './editorsVoices'
import { drawProperty, expression, propertyLevel, type Parameter } from './editorsParameters'
import type { Settings } from './editorsCompose'

export const timeModes=['Quantize duration','Quantize end time','Leave duration','Leave end time'] as const
export const orientations=['Normal','Flip vertical','Alternate'] as const
export const rates=[.125,.25,.5,1,2,3,4] as const
export const clocks=['Note','Block','Chord','Time'] as const
export const templates=['Grid','Score'] as const
export const modulations=['pan','release','fine','modX','modY'] as const

export type TemplateSettings={
  timeMode:typeof timeModes[number];template:typeof templates[number];clock:typeof clocks[number]
  flipPattern:typeof orientations[number];flipRange:typeof orientations[number];timeMult:number
  strumStart:boolean;strumEnd:boolean;alternate:boolean
  ahead:boolean;chopChords:boolean;endCurve:number;groupChops:boolean
  bipolar:boolean;resetLevels:boolean;levelSeed:number;portaChance:number;randomLength:number
  fine:number;release:number;modX:number;modY:number
}
export const templateDefaults:TemplateSettings={
  timeMode:'Quantize duration',template:'Grid',clock:'Note',flipPattern:'Normal',flipRange:'Normal',timeMult:1,
  strumStart:true,strumEnd:true,alternate:false,
  ahead:false,chopChords:false,endCurve:0,groupChops:false,
  bipolar:true,resetLevels:false,levelSeed:0,portaChance:0,randomLength:0,
  fine:0,release:0,modX:0,modY:0,
}

export function transfer(note:Note,from:Note,s:Settings) {
  if(s.accent&&note.velocity)note.velocity+=(from.velocity-note.velocity)*s.accent/100
  for(const k of modulations)if(s[k]) {
    const value=propertyLevel(note,k)
    drawProperty(note,k,value+(propertyLevel(from,k)-value)*s[k]/100)
  }
  return note
}

// Keep one draw per parameter even at zero depth. Changing one wheel should
// never reshuffle the other properties or the rhythm of a generated riff.
export function vary(note:Note,s:Settings,next:()=>number) {
  const deviation=()=>s.bipolar?2*next()-1:next()
  function adjust(field:Parameter,amount:number) {
    const delta=deviation()*amount/100
    if(!amount||field==='velocity'&&!note.velocity)return
    const spec=expression[field]
    const source=s.resetLevels?spec.default:note[field]??spec.default
    const value=source+delta*(spec.max-spec.min)*(spec.min<0?.5:1)
    drawProperty(note,field,(value-spec.min)/(spec.max-spec.min))
    if(field==='velocity')note.velocity=Math.max(.01,note.velocity)
  }
  adjust('velocity',s.levels)
  for(const k of modulations)adjust(k,s[k])
  if(s.randomLength)note.length=Math.max(1e-7,note.length*(1+deviation()*s.randomLength/100))
  else next()
  if(s.portaChance&&!note.slide)note.portamento=next()<s.portaChance/100
  else next()
  return note
}

// A circular index avoids making copies of the template for each bar.
// Resolve simultaneous targets by velocity to favor the main accent.
export function repeatingGrid(guide:Pattern,ends=false) {
  const byTime=new Map<number,Note>()
  const span=guide.length
  for(const n of guide.notes) {
    if(n.muted||n.slide)continue
    const at=(ends?endOf(n):n.start)%span
    const old=byTime.get(at)
    if(!old||n.velocity>old.velocity)byTime.set(at,n)
  }
  const times=[...byTime.keys()].sort((a,b)=>a-b)
  return (step:number)=>{
    if(!times.length)return
    const pos=step%span
    let low=0,high=times.length
    while(low<high) {
      const mid=(low+high)>>>1
      if(times[mid]!<pos)low=mid+1
      else high=mid
    }
    const left=times[low-1]??times[times.length-1]!
    const right=times[low]??times[0]!
    const before=pos-left+(low?0:span)
    const after=right-pos+(low<times.length?0:span)
    return before<after&&step>=before?
      {time:step-before,note:byTime.get(left)!}:{time:step+after,note:byTime.get(right)!}
  }
}

const limit=250000

// Split held voices at later chord onsets without touching other colors.
export function chopOverlaps(notes:Note[]) {
  const out:Note[]=notes.filter(protectedVoice)
  const play=notes.filter(n=>!protectedVoice(n)).sort(laneTime)
  const next=new Array<number>(play.length)
  for(let i=play.length-1;i>=0;i--) {
    const a=play[i]!,b=play[i+1]
    next[i]=!b||laneOrder(a,b)?play.length:b.start-a.start>1e-6?i+1:next[i+1]!
  }
  for(let i=0;i<play.length;i++) {
    const n=play[i]!
    let start=n.start
    for(let j=next[i]!;j<play.length&&play[j]!.start<endOf(n)-1e-6;j=next[j]!) {
      out.push({...n,id:uid(),start,length:play[j]!.start-start})
      if(out.length>=limit)return null
      start=play[j]!.start
    }
    out.push({...n,start,length:endOf(n)-start})
    if(out.length>limit)return null
  }
  return out
}

function inverted(flip:typeof orientations[number],pass:number) {
  return flip==='Flip vertical'||flip==='Alternate'&&pass%2!==0
}

type Window={note:Note;origin:number;start:number;end:number}
function scoreWindows(notes:Note[],s:Settings) {
  const windows:Window[]=[]
  if(s.clock==='Chord') {
    const parts=phrases(notes,'Chord')
    if(!parts)return null
    // Runs caused by a new attack add a voice but do not reset playback.
    const tail=new Map<Note,Window>()
    for(const p of parts)for(const note of p.notes) {
      const old=tail.get(note)
      if(old?.origin===p.origin)old.end=p.end
      else {
        const window={note,origin:p.origin,start:p.start,end:p.end}
        windows.push(window)
        tail.set(note,window)
      }
    }
    return windows
  }
  let blockStart=0,blockEnd=0,prev:Note|undefined
  for(const note of notes.filter(n=>!protectedVoice(n)).sort(laneTime)) {
    const end=endOf(note)
    if(!prev||laneOrder(prev,note)||note.start>=blockEnd-1e-7) {
      blockStart=note.start
      blockEnd=end
    } else blockEnd=Math.max(blockEnd,end)
    prev=note
    const origin=s.clock==='Note'?note.start:s.clock==='Time'&&s.tool==='Chop'?0:blockStart
    windows.push({note,origin,start:note.start,end})
  }
  return windows
}

// In score templates C5 is the input pitch, not an absolute MIDI key.
// Color groups are 1-based in the UI, 0-based in the file and model.
export function scoreChop(notes:Note[],s:Settings,guide:Pattern):Note[]|null {
  const timed=guide.notes.filter(n=>!n.slide&&!n.muted)
  const marker=timed.reduce((end,n)=>n.color===12?Math.max(end,endOf(n)):end,0)
  const span=marker||guide.length
  const cycle=span*s.timeMult
  const cells=timed.filter(n=>n.color!==12&&n.start<span).sort((a,b)=>a.start-b.start)
  if(!cells.length||!(cycle>0))return []
  const {min,max}=cells.reduce((r,n)=>({min:Math.min(r.min,n.pitch),max:Math.max(r.max,n.pitch)}),{min:127,max:0})
  const arp=s.tool==='Arpeggiate'
  const range=arp?s.octaves:1
  const out=notes.filter(protectedVoice)
  const windows=scoreWindows(notes,s)
  if(!windows)return null
  const groups=new Map<Note,string>(),sustains=new Map<Note,Set<number>>()
  let budget=1_000_000
  for(const {note:n,origin,start:begin,end} of windows) {
    const first=Math.max(0,Math.floor((begin-origin)/cycle))
    const passes=arp&&s.clock==='Time'?1:Math.ceil((end-origin)/cycle-1e-10)
    let group=n.group
    if(s.groupChops&&!group) {
      group=groups.get(n)??uid()
      groups.set(n,group)
    }
    for(let pass=first;pass<passes;pass++) {
      const offset=origin+pass*cycle
      const reverse=arp&&inverted(s.flipPattern,pass)
      const octave=inverted(s.flipRange,Math.floor(pass/range))?range-1-pass%range:pass%range
      for(const cell of cells) {
        if(--budget<0)return null
        const at=offset+cell.start*s.timeMult
        if(at>=end-1e-7)break
        const through=offset+Math.min(endOf(cell),span)*s.timeMult
        if(through<=begin+1e-7)continue
        const sustain=cell.color===4||cell.start===0&&endOf(cell)>=span
        const transpose=sustain?cell.pitch:reverse?min+max-cell.pitch:cell.pitch
        const pitch=clamp(n.pitch+transpose-60+(sustain||cell.color===8?0:12*octave),0,127)
        if(sustain) {
          const held=sustains.get(n)??new Set<number>()
          if(held.has(pitch))continue
          held.add(pitch)
          sustains.set(n,held)
        }
        const start=sustain?n.start:Math.max(at,begin)
        const length=sustain?n.length:(Math.min(end,through)-start)*s.gate/100
        const item=transfer({...n,id:uid(),group,pitch,start,length:Math.max(1e-7,length)},cell,s)
        if(item.velocity||!n.velocity)out.push(item)
        if(out.length>limit)return null
      }
    }
  }
  return out
}

// Short original grooves in sixteenth-note units. Keep them as regular
// scores so file imports, references and built-ins use the same engine.
export function exampleScores(tool:'Arpeggiate'|'Chop'|'Quantize',channel:string,beat:number):Pattern[] {
  type Cell=[start:number,length:number,shift?:number,velocity?:number,pan?:number]
  const make=(name:string,units:number,steps:Cell[]):Pattern=>({
    id:'example-'+tool+'-'+name,name:'Preset · '+name,color:'#89b0cf',length:units*beat/4,
    notes:steps.map(([start,length,shift=0,velocity=.8,pan=0],i)=>({
      id:'ex-'+i,channel,start:start*beat/4,length:length*beat/4,pitch:60+shift,velocity,pan,
      release:Math.min(1,length*.5),modX:velocity,modY:.5+pan*.5,
    })),
  })
  if(tool==='Arpeggiate')return [
    make('Octave climb',4,[[0,.8,0,.9],[1,.8,7,.64,-.28],[2,.8,12,.82],[3,.8,7,.68,.28]]),
    make('Minor cascade',4,[[0,.75,12],[1,.75,7,.65],[2,.75,3,.85],[3,.75,0,.7]]),
    make('Open fifths',8,[[0,2],[2,1,7,.65],[3,2,12,.9],[5,1,19,.65],[6,2,7]]),
    make('Major triplets',4,[[0,4/3],[4/3,4/3,4,.69],[8/3,4/3,7,.73]]),
  ]
  if(tool==='Chop')return [
    make('Tresillo',8,[[0,2.8,0,.95],[3,2.8,0,.7],[6,1.8,0,.84]]),
    make('Gallop',4,[[0,1.8],[2,.9,0,.65],[3,.8,0,.72]]),
    make('Triplet roll',4,[[0,4/3,0,.9],[4/3,4/3,0,.64],[8/3,4/3,0,.76]]),
    make('Stutter',4,[[0,1.8],[2,.9,0,.7],[3,.45,0,.6],[3.5,.22,0,.5],[3.75,.22,0,.4]]),
  ]
  const swing=(pct:number)=>make('Swing '+pct+'%',4,[[0,.8,0,.95],[pct/50,.62,0,.59],[2,.8],[2+pct/50,.62,0,.62]])
  return [
    swing(54),swing(58),swing(62),swing(66),
    make('Pocket',8,[[0,.95,0,.9],[1.09,.75,0,.58],[1.97,.78],[3.14,.66,0,.62],[4.06,.9],[5.16,.68,0,.53],[6,.78],[7.08,.75,0,.67]]),
    make('Triplet grid',4,[[0,4/3,0,.95],[4/3,4/3,0,.62],[8/3,4/3,0,.74]]),
  ]
}
