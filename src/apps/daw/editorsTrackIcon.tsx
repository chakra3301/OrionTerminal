import { AudioWaveform, CircleDot, Disc3, Drum, Guitar, Hand, KeyboardMusic, Mic, Music2, Piano, Radio, Sparkles, Spline, Waves, type LucideIcon } from 'lucide-react'

// Native project icon numbers. Unknown icons survive import and re-export.
export const icons:[number,string,LucideIcon][]=[
  [12,'Piano',Piano],[71,'Keyboard',KeyboardMusic],[14,'Bass',Guitar],[2,'Guitar',Guitar],
  [3,'Strings',Music2],[86,'Pad',Waves],[20,'Voice',Mic],[5,'Kick',CircleDot],[4,'Drums',Drum],
  [6,'Hats',Disc3],[132,'Clap',Hand],
  [79,'Percussion',Drum],[75,'Audio',AudioWaveform],[74,'Automation',Spline],[26,'Effects',Sparkles],
]
export function TrackIcon({id,size=12}:{id:number;size?:number}) {
  const Glyph=icons.find(([i])=>i===id)?.[2]??Radio
  return <Glyph size={size}/>
}
