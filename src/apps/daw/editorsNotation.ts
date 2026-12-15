import { meterMap, type Signature } from './editorsMeter'
import type { Note, Pattern, Project } from './model'

// A quarter = 48 divisions, covering ordinary 64ths and eighth/sixteenth
// triplets exactly. The editor and files keep their own original timebase.
export const divisions=48
export const perStep=divisions/4
export const notationGrids=[
  [48,'1/4'],[24,'1/8'],[16,'1/8 triplet'],[12,'1/16'],[8,'1/16 triplet'],[6,'1/32'],[3,'1/64'],
] as const
export type Clef='G'|'F'
export type SheetOptions={grid:number;staff:'split'|'treble'|'bass';divide:number;flats:boolean}
export type Head={midi:number;tieIn:boolean;tieOut:boolean;velocity:number}
export type Figure={time:number;duration:number;flags:number;dotted:boolean;triplet:boolean;heads:Head[]}
export type SheetBar={number:number;signature:Signature;duration:number;staff:Figure[][];partial:boolean}
export type Notation={bars:SheetBar[];clefs:Clef[];flats:boolean;count:number;rounded:number;bpm:number}
export type NotationInput=Pick<Note,'length'|'start'|'pitch'|'velocity'|'muted'|'slide'>
type Sound={start:number;end:number;pitch:number;velocity:number}
type Value=Pick<Figure,'flags'|'dotted'|'triplet'|'duration'>
export const notationDefaults:SheetOptions={grid:12,staff:'split',divide:60,flats:false}
const lengths:Value[]=[]
for(const flags of [-2,-1,0,1,2,3,4]){
  const duration=divisions/2**flags
  lengths.push({duration,flags,dotted:false,triplet:false})
  if(duration%2===0&&flags>-2)lengths.push({duration:duration*1.5,flags,dotted:true,triplet:false})
  if(flags>=0)lengths.push({duration:duration*2/3,flags,dotted:false,triplet:true})
}
lengths.sort((a,b)=>b.duration-a.duration)
const regular=lengths.filter(v=>!v.triplet&&v.duration%3===0)
const triplets=lengths.filter(v=>v.duration%8===0&&v.duration>=8)
const spellings={
  sharps:[0,0,1,1,2,3,3,4,4,5,5,6],
  flats:[0,1,1,2,2,3,4,4,5,5,6,6],
}
export function spelled(pitch:number,flats:boolean){
  const octave=Math.floor(pitch/12)-1
  const letter=(flats?spellings.flats:spellings.sharps)[pitch%12]!
  return {letter:'CDEFGAB'[letter]!,octave,index:octave*7+letter,alter:pitch%12-[0,2,4,5,7,9,11][letter]!}
}
export const staffPosition=(index:number,clef:Clef)=>(clef==='G'?38:26)-index

export function notation(p:Pick<Project,'markers'|'signature'|'bpm'>,pattern:Pick<Pattern,'id'|'length'>,
  notes:NotationInput[],options:SheetOptions=notationDefaults,area?:{start:number;end:number}):Notation {
  const {grid,staff,divide,flats}=options
  if(!notationGrids.some(g=>g[0]===grid))throw Error('Choose a valid notation grid.')
  const map=meterMap(p,pattern.id)
  const playable=notes.filter(note=>!note.slide&&!note.muted&&note.velocity>0&&
    (!area||note.start<area.end&&note.start+note.length>area.start))
  if(!playable.length)throw Error('No sounding notes in this selection.')
  if(playable.length>16000)throw Error('Select a shorter passage, up to 16,000 notes.')
  const clefs:Clef[]=staff==='split'?['G','F']:[staff==='treble'?'G':'F']
  const from=area?map.at(area.start).start:0
  let stop=area?.end??pattern.length
  let rounded=0
  const byStaff:Sound[][]=clefs.map(()=>[])
  // Use the local measure as grid origin after a meter change. Quantization
  // for print is nondestructive, and never removes short notes.
  for(const note of playable) {
    const onset=area?Math.max(area.start,note.start):note.start
    const release=Math.min(area?.end??Infinity,note.start+note.length)
    const bar=map.at(onset)
    const start=Math.round((bar.start-from)*perStep)+Math.round((onset-bar.start)*perStep/grid)*grid
    const end=Math.max(start+grid,start+Math.round((release-onset)*perStep/grid)*grid)
    if(Math.abs((onset-from)*perStep-start)>1e-5||Math.abs((release-from)*perStep-end)>1e-5)rounded++
    stop=Math.max(stop,from+end/perStep)
    byStaff[staff==='split'&&note.pitch<divide?1:0]!.push({pitch:note.pitch,start,end,velocity:note.velocity})
  }
  const bars:SheetBar[]=[]
  const startTicks:number[]=[]
  // Changes of meter may shorten a bar. Preserve the pickup as an implicit
  // measure instead of filling the remainder with a phantom beat.
  for(let t=from;t<stop-1e-7;){
    if(bars.length>=512)throw Error('Select a shorter passage, up to 512 measures.')
    const bar=map.at(t)
    const raw=(bar.next-t)*perStep
    const duration=Math.max(3,Math.round(raw/3)*3)
    startTicks.push(Math.round((t-from)*perStep))
    bars.push({number:bar.index+1,signature:bar.signature,duration,staff:clefs.map(()=>[]),partial:Math.abs(duration-bar.bar*perStep)>.01})
    if(bar.next<=t)throw Error('Invalid time signature change.')
    t=bar.next
  }
  let symbols=0
  for(let s=0;s<clefs.length;s++){
    const events=byStaff[s]!.sort((a,b)=>a.start-b.start||a.end-b.end)
    const held=new Map<number,Sound>()
    let next=0
    for(let m=0;m<bars.length;m++){
      const bar=bars[m]!,base=startTicks[m]!,tokens=bar.staff[s]!
      for(let time=0;time<bar.duration;){
        const now=time+base
        for(const [pitch,n] of held)if(n.end<=now)held.delete(pitch)
        while(next<events.length&&events[next]!.start<=now){
          const n=events[next++]!
          if(n.end>now)held.set(n.pitch,n)
        }
        if(held.size>24)throw Error('Reduce chord density or split hands between the two staves.')
        const chord=[...held.values()].sort((a,b)=>a.pitch-b.pitch)
        const boundary=Math.min(base+bar.duration,events[next]?.start??Infinity,...chord.map(n=>n.end))
        const remaining=boundary-now
        const values=grid%8===0&&grid%3!==0&&remaining%8===0?triplets:regular
        const value=values.find(v=>v.duration<=remaining&&(!v.dotted||chord.length))??
          {flags:4,triplet:false,dotted:false,duration:remaining}
        const retrigger=new Set<number>()
        for(let i=next;i<events.length&&events[i]!.start===now+value.duration;i++)retrigger.add(events[i]!.pitch)
        const heads=chord.map(n=>({midi:n.pitch,tieIn:n.start<now,tieOut:n.end>now+value.duration&&!retrigger.has(n.pitch),velocity:n.velocity}))
        tokens.push({time,...value,heads})
        symbols+=1+heads.length
        if(symbols>48000)throw Error('Select a shorter passage for notation.')
        time+=value.duration
      }
    }
  }
  return {bars,clefs,flats,count:playable.length,rounded,bpm:p.bpm}
}
