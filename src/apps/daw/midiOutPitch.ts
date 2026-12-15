import type { Channel } from './model'

// A hardware or plugin note carries an integer key. Send only the residual
// fraction of its tuning on the channel's pitch wheel.
export function midiTuning(ch:Channel){
  return ch.tune+(ch.sampler?.fine??0)/100+(60-(ch.sampler?.root??60))
}
export function midiFraction(ch:Channel){
  const pitch=midiTuning(ch)
  return pitch-Math.round(pitch)
}
