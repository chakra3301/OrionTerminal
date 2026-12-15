import { clamp, uid, type Note, type Project } from './model'
import { endOf } from './editorsTimeline'
import { laneTime, laneOrder, protectedVoice, tieVoices } from './editorsVoices'
import { customDegrees, musicLibrary, scaleTitle, type CustomScale } from './editorsMusicLibrary'

export const scales = {
  Chromatic: [0,1,2,3,4,5,6,7,8,9,10,11],
  Major: [0,2,4,5,7,9,11],
  'Natural minor': [0,2,3,5,7,8,10],
  'Harmonic minor': [0,2,3,5,7,8,11],
  Dorian: [0,2,3,5,7,9,10],
  Phrygian: [0,1,3,5,7,8,10],
  Mixolydian: [0,2,4,5,7,9,10],
  Lydian: [0,2,4,6,7,9,11],
  Locrian: [0,1,3,5,6,8,10],
  'Melodic minor': [0,2,3,5,7,9,11],
  'Phrygian dominant': [0,1,4,5,7,8,10],
  'Hungarian minor': [0,2,3,6,7,8,11],
  'Double harmonic': [0,1,4,5,7,8,11],
  'Whole tone': [0,2,4,6,8,10],
  'Diminished': [0,2,3,5,6,8,9,11],
  'Major pentatonic': [0,2,4,7,9],
  'Minor pentatonic': [0,3,5,7,10],
  Blues: [0,3,5,6,7,10],
}
export type Scale = keyof typeof scales|CustomScale
export const scaleNames=():Scale[]=>[...Object.keys(scales) as Scale[],...musicLibrary().scales.map(row=>scaleTitle(row.name))]
export const scaleSteps=(scale:Scale)=>scales[scale as keyof typeof scales]??customDegrees(scale)??scales.Chromatic
export const inScale = (midi:number, root:number, scale:Scale) => scaleSteps(scale).includes(((midi-root)%12+12)%12)

export function fitPitch(pitch:number,root:number,scale:Scale) {
  for(let d=0;d<=12;d++) {
    if (pitch-d>=0 && inScale(pitch-d,root,scale)) return pitch-d
    if (pitch+d<=127 && inScale(pitch+d,root,scale)) return pitch+d
  }
  return pitch
}

export function moveTrack(d:Project,from:number,to:number) {
  const swap = (row:number) => row===from ? to : row===to ? from : row
  for (const c of d.clips) c.track=swap(c.track)
  for(const a of d.automation)for(const c of a.clips??[])c.track=swap(c.track)
  d.mutedTracks=d.mutedTracks.map(swap)
  if (d.tracks) {
    const current = d.tracks[from]
    const other = d.tracks[to]
    d.tracks = {...d.tracks}
    if (current) d.tracks[to]=current
    else delete d.tracks[to]
    if (other) d.tracks[from]=other
    else delete d.tracks[from]
  }
}

export type Process = 'glue'|'legato'|'strumUp'|'strumDown'|'arpUp'|'arpDown'|'chop'|'humanize'|'flip'|'reverse'

const voiceOrder=(a:Note,b:Note)=>a.channel.localeCompare(b.channel)||(a.color??0)-(b.color??0)||Number(!!a.slide)-Number(!!b.slide)
function glue(notes: Note[]) {
  const ascending = [...notes].sort((a,b) => voiceOrder(a,b) || a.pitch-b.pitch || a.start-b.start)
  const result:Note[]=[]
  for(const n of ascending) {
    const prev=result.at(-1)
    if(prev && !voiceOrder(prev,n) && prev.pitch===n.pitch && (prev.fine??0)===(n.fine??0) &&
      Math.abs(endOf(prev)-n.start)<1e-6) prev.length+=n.length
    else result.push({...n})
  }
  return result
}

export function processNotes(input: Note[], tool: Process, snap: number, random=Math.random): Note[] | null {
  if (!input.length) return []
  if (tool === 'glue') return glue(input)
  if (tool === 'legato') return tieVoices(input)
  if (tool === 'humanize') {
    const amount = Math.min(.12, (snap || 1) * .15)
    return input.map(n => {
      const delay = (random() - .5) * 2 * amount
      const start = clamp(n.start + delay,0,endOf(n)-Math.min(1/48,n.length))
      return {...n,start,length:endOf(n)-start,velocity:n.velocity>0?clamp(n.velocity+(random()-.5)*.16,.01,1):0}
    })
  }
  if (tool === 'flip' || tool === 'reverse') {
    const flip=tool==='flip'
    const low=input.reduce((m,n)=>Math.min(m,flip?n.pitch:n.start),Infinity)
    const high=input.reduce((m,n)=>Math.max(m,flip?n.pitch:endOf(n)),0)
    return input.map(n=>flip?{...n,pitch:high+low-n.pitch}:{...n,start:Math.max(0,low+high-endOf(n))})
  }
  // Consecutive starts define chords. Chop instead treats each note as its own voice.
  const notes=input.filter(n=>!protectedVoice(n)).sort((a,b)=>laneTime(a,b)||a.pitch-b.pitch)
  const groups:Note[][]=[]
  for(const n of notes) {
    const group=groups.at(-1)
    if (tool!=='chop' && group && !laneOrder(n,group[0]!) && n.start-group[0]!.start < 1e-6) group.push(n)
    else groups.push([n])
  }
  const out=input.filter(protectedVoice)
  for (let i=0; i<groups.length; i++) {
    const group=groups[i]!
    const start=group[0]!.start
    if (tool==='strumDown' || tool==='arpDown') group.reverse()
    if (tool==='strumUp' || tool==='strumDown') {
      const shortest=group.reduce((m,n)=>Math.min(m,n.length),Infinity)
      const interval = Math.min(.14,shortest/(group.length*2))
      group.forEach((n,k)=>out.push({...n,start:n.start+k*interval,length:n.length-k*interval}))
      continue
    }
    const duration=group.reduce((len,n)=>Math.max(len,endOf(n)-start),0)
    const interval=Math.min(snap||1,duration/group.length)
    if (interval<1e-7 || out.length+Math.ceil(duration/interval)>250000) return null
    for (let j=0; j*interval < duration-1e-7; j++) {
      const n=group[j%group.length]!
      out.push({...n,id:j<group.length?n.id:uid(),start:start+j*interval,length:Math.min(interval,duration-j*interval)})
    }
  }
  return out
}
