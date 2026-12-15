import type { SetValue } from './audioAutomation'
import type { DirectWavePatch, DirectWaveZone } from './formatsDirectWave'
import { clamp } from './model'

export const waveControls=[
  {key:'dw32',name:'Attack',reset:0},
  {key:'dw33',name:'Decay',reset:0},
  {key:'dw34',name:'Sustain',reset:1},
  {key:'dw35',name:'Release',reset:0},
] as const
export type WaveParameter=typeof waveControls[number]['key']
export const isWaveParameter=(s:string):s is WaveParameter=>/^dw3[2345]$/.test(s)
export const waveIndex=(key:WaveParameter)=>Number(key.slice(2))-32
export const waveValue=(patch:DirectWavePatch|undefined,key:WaveParameter)=>{
  const i=waveIndex(key)
  return patch?.zones[0]?.envelope[i]??waveControls[i]!.reset
}
export function setWaveControl(patch:DirectWavePatch,key:WaveParameter,value:number){
  const i=waveIndex(key)
  for(const zone of patch.zones)zone.envelope[i]=clamp(value,0,1)
}

type Point={time:number;value:number;jump:boolean}
export class WaveControls {
  private events=new Map<number,Point[]>()
  reset(){this.events.clear()}
  control(key:WaveParameter):SetValue {
    const i=waveIndex(key)
    return (position,time,jump)=>{
      let list=this.events.get(i)
      if(!list)this.events.set(i,list=[])
      if(list.length&&list.at(-1)!.time>time)list.length=0
      if(list.length>=65536)throw new Error('Reduce DirectWave envelope automation density.')
      list.push({time,value:clamp(position,0,1),jump})
    }
  }
  // Sample the program controls at note-on. Each unlinked stage keeps the
  // per-zone value, including different decays in velocity-switched layers.
  snapshot(time:number){
    if(!this.events.size)return
    const values:number[]=[]
    for(const [index,list] of this.events){
      let lo=0,hi=list.length
      while(lo<hi){
        const mid=(lo+hi)>>>1
        if(list[mid]!.time<=time)lo=mid+1
        else hi=mid
      }
      const a=list[lo-1],b=list[lo]
      if(a)values[index]=!b||b.jump?a.value:a.value+(b.value-a.value)*(time-a.time)/(b.time-a.time)
    }
    return values
  }
}

// E223 uses a 0–100 dial. Isolated ADSR measurements show a fourth-power
// time control and a linear sustain ramp squared at the output.
export function zoneEnvelope(z:Pick<DirectWaveZone,'envelope'>,values?:number[]){
  const v=(i:number)=>values?.[i]??z.envelope[i]!
  return {attack:10*v(0)**4,decay:10*v(1)**4,sustain:v(2)**2,release:10*v(3)**4}
}
