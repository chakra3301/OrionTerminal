import { clamp, stepsPerBar, stepsPerBeat, uid, type Note, type Pattern, type Project } from './model'
import { endOf, quantize } from './editorsTimeline'
import { laneOrder, laneTime, phrases, protectedVoice, type Phrase } from './editorsVoices'
import { inScale, type Scale } from './editorsTools'
import { artDefaults, isArtTool, shapeNotes, type ArtSettings } from './editorsArticulate'
import { grooveMap, quantizeGroove, burnGuide, type grooves, type pulses } from './editorsGuide'
import { riff, type motion } from './editorsRiff'
import { chopOverlaps, scoreChop, templateDefaults, vary, type TemplateSettings } from './editorsTemplate'
import type { TimeRange } from './audioPlan'
import { modulateNotes, oscillator, type Oscillator } from './editorsLfo'

export const processors = {
  'Riff machine':'E','Chord progression':'P',
  Quantize:'Q', Arpeggiate:'A', Strum:'S', Randomizer:'R', Articulate:'L', Chop:'U',
  Flam:'F','Claw machine':'W',Limit:'K',Flip:'Y','Scale levels':'X',LFO:'O','Key switches':'','Burn MIDI':'',
} as const
export type Processor = keyof typeof processors
type Meter=Pick<Project,'signature'>
export function rhythmsFor(p:Meter,current?:number):[number,string][] {
  const bar=stepsPerBar(p),beat=stepsPerBeat(p)
  const entries=new Map<number,string>([
    [beat/4,'¼ beat'],[beat/3,'⅓ beat'],[beat/2,'½ beat'],[beat*2/3,'⅔ beat'],
    [.25,'¼ step'],[1/3,'⅓ step'],[.5,'½ step'],[2/3,'⅔ step'],[1,'Step'],
    [bar/2,'½ bar'],[beat,'Beat'],[bar,'Bar'],
  ])
  if(current&&!entries.has(current))entries.set(current,Number(current.toFixed(3))+' stp')
  return [...entries].sort((a,b)=>a[0]-b[0])
}
export const rhythms=rhythmsFor({})
export const orders = ['Up','Down','Up / down','Down / up','Outside in','Inside out','As played','Random'] as const
export type Settings = ArtSettings & TemplateSettings & Oscillator & {
  tool:Processor; interval:number; gate:number; strength:number; duration:number; swing:number;bar:number;beat:number
  order:typeof orders[number]; octaves:number; spread:number; amount:number; trim:boolean
  levels:number; timing:number; pan:number; seed:number; sequence:boolean; density:number
  octave:number; range:number; root:number; scale:Scale; legato:boolean
  progression:number[];chordTime:number;voices:number;inversion:number;motion:typeof motion[number]
  color:number;pitchVariation:number;rhythmVariation:number;groove:typeof grooves[number]
  accent:number;sensitivity:number;keepEnd:boolean;repeats:number;rotation:number;pulse:typeof pulses[number]
  timeCurve:number;velocityCurve:number;endSpread:number;transpose:number;fit:boolean;keepColors:boolean
}
export function settings(tool:Processor,snap:number,root:number,scale:Scale,empty:boolean,p:Meter&{bpm?:number}={}):Settings {
  const riff=tool==='Riff machine'||tool==='Chord progression'
  return {
    ...artDefaults(p.bpm),
    ...oscillator(p),
    ...templateDefaults,
    tool,interval:snap||1,gate:tool==='Articulate'?75:100,strength:100,duration:0,swing:0,bar:stepsPerBar(p),beat:stepsPerBeat(p),
    order:'Up',octaves:1,spread:.14,amount:0,trim:true,levels:riff?8:tool==='Flam'?50:tool==='Key switches'?85:12,timing:tool==='Randomizer'?.09:0,pan:0,
    seed:Math.floor(Math.random()*2**31),sequence:empty,density:70,octave:5,range:riff?24:12,root,
    scale:(empty||riff) && scale==='Chromatic'?'Natural minor':scale,legato:false,
    progression:[0,4,5,3],chordTime:stepsPerBar(p)/2,voices:3,inversion:0,motion:'Melody',
    color:0,pitchVariation:40,rhythmVariation:35,groove:'Straight',accent:0,sensitivity:100,
    keepEnd:false,repeats:1,rotation:0,pulse:'Even',timeCurve:0,velocityCurve:0,endSpread:0,
    transpose:0,fit:false,keepColors:true,
  }
}

// Stable variations keep note choices unchanged when a level or a gate is adjusted.
function generator(seed:number) {
  let value=seed>>>0
  return ()=>(value=(Math.imul(value,1664525)+1013904223)>>>0)/2**32
}

export function quantized(note:Note,step:number,start=1,length=1,swing=0) {
  const pos=quantize(note.start,step)
  const late=(Math.round(pos/step)%2)*swing*step
  const duration=Math.max(step,quantize(note.length,step))
  return {...note,start:note.start+(pos+late-note.start)*start,length:note.length+(duration-note.length)*length}
}

function shape(index:number,count:number,curve:number) {
  return count>1?(index/(count-1))**(2**(curve/50)):0
}
function levelChange(note:Note,index:number,count:number,change:number,curve=0) {
  return note.velocity===0 ? 0 : clamp(note.velocity+shape(index,count,curve)*change/100,.01,1)
}

function randomizer(notes:Note[],s:Settings,channel:string,span:TimeRange):Note[]|null {
  const next:Note[]=[]
  const random=generator(s.seed)
  if (s.sequence) {
    const {start:first,end:last}=span
    const base=12*s.octave+s.root
    const pitches=Array.from({length:s.range+1},(_,i)=>base+i).filter(n=>n<128 && inScale(n,s.root,s.scale))
    const count=Math.ceil((last-first)/s.interval)
    if (!pitches.length || count>250000)return null
    let degree=0
    for (let i=0;i<count;i++) {
      const start=first+i*s.interval
      if (last-start<1e-7 || (i && random()*100>s.density))continue
      // Favor steps and small leaps. Land on the tonic every four bars.
      if (i && (start-first)%(4*s.bar)!==0) {
        const jump=Math.round((random()+random()-1)*Math.max(3,pitches.length*.7))
        degree=clamp(degree+jump,0,pitches.length-1)
      } else degree=0
      next.push({
        id:uid(), channel, pitch:pitches[degree]!, color:s.color||undefined,velocity:(start-first)%s.beat===0?.86:.69,
        start,length:Math.min(s.interval*s.gate/100,last-start),
      })
    }
  }
  const timing=generator(s.seed+1)
  const modify=generator(s.seed+2+s.levelSeed)
  return (s.sequence?next:notes).map(n=>{
    const start=clamp(n.start+(timing()*2-1)*s.timing,s.sequence?span.start:0,endOf(n)-Math.min(n.length,.02))
    const result=vary({...n,start,length:endOf(n)-start},s,modify)
    if(s.sequence)result.length=Math.min(result.length,span.end-start)
    return result
  })
}

function orderChord(chord:Note[],s:Settings,random:()=>number,i:number) {
  const source:Note[]=[]
  const copies=s.tool==='Arpeggiate'?s.octaves:1
  for (let oct=0;oct<copies;oct++) {
    for (const note of chord) {
      if (note.pitch+12*oct<=127)source.push(oct?{...note,pitch:note.pitch+12*oct}:note)
    }
  }
  if(s.order==='As played')return source
  source.sort((a,b)=>a.pitch-b.pitch)
  if(s.order==='Outside in'||s.order==='Inside out') {
    const zigzag=source.map((_,i)=>source[i%2?source.length-1-(i>>1):i>>1]!)
    return s.order==='Outside in'?zigzag:zigzag.reverse()
  }
  if (s.order==='Random') {
    for(let j=source.length-1;j>0;j--) {
      const k=Math.floor(random()*(j+1))
      const temp=source[j]!
      source[j]=source[k]!
      source[k]=temp
    }
  } else {
    const alternating=s.order.endsWith('/ down') || s.order.endsWith('/ up')
    if(s.order.startsWith('Down') !== (alternating && s.tool==='Strum' && !!(i%2)))source.reverse()
    if(alternating && s.tool==='Arpeggiate')return source.concat(source.slice(1,-1).reverse())
  }
  return source
}

export function compose(notes:Note[],s:Settings,channel:string,length:number,guide?:Pattern,span:TimeRange={start:0,end:length},context?:Note[]):Note[]|null {
  if(s.tool==='Riff machine'||s.tool==='Chord progression')return riff(s,channel,span)
  if(s.tool==='Burn MIDI')return guide?burnGuide(guide,channel,span,s.fit,s.transpose,s.keepColors):[]
  if (s.tool==='Randomizer')return randomizer(notes,s,channel,span)
  if (s.tool==='Quantize')return quantizeGroove(notes,s,guide)
  if (s.tool==='LFO')return modulateNotes(notes,s,span)
  if (isArtTool(s.tool))return shapeNotes(notes,s,channel,span.start,context)
  if(s.template==='Score')return guide?scoreChop(notes,s,guide):[]
  if(s.tool==='Strum'&&s.chopChords) {
    const split=chopOverlaps(notes)
    if(!split)return null
    notes=split
  }
  const random=generator(s.seed)
  const arp=s.tool==='Arpeggiate'
  const chop=s.tool==='Chop'
  const absolute=chop&&s.clock==='Time'
  const synced=arp&&s.clock!=='Note'
  const groups:Phrase[]=[]
  const out=notes.filter(protectedVoice)
  const template=grooveMap(guide,s.interval)
  if(arp&&s.clock!=='Note') {
    const parts=phrases(notes,s.clock)
    if(!parts)return null
    for(const phrase of parts)groups.push(phrase)
  } else for(const n of notes.filter(n=>!protectedVoice(n)).sort(laneTime)) {
    const group=groups.at(-1)
    if(group&&!chop&&!laneOrder(n,group.notes[0]!)&&n.start-group.start<1e-6) {
      group.notes.push(n)
      group.end=Math.max(group.end,endOf(n))
    } else groups.push({notes:[n],start:n.start,end:endOf(n),origin:absolute?Math.floor(n.start/s.interval)*s.interval:n.start})
  }
  const groupBySource=new Map<string,string>()
  let sequence=0,played=0,work=0
  for(let i=0;i<groups.length;i++) {
    const {notes:chord,start:from,end,origin}=groups[i]!
    const last=groups[i-1]
    if(last&&laneOrder(last.notes[0]!,chord[0]!))sequence=0
    if(!synced||!last||origin!==last.origin||laneOrder(last.notes[0]!,chord[0]!))played=0
    const order=orderChord(chord,s,random,sequence)
    if(s.tool==='Strum') {
      const flip=s.alternate&&!s.order.includes('/')&&sequence%2!==0
      if(flip!==(s.strumStart&&s.spread<0))order.reverse()
    }
    if(chord.length>1)sequence++
    if (s.tool==='Strum') {
      const shortest=chord.reduce((m,n)=>Math.min(m,n.length),Infinity)
      const base=s.strumStart?Math.abs(s.spread):0
      const spread=s.trim?Math.min(base,shortest*.95/Math.max(1,chord.length-1)):base
      order.forEach((n,index)=>{
        const advance=s.ahead?Math.min(n.start,spread*(order.length-1)*.5):0
        const stagger=spread*(order.length-1)*shape(index,order.length,s.timeCurve)-advance
        const jitter=index&&s.strumStart?s.timing*(2*random()-1):0
        const delay=clamp(stagger+jitter,-n.start,s.trim?n.length*.98:1_000_000)
        const release=s.strumEnd?s.endSpread*(order.length-1)*shape(index,order.length,s.endCurve):0
        out.push({...n,start:n.start+delay,length:Math.max(1e-7,n.length+release-(s.trim?delay:0)),
          velocity:s.strumStart?levelChange(n,index,chord.length,s.amount,s.velocityCurve):n.velocity})
      })
      continue
    }
    const count=Math.ceil((end-origin)/s.interval-1e-8)
    const first=Math.max(0,Math.floor((from-origin)/s.interval-1e-8))
    const stop=arp&&s.clock==='Time'?Math.min(count,order.length*s.repeats):count
    if((work+=Math.max(0,stop-first))>1_000_000||stop-first>250000)return null
    for(let j=first;j<stop;j++) {
      const ref=s.pulse==='Reference'?template(j):undefined
      if(s.pulse==='Reference'&&!ref||s.pulse==='Offbeats'&&!(j%2)||
        s.pulse==='Tresillo'&&![0,3,6].includes(j%8)||s.pulse==='Gallop'&&j%4===1)continue
      const delay=ref?.start??(j%2)*s.swing*s.interval/100
      const at=Math.max(origin,origin+j*s.interval+delay)
      if(at>=end-1e-8)continue
      const start=absolute?Math.max(from,at):at
      if(start<from-1e-8)continue
      const n=order[(Math.floor(played/s.repeats)+s.rotation)%order.length]!
      const limit=synced?Math.min(end,endOf(n)):end
      const length=absolute?
        (Math.min(end,at+s.interval)-start)*s.gate/100:
        Math.min(limit-start,(ref?.length??s.interval)*s.gate/100)
      if(length<1e-7)continue
      const volume=levelChange(n,j,count,s.amount)
      const velocity=volume?volume+((ref?.velocity??((j*s.interval)%s.beat===0?.95:.62))-volume)*s.accent/100:0
      let group=n.group
      if(!group&&s.groupChops) {
        group=groupBySource.get(n.id)??uid()
        groupBySource.set(n.id,group)
      }
      out.push({...n,id:uid(),start,group,length,velocity})
      if(out.length>250000)return null
      played++
    }
  }
  return out
}
