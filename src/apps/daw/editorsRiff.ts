import type { Settings } from './editorsCompose'
import { inScale } from './editorsTools'
import { clamp, uid, type Note } from './model'
import type { TimeRange } from './audioPlan'

export const progressions=[
  [0,4,5,3],[0,5,3,4],[0,3,4,3],[0,6,5,6],[1,4,0,0],[0,2,3,5],[0,0,0,0],
]
export const roman=['I','II','III','IV','V','VI','VII']
export const motion=['Melody','Broken chords','Chord pulses','Bass'] as const

// An indexed random stream makes pitch independent of the rhythm and keeps
// earlier bars stable when the user lengthens or edits a later chord.
function sample(seed:number,index:number,salt:number) {
  let v=(seed+Math.imul(index,0x9e3779b1)+Math.imul(salt,0x85455a39))>>>0
  v=Math.imul(v^v>>>16,0x7feb352d)
  v=Math.imul(v^v>>>15,0x846ca68b)
  return ((v^v>>>16)>>>0)/4294967296
}
function near(pitches:number[],target:number) {
  let best=pitches[0]!
  for(const pitch of pitches)if(Math.abs(pitch-target)<Math.abs(best-target))best=pitch
  return best
}

export function riff(s:Settings,channel:string,bounds:TimeRange):Note[]|null {
  const pitches:number[]=[]
  const base=s.octave*12+s.root
  const ceiling=Math.min(127,base+s.range)
  for(let n=base;n<=ceiling;n++)if(inScale(n,s.root,s.scale))pitches.push(n)
  const octave=pitches.filter(n=>n<base+12)
  if(!octave.length)return []
  const chords=s.tool==='Chord progression'
  const step=chords?s.chordTime:s.interval
  const count=Math.ceil((bounds.end-bounds.start)/step-1e-8)
  if(count>250000)return null
  const notes:Note[]=[]
  const motif=Math.max(1,Math.round(s.bar/step))
  let previous=base
  const add=(i:number,pitch:number,accent:number)=>{
    const begin=bounds.start+i*step
    const start=Math.max(bounds.start,begin+(i%2)*s.swing*step/100+(sample(s.seed,i,12)-.5)*2*s.timing)
    const length=Math.min(bounds.end-start,step*s.gate/100)
    if(length<1e-7)return
    const velocity=clamp(accent+(sample(s.seed,i,13)-.5)*2*s.levels/100,.01,1)
    const pan=s.pan?(sample(s.seed,i,14)-.5)*2*s.pan/100:undefined
    notes.push({channel,id:uid(),pitch,start,length,velocity,pan,color:s.color||undefined})
  }
  const chordAt=(index:number)=>{
    const degree=s.progression[index%s.progression.length]!%octave.length
    const root=octave[degree]!
    const tones:number[]=[]
    for(let i=0;i<s.voices;i++) {
      const n=degree+2*i
      let pitch=octave[n%octave.length]!+12*Math.floor(n/octave.length)
      if(i<s.inversion)pitch+=12
      while(pitch>ceiling&&pitch>=base+12)pitch-=12
      if(pitch<=ceiling&&!tones.includes(pitch))tones.push(pitch)
    }
    tones.sort((a,b)=>a-b)
    return {tones,root}
  }
  let harmony=-1,chord=chordAt(0)
  for(let i=0;i<count;i++) {
    const position=i*step
    const index=Math.floor((position+1e-8)/s.chordTime)
    if(index!==harmony){harmony=index;chord=chordAt(index)}
    const tonic=Math.abs(position-index*s.chordTime)<1e-7
    const slot=i%motif
    const timeIndex=sample(s.seed,i,2)*100<s.rhythmVariation?i:slot
    const pitchIndex=sample(s.seed,i,3)*100<s.pitchVariation?i:slot
    if(!tonic&&!chords&&sample(s.seed,timeIndex,5)*100>=s.density)continue
    if(notes.length+chord.tones.length>250000)return null
    if(chords||s.motion==='Chord pulses') {
      for(const pitch of chord.tones)add(i,pitch,tonic?.8:.68)
      continue
    }
    let pitch=chord.root
    if(!tonic) {
      const rng=sample(s.seed,pitchIndex,7)
      if(s.motion==='Broken chords')pitch=chord.tones[slot%chord.tones.length]??chord.root
      else if(s.motion==='Bass')pitch=rng<.66?chord.root:chord.tones.at(-1)??chord.root
      else {
        const candidate=previous+Math.round((rng-.5)*Math.min(15,s.range))
        pitch=near(position%s.beat===0&&chord.tones.length?chord.tones:pitches,candidate)
      }
    }
    previous=near(pitches,pitch)
    add(i,previous,tonic?.88:position%s.beat===0?.81:.67)
  }
  return notes
}
