import { type KeySignature, type Signature } from './editorsMeter'
import { type Project, type TimeMarker, uid } from './model'
import { safeName } from './formatsBinary'

const names=['C','C#','D','Eb','E','F','F#','G','Ab','A','Bb','B']
const keyName=(key:KeySignature)=>names[key.root]+' '+(key.minor?'minor':'major')

// The FL 20.9 / 21 exchange layouts predate key changes. Keep their key
// visible in other readers as ordinary, printable marker text.
export function flMarkerLabel(marker:TimeMarker) {
  return marker.key?'['+keyName(marker.key)+'] '+marker.name:marker.name
}

export function flMarkerName(marker:TimeMarker,label:string) {
  const key=/^\[([A-G])([#b]?) (minor|major)\](?: |$)/.exec(label)
  if(key){
    const root=(names.indexOf(key[1]!)+(key[2]==='#'?1:key[2]==='b'?-1:0)+12)%12
    marker.key={root,minor:key[3]==='minor'}
    label=label.slice(key[0].length)||keyName(marker.key)
  }
  marker.name=safeName(label)||marker.name
}

// In SMF the key is a signed count of sharps or flats, relative to C major
// or A minor. Use the nearer enharmonic equivalent when writing a pitch class.
export function midiKeyData(key:KeySignature) {
  const sf=(((key.root-(key.minor?9:0))*7+125)%12)-5
  return [255,89,2,sf&255,Number(key.minor)]
}
export const midiSignatureData=(s:Signature)=>[255,88,4,s.numerator,Math.log2(s.denominator),24,8]

export class MidiMarkers {
  private at=new Map<number,TimeMarker>()
  private named=new Set<TimeMarker>()
  private loop=false
  constructor(private project:Project,private warnings:Set<string>) {}
  // Conductor tracks can put the text before or after a key/time change.
  // Keep additional labels at the same tick as distinct cues.
  private marker(step:number,name:string,explicit=false) {
    let m=this.at.get(step)
    if(!m||explicit&&this.named.has(m)){
      const markers=this.project.markers??=[]
      if(markers.length>=1024){
        this.warnings.add('Only the first 1,024 MIDI markers were imported.')
        return
      }
      m={id:uid(),step,color:'#d4b673',name}
      markers.push(m)
      if(!this.at.has(step))this.at.set(step,m)
    }
    if(explicit){m.name=name;this.named.add(m)}
    return m
  }
  label(step:number,text:string) {
    const loop=!this.loop&&text.startsWith('[Loop] ')
    const name=safeName(loop?text.slice(7):text)
    if(!name)return
    const m=this.marker(step,name,true)
    if(m&&loop)m.songLoop=this.loop=true
  }
  signature(step:number,data:Uint8Array) {
    if(data.length<2||!data[0]||data[0]>32||data[1]!>5){
      this.warnings.add('An unsupported MIDI time signature was omitted.')
      return
    }
    const numerator=data[0],denominator=2**data[1]! as Signature['denominator']
    if(!step)this.project.signature=numerator===4&&denominator===4?undefined:{numerator,denominator}
    else {
      const m=this.marker(step,numerator+'/'+denominator)
      if(m)m.signature={numerator,denominator}
    }
  }
  key(step:number,data:Uint8Array) {
    const sf=(data[0]!<<24)>>24
    if(data.length!==2||sf< -7||sf>7||data[1]!>1){
      this.warnings.add('An unsupported MIDI key signature was omitted.')
      return
    }
    const minor=data[1]===1
    const key={root:(sf*7+(minor?9:0)+60)%12,minor}
    const m=this.marker(step,keyName(key))
    if(m)m.key=key
  }
}
