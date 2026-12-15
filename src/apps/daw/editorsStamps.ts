import { clamp, uid, type Note } from './model'
import { noteDefaults, type Flag } from './editorsParameters'
import { fitPitch, inScale, scales, scaleSteps, type Scale } from './editorsTools'
import { shapeSpan, type StampShape } from './editorsMusicLibrary'

import { chords, rotate, smartStamp, type Guide } from './editorsHarmony'
export { chords }
export const automatic=['Auto bottom-up','Auto top-down','Scale 7th','Scale 9th'] as const
export const special=['Slide up','Slide down','Portamento up','Portamento down'] as const
export const percussion={
  'Four on the floor':[0,4,8,12],Backbeat:[4,12],'Open hat':[2,6,10,14],
  'Offbeat sixteenths':[1,3,5,7,9,11,13,15],'Clave 3–2':[0,3,6,10,12],'Clave 2–3':[2,4,8,11,14],
  'Tresillo':[0,3,6,8,11,14],Gallop:[0,2,3,4,6,7,8,10,11,12,14,15],
  'Triplet roll':Array.from({length:12},(_,i)=>i*4/3),
  'Velocity roll':Array.from({length:16},(_,i)=>i),
  'Stutter roll':[0,4,6,8,9,10,11,12,12.5,13,13.5,14,14.5,15,15.5],
} as const
export const stampSets={
  Automatic:automatic,
  Chords:Object.keys(chords).slice(1,12),
  Extended:Object.keys(chords).slice(12),
  Scales:Object.keys(scales).map(name=>'Scale · '+name),
  Percussion:Object.keys(percussion),Special:special,
}
export type StampOptions={
  stamp:string;root:number;scale:Scale;snap:boolean;inversion:number;group:boolean
  channel:string;color:number;flag?:Flag;beat:number;guide?:Guide;shape?:StampShape
}

export function stampSpan(s:StampOptions,length:number) {
  if(s.shape&&!s.shape.fit)return Math.max(1/96,shapeSpan(s.shape))
  return Object.hasOwn(percussion,s.stamp)?s.beat*4:length
}

export function stampPitches(s:StampOptions,key:number,time=0) {
  const {stamp,root,scale}=s
  const fit=(pitch:number)=>s.snap?fitPitch(pitch,root,scale):pitch
  const pitch=fit(key)
  if(stamp==='Note'||Object.hasOwn(percussion,stamp))return [pitch]
  if(stamp.startsWith('Scale · ')) {
    const degrees=scaleSteps(stamp.slice(8) as Scale)
    return [...degrees,12].map(d=>key+d).filter(v=>v<=127)
  }
  let notes:number[]=[]
  if(automatic.some(name=>name===stamp)) {
    const diatonic=scale==='Chromatic'?'Major':scale
    const down=stamp==='Auto top-down'
    const count=stamp==='Scale 9th'?5:stamp==='Scale 7th'?4:3
    const anchor=down?pitch:fitPitch(pitch,root,diatonic)
    const contextual=count===3&&s.guide?.length&&smartStamp({root,scale:diatonic},anchor,time,down,s.guide,s.beat)
    if(contextual)notes=contextual
    else {
      notes.push(anchor)
      let degree=0
      for(let i=1;notes.length<count&&i<48;i++) {
        const n=anchor+(down?-i:i)
        if(inScale(n,root,diatonic)&&++degree%2===0)notes.push(n)
      }
      if(down)notes.reverse()
    }
  } else if(Object.hasOwn(chords,stamp)) {
    for(const delta of chords[stamp as keyof typeof chords])notes.push(fit(key+delta))
  } else return [pitch]
  if(s.inversion)notes=rotate(notes,s.inversion)
  // Keep the complete chord in MIDI range when stamping near an edge.
  while(notes.at(-1)!>127)for(let i=0;i<notes.length;i++)notes[i]=notes[i]!-12
  while(notes[0]!<0)for(let i=0;i<notes.length;i++)notes[i]=notes[i]!+12
  return [...new Set(notes)]
}

function customNotes(s:StampOptions,shape:StampShape,key:number,start:number,length:number,group?:string){
  const ratio=shape.fit?length/shapeSpan(shape):1
  const base=Math.max(0,start-shape.pivot*ratio)
  const distance=key-shape.anchor
  const notes:Note[]=[]
  // Keep the note intervals, slide targets and timing. The snapped
  // position is the pivot event, which can follow a short pickup.
  for(const e of shape.events){
    const at=base+e.start*ratio
    if(at>1e6||e.pitch+distance<0||e.pitch+distance>127)continue
    const pitch=s.snap?fitPitch(e.pitch+distance,s.root,s.scale):e.pitch+distance
    notes.push({...e,id:uid(),channel:s.channel,pitch,group,start:at,length:clamp(e.length*ratio,1e-7,1e6),
      color:shape.colors?e.color:s.color,...(s.flag?{[s.flag]:true}:{})})
  }
  if(s.inversion&&notes.length>1&&notes.every(n=>!n.slide&&n.start===base)){
    const pitches=rotate(notes.map(n=>n.pitch),s.inversion)
    if(pitches[0]!>=0&&pitches.at(-1)!<=127)notes.forEach((n,i)=>{n.pitch=pitches[i]!})
  }
  return notes
}

export function stampNotes(s:StampOptions,key:number,start:number,length:number):Note[] {
  const group=s.group&&s.stamp!=='Note'?uid():undefined
  if(s.shape)return customNotes(s,s.shape,key,start,length,group)
  const pitches=stampPitches(s,key,start)
  function note(pitch:number,time=start,len=length,velocity=.8):Note {
    return {id:uid(),channel:s.channel,pitch,start:time,length:len,velocity,...noteDefaults(s.color,s.flag),...(group?{group}:{})}
  }
  const root=pitches[0]!
  if(Object.hasOwn(percussion,s.stamp)) {
    const rhythm=percussion[s.stamp as keyof typeof percussion]
    return rhythm.map((pos,i)=>{
      const span=((rhythm[i+1]??16)-pos)*s.beat/4
      const velocity=s.stamp==='Velocity roll'?.28+i*.045:pos%4===0?.92:i%2===0?.8:.65
      return note(root,start+pos*s.beat/4,Math.min(length,span),velocity)
    }).filter(n=>n.start<=1e6)
  }
  if(special.some(name=>name===s.stamp)) {
    const dest=clamp(root+(s.stamp.endsWith('up')?12:-12),0,127)
    const slide=s.stamp.startsWith('Slide')
    const half=Math.max(1e-7,length/2)
    if(dest===root||start+half>1e6)return [note(root)]
    return [
      {...note(root,start,slide?length:half),slide:false,portamento:false},
      {...note(dest,start+half,half),slide,portamento:!slide},
    ]
  }
  return pitches.map(p=>note(p))
}

// Rank major / minor pitch-class profiles by sounding duration. Cap the
// influence of drones and use the bass and final note to resolve relatives.
export function detectKey(notes:Note[],fallback=0):{root:number;scale:Scale}|undefined {
  const weights=new Float64Array(12)
  let sum=0,lowest=128,final:Note|undefined
  for(const n of notes) {
    if(n.slide||n.muted||!n.velocity)continue
    const w=Math.min(3,Math.sqrt(n.length))*Math.sqrt(n.velocity)
    weights[n.pitch%12]=weights[n.pitch%12]!+w
    sum+=w
    lowest=Math.min(lowest,n.pitch)
    if(!final||n.start>final.start||n.start===final.start&&n.pitch<final.pitch)final=n
  }
  if(!sum)return
  let best=-Infinity,winner:{root:number;scale:Scale}|undefined
  for(const scale of ['Major','Natural minor'] as const) {
    const third=scale==='Major'?4:3
    for(let i=0;i<12;i++) {
      const root=(fallback+i)%12
      let score=0
      for(let d=0;d<12;d++) {
        const weight=d===0?1:d===7?.72:d===third?.58:inScale(d,0,scale)?.32:-1.3
        score+=weight*weights[(root+d)%12]!/sum
      }
      if(lowest%12===root)score+=.07
      if(final!.pitch%12===root)score+=.09
      if(score>best){best=score;winner={root,scale}}
    }
  }
  return winner
}
