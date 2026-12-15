import { clamp, uid, type Note } from './model'
import { scaleSteps } from './editorsTools'
import {
  chordName, diatonic, intervals, movement, parseChord, pitchClass, rotate, tones, transition,
  type Chord, type Tonality,
} from './editorsHarmony'

export const voicings=['Block','Open','Octave','Stacked'] as const
export const performances=['Hold','Arp','Chop','Humanize','Bassline'] as const
export const policies=['Keep','Snap','Replace clashing','Replace all'] as const
export const modes=['Analyze','Rework','Start over'] as const
export const maxBlocks=64
export type Generation=typeof modes[number]
export type Policy=typeof policies[number]
export type Block=Chord&{
  length:number;locked?:boolean;inversion?:number;raise?:number;main?:boolean;bass?:boolean;color?:number
}
export type Harmony=Tonality&{
  blocks:Block[];octave:number;main:boolean;bass:boolean;smooth:boolean;group:boolean
  voicing:typeof voicings[number];performance:typeof performances[number]
  density:number;gate:number;interval:number;strum:number;levels:number;seed:number;adventure:number
}
export type Evidence=Float64Array

export function progression(key:Tonality,length:number,degrees=[0,4,5,3]):Block[] {
  return degrees.map(degree=>({...diatonic(key,degree),length}))
}

export function beginnings(blocks:Block[],start:number) {
  let next=start
  const points=[start]
  for(const b of blocks)points.push(next+=b.length)
  return points
}

// Integrate overlapping melody notes, weighted by accent and duration.
// Sustains may contribute to several chords, even if they began earlier.
export function evidence(blocks:Block[],from:number,notes:Note[]) {
  const times=beginnings(blocks,from)
  const weights=blocks.map(()=>new Float64Array(12))
  for(const n of notes) {
    if(n.muted||n.slide||!n.velocity||n.start>=times.at(-1)!||n.start+n.length<=from)continue
    let lo=0,hi=blocks.length
    while(lo<hi) {
      const mid=lo+((hi-lo)>>1)
      if(times[mid+1]!<=n.start)lo=mid+1
      else hi=mid
    }
    for(let i=lo;i<blocks.length&&times[i]!<n.start+n.length;i++) {
      const overlap=Math.min(n.start+n.length,times[i+1]!)-Math.max(n.start,times[i]!)
      const weight=Math.sqrt(n.velocity)*overlap/blocks[i]!.length*(Math.abs(n.start-times[i]!)<1/48?1.5:1)
      const values=weights[i]!,degree=n.pitch%12
      values[degree]=values[degree]!+weight
    }
  }
  return weights
}

function randomAt(seed:number,i:number,j:number) {
  let n=seed+Math.imul(i+1,0x9e3779b9)+Math.imul(j+1,0x736f6d65)
  n=Math.imul(n^n>>>16,0x7feb352d)
  n=Math.imul(n^n>>>15,0x846ca68b)
  return ((n^n>>>16)>>>0)/2**32
}

function choices(key:Tonality,adventure:number) {
  const source=scaleSteps(key.scale==='Chromatic'?'Major':key.scale)
  const options=source.map((_,i)=>diatonic(key,i))
  if(adventure>5)options.push(...source.map((_,i)=>diatonic(key,i,4)))
  if(adventure>64) {
    for(const step of [0,2,5,7,9]) {
      const root=pitchClass(key.root+step)
      if(!options.some(c=>c.root===root&&c.intervals[1]===4&&c.intervals[3]===10))
        options.push({root,intervals:intervals('7')})
    }
  }
  return options
}

function fitness(c:Chord,key:Tonality,first:boolean,adventure:number,profile?:Evidence) {
  const role=pitchClass(c.root-key.root),pitches=tones(c)
  let score=role===0?(first?2.4:.45):role===5||role===7?.25:0
  if(c.intervals.length>3)score+=adventure*2.7-2.25
  if(c.intervals[2]===6)score-=2.8*(1-adventure)
  if(profile) {
    let sum=0,fit=0
    for(let i=0;i<12;i++) {
      const w=profile[i]!
      if(!w)continue
      sum+=w
      const degree=pitches.indexOf(i)
      fit+=w*(degree===0?1.1:degree>0?1:
        pitches.some(p=>pitchClass(p-i)===1||pitchClass(i-p)===1)?-.6:-.1)
    }
    if(sum)score+=fit/sum*8
  }
  return score
}

export function substitute(b:Block,c:Chord):Block {
  return {...b,root:c.root,intervals:c.intervals,fixedBass:c.fixedBass??b.fixedBass}
}

export function alternatives(s:Harmony,index:number,melody?:Evidence) {
  const prev=s.blocks[index-1],next=s.blocks[index+1]
  const score=(c:Chord)=>fitness(c,s,index===0,s.adventure/100,melody)+
    (prev?transition(prev.root,c.root,s):0)+(next?transition(c.root,next.root,s):0)
  return choices(s,Math.max(10,s.adventure))
    .filter(c=>chordName(c)!==chordName(s.blocks[index]!)).sort((a,b)=>score(b)-score(a))
}

// Dynamic programming chooses one coherent path through the candidate chords
// instead of independently picking a local match at every onset.
export function generate(s:Harmony,mode:Generation,profiles:Evidence[],only?:Set<number>) {
  const options=choices(s,s.adventure),adventure=s.adventure/100
  const paths=s.blocks.map((b,i)=>b.locked||only&&!only.has(i)?[b]:
    options.filter(c=>!only||chordName(c)!==chordName(b)))
  const parents:number[][]=[]
  let costs:number[]=[]
  for(let i=0;i<paths.length;i++) {
    const back:number[]=[]
    const current=s.blocks[i]!
    costs=paths[i]!.map((c,j)=>{
      let weight=fitness(c,s,i===0,adventure,mode==='Analyze'?profiles[i]:undefined)
      if(mode==='Rework'&&current.root===c.root)weight+=.85
      weight+=(randomAt(s.seed,i,j)-.5)*(mode==='Analyze'?.55:2.5+3.5*adventure)
      let best=0,prior=-1
      if(i>0)for(let k=0;k<costs.length;k++) {
        const score=costs[k]!+transition(paths[i-1]![k]!.root,c.root,s)*(1-.6*adventure)
        if(prior<0||score>best){best=score;prior=k}
      }
      back.push(prior)
      return best+weight
    })
    parents.push(back)
  }
  const blocks=s.blocks.slice()
  let best=costs.indexOf(Math.max(...costs))
  for(let i=paths.length-1;i>=0;i--) {
    const b=s.blocks[i]!,c=paths[i]![best]!
    if(c!==b)blocks[i]=substitute(b,c)
    best=parents[i]![best]!
  }
  return blocks
}

export function parseProgression(s:Harmony,text:string,length:number,indices:number[]=[],profiles:Evidence[]=[]) {
  const words=text.trim().split(/[\s|,–-]+/).filter(Boolean)
  if(!words.length)return 'Enter a chord name or Roman numeral.'
  const blocks=s.blocks.slice(),pending=new Set<number>()
  const selected=indices.slice().sort((a,b)=>a-b)
  let previous:Block|undefined
  for(let i=0;i<words.length;i++) {
    const index=selected[i]??(selected.at(-1)??-1)+1+i-selected.length
    if(index>=maxBlocks)return 'A progression can have at most '+maxBlocks+' chords.'
    const word=words[i]!,original=blocks[index]
    const base=original??{length}
    if(word==='?') {
      blocks[index]=original??{length,...diatonic(s,0)}
      pending.add(index)
    } else if(word==='=') {
      if(!original)return 'There is no chord to keep at position '+(index+1)+'.'
    } else if(word==='.') {
      if(!previous)return 'Enter a chord before the repeat symbol.'
      blocks[index]={...previous,length:base.length,locked:original?.locked}
    } else {
      const parsed=parseChord(word,s)
      if(!parsed)return 'Unknown chord “'+word.slice(0,32)+'”. Try Cmaj7, F#m, G/B or vi.'
      blocks[index]={...base,...parsed,fixedBass:parsed.fixedBass}
    }
    previous=blocks[index]!
  }
  return pending.size?generate({...s,blocks},'Rework',profiles,pending):blocks
}

export function transposeChord(c:Block,semitones:number):Block {
  const change=c.root+semitones
  return {...c,root:pitchClass(change),raise:clamp((c.raise??0)+Math.floor(change/12),-4,4),
    fixedBass:c.fixedBass===undefined?undefined:pitchClass(c.fixedBass+semitones)}
}

export function chordVoices(s:Harmony) {
  let last:number[]=[]
  return s.blocks.map(block=>{
    const root=(s.octave+(block.raise??0))*12+block.root
    let pitches=block.intervals.map(n=>n+root)
    if(last.length&&s.smooth&&block.inversion===undefined&&block.raise===undefined) {
      let best=Infinity
      for(let i=1-pitches.length;i<pitches.length;i++) {
        const inverted=rotate(block.intervals.map(n=>n+root),i)
        // Anchor to the selected octave to prevent slow voicing drift.
        const distance=movement(last,inverted)+.2*Math.abs(inverted[0]!-s.octave*12-4)
        if(distance<best){best=distance;pitches=inverted}
      }
    } else pitches=rotate(pitches,block.inversion??0)
    last=pitches
    if(s.voicing==='Open')pitches=pitches.map((n,i)=>n+i%2*12)
    if(s.voicing==='Octave')pitches=pitches.concat(pitches[0]!+12)
    if(s.voicing==='Stacked')pitches=pitches.concat(pitches.map(p=>p+12))
    pitches=[...new Set(pitches)].sort((a,b)=>a-b)
    while(pitches.at(-1)!>127)pitches=pitches.map(p=>p-12)
    while(pitches[0]!<0)pitches=pitches.map(p=>p+12)
    const bassClass=block.fixedBass??block.root
    const bassLimit=Math.min(pitches[0]!-1,s.octave*12+6)
    const bass=bassLimit-pitchClass(bassLimit-bassClass)
    return {main:(block.main??s.main)?pitches:[],bass:(block.bass??(s.bass||block.fixedBass!==undefined))?Math.max(bass,bassClass):undefined}
  })
}

export function performanceNotes(s:Harmony,channel:string,color:number,start:number) {
  const voices=chordVoices(s),times=beginnings(s.blocks,start)
  const notes:Note[]=[]
  if(times.at(-1)!>1e6+1e-7)return null
  for(const [index,b] of s.blocks.entries()) {
    const from=times[index]!,end=times[index+1]!,voice=voices[index]!
    const {main,bass}=voice
    const group=s.group?uid():undefined
    const add=(pitch:number,at:number,span:number,velocity:number)=>{
      const length=Math.min(span*s.gate/100,end-at)
      if(length<1e-7)return
      notes.push({id:uid(),channel,start:at,length,pitch,velocity:clamp(velocity,.01,1),color:b.color??color,group})
    }
    const mode=s.performance
    const bassline=mode==='Bassline'
    if(bass!==undefined&&!bassline&&!main.includes(bass))add(bass,from,b.length,.86)
    if(mode==='Hold'||mode==='Humanize'||bassline) {
      for(const [v,pitch] of main.entries()) {
        const shift=mode==='Humanize'?Math.min(b.length*.85,
          s.strum*(v+randomAt(s.seed,index,v)*.5)):0
        const level=mode==='Humanize'?(randomAt(s.seed,index,v+24)-.5)*s.levels/50:0
        add(pitch,from+shift,b.length-shift,.8+level)
      }
      if(!bassline)continue
    }
    const count=Math.ceil(b.length/s.interval-1e-9)
    if(count>50000||notes.length+count*(mode==='Chop'?main.length:1)>50000)return null
    for(let i=0;i<count;i++) {
      const at=from+i*s.interval
      if(i&&randomAt(s.seed,index,i)*100>s.density)continue
      const level=i%4===0?.84:.71
      const length=Math.min(s.interval,end-at)
      if(bassline) {
        if(bass===undefined)continue
        const next=voices[index+1]?.bass
        const lead=next!==undefined&&i===count-1&&i>1
        const pitch=lead?next+Math.sign(bass-next)*2:bass+(i%4===2?7:0)
        add(clamp(pitch,0,127),at,length,level)
      } else if(mode==='Arp') {
        if(main.length)add(main[i%main.length]!,at,length,level)
      } else for(const n of main)add(n,at,length,level)
    }
  }
  return notes
}

// Return updates separately so Accept keeps the identity of every snapped
// note and leaves unselected channels, switches and out-of-range notes alone.
export function accompaniment(s:Harmony,from:number,original:Note[],policy:Policy) {
  const times=beginnings(s.blocks,from),voice=chordVoices(s)
  const replacements:Note[]=[],remove=new Set<string>(),kept:Note[]=[]
  for(const n of original) {
    if(n.start<from||n.start>=times.at(-1)!)continue
    let lo=0,hi=s.blocks.length
    while(lo<hi) {
      const mid=lo+((hi-lo)>>1)
      if(times[mid+1]!<=n.start)lo=mid+1
      else hi=mid
    }
    const pitches=voice[lo]!
    const conflicts=(pitches.bass!==undefined&&Math.abs(pitches.bass-n.pitch)<=5)||
      pitches.main.length>0&&n.pitch>=pitches.main[0]!-1&&n.pitch<=pitches.main.at(-1)!+1
    if(policy==='Replace all'||policy==='Replace clashing'&&conflicts) {
      remove.add(n.id)
      continue
    }
    if(policy==='Snap'&&!n.slide&&!n.muted) {
      const keys=tones(s.blocks[lo]!)
      const nearest=keys.flatMap(k=>[k+Math.floor(n.pitch/12)*12-12,k+Math.floor(n.pitch/12)*12,k+Math.floor(n.pitch/12)*12+12])
        .filter(p=>p>=0&&p<=127).sort((a,b)=>Math.abs(a-n.pitch)-Math.abs(b-n.pitch))[0]!
      if(nearest!==n.pitch) {
        replacements.push({...n,pitch:nearest})
        kept.push(replacements.at(-1)!)
        continue
      }
    }
    kept.push(n)
  }
  return {kept,remove,replacements}
}

export function retune(s:Harmony,next:Tonality):Block[] {
  const degrees=scaleSteps(s.scale==='Chromatic'?'Major':s.scale)
  return s.blocks.map(b=>{
    const degree=degrees.indexOf(pitchClass(b.root-s.root))
    const natural=degree>=0&&String(b.intervals)===String(diatonic(s,degree,b.intervals.length).intervals)
    const delta=next.root-s.root
    const transpose=natural?diatonic(next,degree,b.intervals.length):{root:pitchClass(b.root+delta)}
    return {...b,...transpose,fixedBass:b.fixedBass===undefined?undefined:pitchClass(b.fixedBass+delta)}
  })
}

export function resizeChord(source:Block[],index:number,offset:number,unit:number,preserveEnd:boolean) {
  const notes=source.slice(),current=source[index]!,next=source[index+1]
  const grid=Math.max(unit,1/96)
  const limit=next&&preserveEnd?next.length+current.length-grid:1e6
  if(limit<grid)return source
  const length=clamp(current.length+Math.round(offset/grid)*grid,grid,limit)
  if(current.length===length)return source
  notes[index]={...current,length}
  if(preserveEnd&&next)notes[index+1]={...next,length:next.length+current.length-length}
  return notes
}

export function defaultHarmony(key:Tonality,length:number,start:number,notes:Note[],beat:number,seed:number):Harmony {
  const s:Harmony={...key,blocks:progression(key,length),octave:notes.length?4:5,main:true,bass:false,smooth:true,group:true,
    voicing:'Block',performance:'Hold',density:85,gate:100,interval:beat/2,strum:.08,levels:9,seed,adventure:26}
  if(notes.length)s.blocks=generate(s,'Analyze',evidence(s.blocks,start,notes))
  return s
}
