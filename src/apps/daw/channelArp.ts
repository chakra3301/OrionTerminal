import { channelTime, fnValue, type ChannelFunctions } from './channelFunctions'
import { clamp, type Note } from './model'

// Numeric IDs are part of the FLP channel format. Use pitches relative
// to the input key so inversions and octave changes can be composed.
const shapes:[string,number[]][]=[
  ['Auto · sustain',[]],['Auto',[]],['None',[0]],
  ['Major',[0,4,7]],['Suspended 2',[0,2,7]],['Suspended 4',[0,5,7]],['Major ♭5',[0,4,6]],
  ['Minor',[0,3,7]],['Diminished',[0,3,6]],['Augmented',[0,4,8]],['Aug sus4',[0,5,8]],
  ['Dim 7',[0,3,6,9]],['6',[0,4,7,9]],['6 sus4',[0,5,7,9]],['6/9',[0,4,7,9,14]],
  ['m6',[0,3,7,9]],['m6/9',[0,3,7,9,14]],['7',[0,4,7,10]],['7 sus4',[0,5,7,10]],
  ['7 ♯5',[0,4,8,10]],['7 ♭5',[0,4,6,10]],['7 ♯9',[0,4,7,10,15]],['7 ♭9',[0,4,7,10,13]],
  ['7 ♯5 ♯9',[0,4,8,10,15]],['7 ♯5 ♭9',[0,4,8,10,13]],['7 ♭5 ♭9',[0,4,6,10,13]],
  ['7 add11',[0,4,7,10,17]],['7 add13',[0,4,7,10,21]],['7 ♯11',[0,4,7,10,18]],
  ['Maj7',[0,4,7,11]],['Maj7 ♭5',[0,4,6,11]],['Maj7 ♯5',[0,4,8,11]],
  ['Maj7 ♯11',[0,4,7,11,18]],['Maj7 add13',[0,4,7,11,21]],
  ['m7',[0,3,7,10]],['m7 ♭5',[0,3,6,10]],['m7 ♭9',[0,3,7,10,13]],
  ['m7 add11',[0,3,7,10,17]],['m7 add13',[0,3,7,10,21]],
  ['m Maj7',[0,3,7,11]],['m Maj7 add11',[0,3,7,11,17]],['m Maj7 add13',[0,3,7,11,21]],
  ['9',[0,4,7,10,14]],['9 sus4',[0,5,7,10,14]],['Add9',[0,4,7,14]],
  ['9 ♯5',[0,4,8,10,14]],['9 ♭5',[0,4,6,10,14]],['9 ♯11',[0,4,7,10,14,18]],
  ['9 ♭13',[0,4,7,10,14,20]],['Maj9',[0,4,7,11,14]],['Maj9 sus4',[0,5,7,11,14]],
  ['Maj9 ♯5',[0,4,8,11,14]],['Maj9 ♯11',[0,4,7,11,14,18]],
  ['m9',[0,3,7,10,14]],['m add9',[0,3,7,14]],['m9 ♭5',[0,3,6,10,14]],['m Maj9',[0,3,7,11,14]],
  ['11',[0,4,7,10,14,17]],['11 ♭9',[0,4,7,10,13,17]],['Maj11',[0,4,7,11,14,17]],
  ['m11',[0,3,7,10,14,17]],['m Maj11',[0,3,7,11,14,17]],['13',[0,4,7,10,14,21]],
  ['13 ♯9',[0,4,7,10,15,21]],['13 ♭9',[0,4,7,10,13,21]],['13 ♭5 ♭9',[0,4,6,10,13,21]],
  ['Maj13',[0,4,7,11,14,21]],['m13',[0,3,7,10,14,21]],['m Maj13',[0,3,7,11,14,21]],
  ['Major scale',[0,2,4,5,7,9,11]],['Major pentatonic',[0,2,4,7,9]],['Bebop major',[0,2,4,5,7,8,9,11]],
  ['Harmonic minor',[0,2,3,5,7,8,11]],['Melodic minor',[0,2,3,5,7,9,11]],['Minor pentatonic',[0,3,5,7,10]],
  ['Natural minor',[0,2,3,5,7,8,10]],['Neapolitan minor',[0,1,3,5,7,8,11]],['Hungarian minor',[0,2,3,6,7,8,11]],
  ['Whole tone',[0,2,4,6,8,10]],['Diminished scale',[0,2,3,5,6,8,9,11]],['Bebop dominant',[0,2,4,5,7,9,10,11]],
  ['In sen',[0,1,5,7,10]],['Blues',[0,3,5,6,7,10]],['Double harmonic',[0,1,4,5,7,8,11]],
  ['Enigmatic',[0,1,4,6,8,10,11]],['Neapolitan major',[0,1,3,5,7,9,11]],['Dorian',[0,2,3,5,7,9,10]],
  ['Phrygian',[0,1,3,5,7,8,10]],['Lydian',[0,2,4,6,7,9,11]],['Mixolydian',[0,2,4,5,7,9,10]],
  ['Locrian',[0,1,3,5,6,8,10]],
]
export const arpChords=shapes.map(([name],i)=>({id:i-2,name}))
export const arpModes=['Off','Up','Down','Up and down','Up and down · repeat ends','Random']

// Keep preview, playback and bounce deterministic, including random mode.
export function arpIndex(i:number,count:number,direction:number,seed=0){
  if(count<=1)return 0
  if(direction===2)return count-1-i%count
  if(direction===3)return count-1-Math.abs(count-1-i%(2*count-2))
  if(direction===4)return Math.floor(count-.5-Math.abs(count-.5-i%(2*count))+.5)
  if(direction===5){
    const z=Math.sin(47.453*(i+seed+1))*34574.29
    return Math.floor(count*(z-Math.floor(z)))
  }
  return i%count
}
export function arpRate(f:ChannelFunctions,beat:number,ppq:number){
  const interval=Math.max(beat/ppq,channelTime(fnValue(f,'time'),beat,ppq))
  const unit=beat/ppq
  const gate=Math.max(unit,Math.floor(interval/unit*fnValue(f,'arpGate')/48+1e-8)*unit)
  return {interval,gate}
}
export function arpKey(f:ChannelFunctions,held:Note[],index:number){
  const chord=fnValue(f,'chord')
  const offsets=shapes[chord+2]?.[1]??[]
  const count=chord<0?held.length:offsets.length
  const repeat=fnValue(f,'repeat')
  const i=arpIndex(index,count*repeat*fnValue(f,'range'),fnValue(f,'direction'),held[0]!.pitch)
  const note=held[chord<0?i%count:0]!
  const pitch=note.pitch+(chord<0?0:offsets[i%count]!)+12*Math.floor(i/(count*repeat))
  return {note,pitch:clamp(pitch,0,127)}
}


// The Auto keyboard follows the last sounding key as players add or
// release fingers. A simple modulo of the elapsed steps repeats or skips
// notes when the number of held keys changes.
export class ArpCursor {
  private last?:number
  private index=0
  private descending=false
  next(f:ChannelFunctions,held:Note[],changed:boolean){
    const direction=fnValue(f,'direction')
    if(changed&&this.last!==undefined&&fnValue(f,'chord')<0&&direction!==5){
      const count=held.length*fnValue(f,'range')*fnValue(f,'repeat')
      const descending=direction===2||this.descending
      const bounce=direction===3||direction===4
      let selected=-1
      // A change of fingering starts in the first repetition.
      const increasing={...f,direction:1}
      for(let i=0;i<count;i++){
        const pitch=arpKey(increasing,held,i).pitch
        if(descending){
          if(pitch<this.last)selected=i
        }else if(pitch>this.last){selected=i;break}
      }
      if(selected<0){
        const edge=direction===3&&count>1?1:0
        if(bounce){
          this.descending=!descending
          selected=descending?edge:count-1-edge
        }else selected=descending?count-1:0
      }
      this.index=direction===2?count-1-selected:
        bounce&&this.descending?2*count-(direction===3?2:1)-selected:selected
    }
    const hit=arpKey(f,held,this.index++)
    this.last=hit.pitch
    if(direction===3||direction===4){
      const size=fnValue(f,'range')*held.length*fnValue(f,'repeat')
      const period=2*(size-Number(direction===3))
      this.descending=period>0&&this.index%period>=size
    }
    return hit
  }
}
