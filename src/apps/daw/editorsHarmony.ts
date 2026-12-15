import { clamp, type Note } from './model'
import { scaleSteps, type Scale } from './editorsTools'

export const chords={
  Note:[0],Major:[0,4,7],Minor:[0,3,7],Maj7:[0,4,7,11],Min7:[0,3,7,10],'7th':[0,4,7,10],
  Sus2:[0,2,7],Sus4:[0,5,7],'5th':[0,7],Octave:[0,12],Diminished:[0,3,6],Augmented:[0,4,8],
  Dim7:[0,3,6,9],'Half dim7':[0,3,6,10],'Min Maj7':[0,3,7,11],'7sus4':[0,5,7,10],
  '6th':[0,4,7,9],Min6:[0,3,7,9],Add9:[0,4,7,14],'Min add9':[0,3,7,14],
  Maj9:[0,4,7,11,14],Min9:[0,3,7,10,14],'9th':[0,4,7,10,14],
  '7♭9':[0,4,7,10,13],'7♯9':[0,4,7,10,15],'7♭5':[0,4,6,10],'7♯5':[0,4,8,10],
  '6/9':[0,4,7,9,14],Maj11:[0,4,7,11,14,17],Min11:[0,3,7,10,14,17],
  '11th':[0,4,7,10,14,17],Maj13:[0,4,7,11,14,21],Min13:[0,3,7,10,14,21],
  '13th':[0,4,7,10,14,21],'Maj7 ♯11':[0,4,7,11,18],'Power octave':[0,7,12],Quartal:[0,5,10,15],
} as const

export type Tonality={root:number;scale:Scale}
export type Chord={root:number;intervals:readonly number[];fixedBass?:number}
export const chromatic=['C','C#','D','E♭','E','F','F#','G','A♭','A','B♭','B']
const natural:Record<string,number>={C:0,D:2,E:4,F:5,G:7,A:9,B:11}
const roman=['I','II','III','IV','V','VI','VII','VIII']
const suffixes=new Map<string,readonly number[]>([
  ['',chords.Major],['m',chords.Minor],['7',chords['7th']],['maj7',chords.Maj7],['m7',chords.Min7],
  ['dim',chords.Diminished],['aug',chords.Augmented],['dim7',chords.Dim7],['m7♭5',chords['Half dim7']],
  ['sus2',chords.Sus2],['sus4',chords.Sus4],['7sus4',chords['7sus4']],['mMaj7',chords['Min Maj7']],
  ['6',chords['6th']],['m6',chords.Min6],['6/9',chords['6/9']],['5',chords['5th']],
  ['add9',chords.Add9],['madd9',chords['Min add9']],['9',chords['9th']],['m9',chords.Min9],['maj9',chords.Maj9],
  ['7♭5',chords['7♭5']],['7#5',chords['7♯5']],['7♭9',chords['7♭9']],['7#9',chords['7♯9']],
  ['11',chords['11th']],['m11',chords.Min11],['maj11',chords.Maj11],['maj7#11',chords['Maj7 ♯11']],
  ['13',chords['13th']],['m13',chords.Min13],['maj13',chords.Maj13],
])
export const qualities=[...suffixes.keys()]
export const pitchClass=(pitch:number)=>((pitch%12)+12)%12
export const tones=(shape:Chord)=>shape.intervals.map(step=>pitchClass(shape.root+step))
const degreeSteps=(key:Tonality)=>scaleSteps(key.scale==='Chromatic'?'Major':key.scale)
export const quality=(shape:Chord)=>qualities.find(symbol=>String(suffixes.get(symbol))===String(shape.intervals))
export const intervals=(symbol:string)=>suffixes.get(symbol)??chords.Major

export function diatonic(key:Tonality,degree:number,voices=3):Chord {
  const steps=degreeSteps(key)
  const distance=(i:number)=>steps[i%steps.length]!+Math.floor(i/steps.length)*12
  const root=distance(degree)
  return {root:pitchClass(key.root+root),intervals:Array.from({length:voices},(_,i)=>distance(degree+2*i)-root)}
}
export function chordName(c:Chord,key?:Tonality) {
  let root=chromatic[c.root]!
  let tail=quality(c)??'('+c.intervals.slice(1).join(',')+')'
  if(key) {
    const degree=degreeSteps(key).indexOf(pitchClass(c.root-key.root))
    if(roman[degree]) {
      root=roman[degree]!
      if(c.intervals[1]===3) {
        root=root.toLowerCase()
        if(tail.startsWith('m'))tail=tail.slice(1)
      }
    }
  }
  return root+tail+(c.fixedBass===undefined?'':'/'+chromatic[c.fixedBass])
}

function classOf(name:string) {
  return pitchClass(natural[name[0]!.toUpperCase()]!+(name[1]==='#'?1:name[1]==='b'?-1:0))
}

// Keep the symbols unambiguous. For example, V7 is dominant in the selected
// key while C7 always means C dominant, regardless of that key.
export function parseChord(text:string,key:Tonality):Chord|undefined {
  const input=text.trim().replaceAll('♭','b').replaceAll('♯','#')
  const bass=input.match(/\/([A-Ga-g][#b]?)$/)
  const name=bass?input.slice(0,-bass[0].length):input
  const match=name.match(/^([A-Ga-g][#b]?|[iIvV]+)(.*)$/)
  if(!match)return
  const symbol=match[1]!
  const degree=roman.indexOf(symbol.toUpperCase())
  if(degree>=degreeSteps(key).length||degree<0&&!/^[A-Ga-g]/.test(symbol))return
  const root=degree>=0?diatonic(key,degree).root:classOf(symbol)
  let tail=match[2]!.replace(/^M(?=\d|$)/,'maj').toLowerCase()
    .replace(/^minor|min/,'m').replace(/^major/,'maj').replace(/^maj$/,'')
    .replace(/^ø7?$/,'m7b5').replace(/^°/,'dim').replace(/^\+$/,'aug').replace(/^sus$/,'sus4')
    .replaceAll('b','♭').replace(/^mmaj/,'mMaj')
  if(degree>=0&&symbol===symbol.toLowerCase()&&/^([679]|11|13|add9)?$/.test(tail))tail='m'+tail
  const intervals=suffixes.get(tail)
  if(!intervals)return
  return {root,intervals,...bass?{fixedBass:classOf(bass[1]!)}:{}}
}

// Root motion favors a tonic resolution, fifth movement and passing steps.
// Normalize by pitch class so matching is independent of the chosen register.
export function transition(left:number,right:number,key:Tonality) {
  const delta=pitchClass(right-left)
  const tonic=pitchClass(right-key.root)===0
  return delta===0?-2.8:delta===5?(tonic?2.4:1.5):delta===7?1.15:
    [1,2,10,11].includes(delta)?.8:[8,9].includes(delta)?.7:delta===6?-.55:.25
}

export function rotate(notes:number[],inversion:number) {
  const sorted=notes.slice().sort((a,b)=>a-b)
  for(let i=0;i<Math.abs(inversion)&&sorted.length>1;i++) {
    if(inversion>0) {
      let x=sorted.shift()!
      while(x<=sorted.at(-1)!)x+=12
      sorted.push(x)
    } else {
      let x=sorted.pop()!
      while(x>=sorted[0]!)x-=12
      sorted.unshift(x)
    }
  }
  return sorted
}

export function movement(from:number[],to:number[]) {
  if(!from.length||!to.length)return 0
  let distance=0
  for(let i=0;i<to.length;i++) {
    const index=Math.round(i*(from.length-1)/Math.max(1,to.length-1))
    distance+=Math.abs(from[index]!-to[i]!)
  }
  return distance/to.length
}

type HarmonyFrame={at:number;pitches:number[]}
export function harmonicGuide(source:Note[],channel:string,color:number,period=Infinity) {
  const notes=source.filter(n=>n.channel===channel&&(n.color??0)===color&&!n.muted&&!n.slide&&n.velocity>0&&n.start<period)
    .sort((a,b)=>a.start-b.start||a.pitch-b.pitch)
  const frames:HarmonyFrame[]=[]
  for(const n of notes) {
    const prev=frames.at(-1)
    if(prev&&n.start-prev.at<1/48) {
      if(prev.pitches.length<12&&!prev.pitches.includes(n.pitch))prev.pitches.push(n.pitch)
    } else frames.push({at:n.start,pitches:[n.pitch]})
  }
  return frames
}
export type Guide=ReturnType<typeof harmonicGuide>

function chordRoot(notes:number[],options:Chord[]) {
  let root=pitchClass(notes[0]!),best=0
  for(const c of options) {
    const keys=tones(c)
    const fit=notes.reduce((sum,pitch)=>sum+Number(keys.includes(pitchClass(pitch))),0)+(keys[0]===pitchClass(notes[0]!)?.1:0)
    if(fit>best){best=fit;root=c.root}
  }
  return root
}

// Match the adjacent voices at both ends of a gap. For melody stamps the
// clicked pitch stays on top. For harmony stamps it anchors the bass area.
export function smartStamp(key:Tonality,anchor:number,time:number,top:boolean,guide:Guide,beat:number) {
  let lo=0,hi=guide.length
  while(lo<hi) {
    const m=(hi+lo)>>1
    if(guide[m]!.at<time-1e-7)lo=m+1
    else hi=m
  }
  const options=degreeSteps(key).map((_,i)=>diatonic(key,i))
  const nearby=[guide[lo-1],guide[lo]].flatMap(f=>f&&Math.abs(f.at-time)<=beat*8?
    [{...f,root:chordRoot(f.pitches,options)}]:[])
  if(!nearby.length)return
  let best=-Infinity,winner:number[]|undefined
  for(const c of options)for(let i=0;i<c.intervals.length;i++) {
    const shape=rotate(c.intervals.map(n=>n+c.root),i)
    const base=top?shape.at(-1)!:shape[0]!
    const distance=12*Math.round((anchor-base)/12)
    const notes=shape.map(n=>n+distance)
    if(notes[0]!<0||notes.at(-1)!>127||top&&notes.at(-1)!==anchor)continue
    const diff=Math.abs(base+distance-anchor)
    const role=pitchClass(c.root-key.root)
    let score=-diff*.7-(i?.45:0)+(role===0?.55:role===7?.4:role===5?.25:0)
    if(c.intervals[2]===6)score-=1.4
    for(const f of nearby) {
      let fit=0
      if(f.at===time) {
        const keys=tones(c)
        for(const n of f.pitches)if(keys.includes(pitchClass(n)))fit+=2
      } else fit=f.at<time?transition(f.root,c.root,key):transition(c.root,f.root,key)
      score+=(fit-clamp(movement(f.pitches,notes),0,9)*.19)/(1+Math.abs(f.at-time)/(beat*5))
    }
    if(score>best){best=score;winner=notes}
  }
  return winner
}
