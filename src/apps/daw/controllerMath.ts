// Timing and transfer functions fit to independent controller sweeps in
// 44.1 kHz renders. The same helpers drive the screen traces and DSP.
export function controlShape(x:number,tension:number) {
  if(Math.abs(tension)<.000001)return x
  const scale=.1*(1001**Math.abs(tension)-1)
  return tension<0?((scale+1)**x-1)/scale:1-((scale+1)**(1-x)-1)/scale
}
export function controllerPeriod(speed:number,ppq=960) {
  return Math.max(3,Math.round(.128*ppq*(1001**(speed/65536)-1)))/ppq
}
export function controllerVolume(x:number) {
  return Math.sign(x)*(6**Math.abs(x)-1)/5
}
export function controllerDecay(n:number,bpm=120) {
  return .00032*bpm*(10001**(n/128)-1)
}
export function lfoWave(position:number,shape:number){
  const x=position-Math.floor(position)
  if(shape===1)return 1-Math.abs(1-((2*x+.5)%2))
  if(shape===2)return x<.5?1:0
  if(shape===3)return x
  if(shape===4){
    const value=Math.sin(63.143*Math.floor(position)+.17)*12362.254
    return value-Math.floor(value)
  }
  return .5+.5*Math.sin(Math.PI*2*x)
}
