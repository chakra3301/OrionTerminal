import type { MiniParameter } from './model'
export const defaultMini=[
  0,.5,0,0,0, 0,0,0, 1,0,0,0, 0,1,1,0,.5, 0,0,0,.5, .02,1,1,.05,
  0,.15,0, 0,.5,0,1,.5, 0,.5,.5,.5, 0,.3,.4,.1,.5,.5,
]

export const miniNames=[
  'Mode','Transpose','Slide','Wheel destination','Wheel amount',
  'Oscillator','Modifier','Noise','Cutoff','Resonance','Keyboard','Velocity',
  'Filter attack','Filter decay','Filter sustain','Filter release','Filter amount',
  'LFO shape','LFO target','LFO rate','LFO amount','Attack','Decay','Sustain','Release',
  'Distortion','Drive','Decimator','Delay','Delay time','Feedback','Delay filter','Delay mix',
  'Chorus','Chorus rate','Chorus depth','Chorus mix',
  'Phaser','Phaser speed','Phaser width','Phaser feedback','Phaser mix','Phaser frequency',
]
export const miniWaves=['Saw + Pulse','Saw + Saw','Pulse','Square + Saw','Square + Square',
  'SuperSaw','Bell','DeafSaw','Spread 1','Spread 2']
export const miniModes=['Poly','Mono','Lead']
export const isMiniParameter=(key:string):key is MiniParameter=>key==='wheel'||/^mini(?:[1-3]?\d|4[0-2])$/.test(key)
export const miniIndex=(key:MiniParameter)=>key==='wheel'?43:Number(key.slice(4))


export function miniTime(index:number,value:number) {
  const x=value
  if(index===12||index===21||index===13||index===22) {
    const tau=.003+5.677*x**3.73+.08*x*x*(1-x)**3
    if(index===12||index===21)return x===0?0:2.84*tau
    return tau
  }
  if(index===15||index===24)return .00226+.565*x**3.53
  // Glide follows the distance to the target key exponentially.
  if(index===2)return Math.min(.055,.125*x**4)
  return 0
}

export function miniRate(position:number) {
  // In quarter notes. The short dotted values occur between straight ones.
  return [.25,.375,.5,.75,1,2,4,8,16,32,64][Math.floor(position*10+.000001)]!
}

export function miniDelay(position:number) {
  return 1+Math.floor(position*3+.000001)
}

export function miniLabel(index:number,v:number) {
  if(index===1)return Math.round((v-.5)*24)+' st'
  if([2,12,13,15,21,22,24].includes(index)) {
    const t=miniTime(index,v)
    return t<1?Math.round(t*1000)+' ms':t.toFixed(2)+' s'
  }
  if(index===8)return Math.round(16*1250**v)+' Hz'
  if(index===19)return miniRate(v)+' beats'
  if(index===29)return miniDelay(v)+' steps'
  if(index===16||index===20)return Math.round((v*2-1)*100)+'%'
  return Math.round(v*100)+'%'
}
