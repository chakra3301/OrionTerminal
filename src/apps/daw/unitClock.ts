import type { Score } from './audioPlan'
import type { TempoMap } from './tempo'

// Instruments and mixer inserts share one musical clock. Each cue describes the
// first frame of up to 512 samples. Keep only the clock and meter on a context,
// never an entire score or a reference to project audio.
export type UnitClock=Pick<Score,'clock'|'meter'> & {cycle?:number[]}
const sessions=new WeakMap<BaseAudioContext,UnitClock>()

export function unitClock(score:Score,loop:boolean):UnitClock{
  const {clock,meter,span}=score
  const start=span.repeat??span.start
  return {clock,meter,cycle:loop?[start/4,span.end/4,clock.time(start),clock.time(span.end)]:undefined}
}

export function bindUnitClock(ctx:BaseAudioContext,score:Score,loop:boolean){
  sessions.set(ctx,unitClock(score,loop))
}

export function insertClock(ctx?:BaseAudioContext,clock?:TempoMap){
  const run=ctx&&sessions.get(ctx)
  return run?.clock===clock?run:undefined
}

export function clockCue({clock,meter,cycle}:UnitClock,step:number){
  const {signature,start,index}=meter.at(step)
  const position=[Math.max(10,Math.min(522,clock.bpm(step))),step/4,clock.time(step),
    signature.numerator,signature.denominator,start/4,index]
  if(cycle)position.push(...cycle)
  return position
}
