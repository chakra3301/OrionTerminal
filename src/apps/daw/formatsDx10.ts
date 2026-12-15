import { cycleLength, fmOperator, fmPatch } from './fm'
import { clamp } from './model'

// Fruity DX10's native event 213 has 23 signed 32-bit controls in version
// one. Version two keeps the same prefix. No extension bytes are retained.
function ratio(coarse:number,fine:number) {
  const multiples=Math.floor(40*coarse*coarse)*.5
  const offset=fine<.5?.1*fine*fine:fine<.525?.125:fine<.6?1/6:fine<.75?.25:fine<.84?1/3:.375
  return multiples+offset
}

// Fit the carrier brightness to the fundamental and first few overtones
// measured from isolated synthetic notes. Synthesize a fresh periodic wave.
function waveform(brightness:number) {
  const high=brightness**2
  const terms=[1,-.013-.806*high]
  for(let i=3;i<=10;i++)terms.push((i%2?1:-1)*.275*high*(3/i)**3)
  return Array.from({length:cycleLength},(_,i)=>{
    const t=2*Math.PI*i/cycleLength
    return clamp(terms.reduce((v,h,k)=>v+h*Math.sin(t*(k+1)),0),-1,1)
  })
}

export function readDx10(state:DataView) {
  const raw=(i:number)=>state.getInt32(i*4,true)
  if(!((state.byteLength===92&&raw(0)===1)||(state.byteLength===460&&raw(0)===2)))return
  for(let i=1;i<=21;i++)if(raw(i)<0 || raw(i)>65536)return
  if(Math.abs(raw(22))>4)return
  const knob=(i:number)=>raw(i)/65536
  // Native carrier levels follow exponential rates of e^(8-8a), e^(5-8d)
  // and e^(5-5r). Orion has a linear attack/release and one decay segment.
  const brightness=knob(12)
  const release=2*Math.exp(5*knob(3)-5)
  const carrier=fmOperator(1,1,{
    attack:1.65*Math.exp(8*knob(1)-8),release,decay:clamp(5*Math.exp(8*knob(2)-5),.001,12),
    sustain:knob(2)>=.99?1:0,wave:'Draw',points:waveform(brightness),
  })
  const mod=(offset:number)=>{
    const tuning=ratio(knob(offset),knob(offset+1))
    const start=knob(offset+2)**2
    const sustain=knob(offset+4)**2
    const peak=Math.max(start,sustain)
    const duration=clamp(5*Math.exp(7*knob(offset+3)-6),.001,12)
    return fmOperator(clamp(tuning,.125,32),0,{
      enabled:!!peak&&tuning>0,attack:peak>start?Math.min(8,duration/3):0,
      level:peak,decay:duration,sustain:peak?sustain/peak:0,release:2*Math.exp(5*knob(offset+5)-5),
    })
  }
  // The independent through path remains audible even at zero FM depth.
  const thru=knob(13)**2*.75
  const direct=fmOperator(clamp(ratio(knob(4),knob(5)),.125,32),thru,{
    enabled:!!thru && ratio(knob(4),knob(5))>0,
    attack:carrier.attack,decay:carrier.decay,sustain:carrier.sustain,release,
  })
  const fm=fmPatch([carrier,mod(4),mod(15),direct],[[2,1,1],[3,1,1]],{
    volume:Math.min(1,(.58+.42*brightness**2)*(1+thru)),
  })
  return {fm,release,shift:12*raw(22)}
}
