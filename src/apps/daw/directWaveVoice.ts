import { velocityGain } from './levels'
import { clamp } from './model'
import type { DirectWaveZone } from './formatsDirectWave'

// The instrument selects an inclusive MIDI range by truncating the normalized
// velocity. This differs from the rounded key used by the SF2 player.
export const waveVelocityKey=(velocity:number)=>clamp(Math.floor(velocity*127),0,127)

// FL's per-zone balance is sqrt(1±pan). Convert to the angle used by
// channelBalance, keeping the separate note and mixer pan stages intact.
export const wavePan=(pan:number)=>2/Math.PI*Math.asin(clamp(pan,-1,1))

// Isolated mono/stereo sine measurements, relative to the sample path.
// No matrix slot means a constant level. A connected bipolar amount has
// a cubic taper in either direction, with a silent midpoint.
export function waveGain(zone:DirectWaveZone,velocity:number) {
  if(velocity<=0)return 0
  if(zone.fixedVelocity)return 1.107
  const depth=Math.abs(2*(zone.velocityAmount??1)-1)
  return .5578*depth**3*velocityGain(velocity)
}

// The ramp is squared by passing it through two gain stages. Decay and
// release specify time for a full-scale change, so the respective lengths
// depend on sustain and the current level at note-off.
export function waveEnvelope(attack:number,decayTime:number,sustainGain:number) {
  if(attack>0)attack+=.001
  // With an attack, even zero decay reaches unity briefly. Keeping this
  // short transition separate prevents the ramp peaking at sustain.
  if(decayTime>0||attack>0)decayTime+=.001
  const sustain=Math.sqrt(clamp(sustainGain,0,1))
  const decay=attack+decayTime*(1-sustain)
  const level=(time:number)=>time<attack?time/attack:
    time<decay?1-(time-attack)/decayTime:sustain
  return {attack,hold:attack,decay,sustain,level}
}
