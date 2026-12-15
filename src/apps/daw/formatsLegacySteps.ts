import { uid, type Channel, type Pattern } from './model'
import { bassPreset, defaultTransistor } from './transistor'
import { cloneOsc3, defaultOsc3 } from './synth'

// Modern 64-bit hosts carry dummy Wasp modules. Their state remains
// opaque in source copies. This editable fallback is an original patch.
export function waspFallback(plugin:string,warnings:Set<string>) {
  const settings=cloneOsc3(defaultOsc3)
  Object.assign(settings.oscillators[0]!,{wave:'Saw',coarse:-12,level:.49})
  Object.assign(settings.oscillators[1]!,{wave:'Square',coarse:-12,fine:-6,level:.24})
  Object.assign(settings.oscillators[2]!,{wave:'Triangle',coarse:-24,level:.27})
  warnings.add(plugin+' uses a substitute Three Oscillator patch. Only a source copy keeps the original generator settings.')
  return settings
}

// TS404 is an older two-oscillator engine. Preserve E210 in source copies
// and offer an editable acid voice for playback and rebuilt exports.
export function ts404Fallback(channel:Channel,data:DataView,warnings:Set<string>) {
  if(![132,140].includes(data.byteLength)||Math.abs(data.getInt32(0,true))>48)return false
  const patch=defaultTransistor()
  const tone=bassPreset(3)
  tone.name='TS404 approximation'
  patch.tones[patch.selected]=tone
  channel.transistor=patch
  warnings.add('TS404 uses an approximate Transistor Bass tone. Source copies keep the original TS404 state.')
  return true
}

interface Step {on?:boolean;pitch?:number;velocity?:number}

// In FL 11 a channel's step rows follow a pattern selector in the rack.
// The low byte is a zero-based step. Pitch and level survive even after a
// hit is switched off, so only explicit E91 on-steps can generate notes.
export class LegacySteps {
  private count=0
  private rows=new Map<number,Map<string,Map<number,Step>>>()

  read(pattern:number,channel:string,id:number,value:number) {
    if(pattern<1||pattern>1024)return
    const channels=this.rows.get(pattern)??new Map<string,Map<number,Step>>()
    const row=channels.get(channel)??new Map<number,Step>()
    const index=value&255,amount=value>>>8
    let step=row.get(index)
    if(!step){
      if(++this.count>250_000)throw new Error('Too many legacy FL step records.')
      step={}
      this.rows.set(pattern,channels)
      channels.set(channel,row)
      row.set(index,step)
    }
    if(id===91)step.on=amount===1
    if(id===92&&amount<=127)step.pitch=amount
    if(id===72&&amount<=128)step.velocity=amount/128
  }

  apply(patternFor:(n:number)=>Pattern,bar:number,remaining:number,referenced:Set<string>,warnings:Set<string>) {
    let count=0
    for(const [number,channels] of this.rows) {
      let pattern:Pattern|undefined,occupied:Set<string>|undefined
      for(const [channel,row] of channels) {
        for(const [start,step] of row)if(step.on) {
          pattern??=patternFor(number)
          occupied??=new Set(pattern.notes.map(n=>n.channel))
          // Never double-play a rack row already expanded to E224 notes.
          if(occupied.has(channel))continue
          if(++count>remaining)throw new Error('Too many FL notes.')
          referenced.add(channel)
          const id=uid()
          pattern.notes.push({id,rackStep:id,channel,start,length:1,pitch:step.pitch??60,velocity:step.velocity??100/128})
          pattern.length=Math.max(pattern.length,Math.ceil((start+1)/bar)*bar)
        }
      }
    }
    if(count)warnings.add('FL 11 step hits use estimated pitch and velocity. Check their playback in the Channel rack.')
    return count
  }
}
