// PanOMatic speed is a nonlinear free-running frequency. Interpolate the
// measured periods in log frequency so the same map works in both directions.
const rates=[
  [0,.0002687],[9000,.001472],[13750,.003535],[18000,.007802],[27000,.042667],
  [27500,.046964],[32000,.111934],[35500,.224],[38000,.369743],[40000,.557043],
  [41250,.722477],[42500,.940218],[45000,1.61237],[47000,2.51959],[48000,3.1695],
  [49000,4.00657],[50000,5.0936],[51000,6.5188],[52000,8.40791],[53000,10.9429],
  [54000,14.402],[55000,19.1985],
] as const
export function panRate(raw:number) {
  for(const [i,[x,hz]] of rates.entries()){
    if(x<raw)continue
    if(!i)return hz
    const [last,prev]=rates[i-1]!
    return prev*(hz/prev)**((raw-last)/(x-last))
  }
  return rates[rates.length-1]![1]
}
export function panSpeed(hz:number) {
  for(const [i,[x,next]] of rates.entries()){
    if(next<hz)continue
    if(!i)return x
    const [last,prev]=rates[i-1]!
    return last+(x-last)*Math.log(hz/prev)/Math.log(next/prev)
  }
  return rates[rates.length-1]![0]
}

export const limiterSizes=[161,168,169]
// The plugin's parameter order is also shared by automation clips,
// tick events, controller assignments and Patcher parameter links.
export const limiterKeys=[
  'limitGain','saturation','limitCeiling','limitAttack','attackCurve','limitRelease','releaseCurve','hold',
  'compThreshold','compRatio','compKnee','compAttack','compRelease','compCurve','compRms',
  'gateGain','gateThreshold','gateRelease',
]
export const limiterRanges=[
  [0,2000],[0,1000],[0,2000],[0,10000],[1,8],[0,10000],[1,8],[0,10000],[0,1000],
  [-1000,1000],[-1000,1000],[0,10000],[0,10000],[1,8],[0,10000],[0,1000],[0,1000],[0,10000],
] as const
export function limiterStateValid(view:DataView) {
  if(view.byteLength<4||limiterSizes[view.getUint32(0,true)-5]!==view.byteLength)return false
  for(const [i,[min,max]] of limiterRanges.entries()){
    const n=view.getInt32(4+4*i,true)
    if(n<min||n>max)return false
  }
  return true
}
export function decodeLimiterState(encoded:string) {
  if(typeof encoded!=='string'||![216,224,228].includes(encoded.length))return
  try{
    const data=Uint8Array.from(atob(encoded),c=>c.charCodeAt(0))
    if(limiterStateValid(new DataView(data.buffer)))return data
  }catch{return}
}

export function limiterRatio(n:number){
  const x=(51**Math.abs(n)-1)/50
  return n<0?1/(1+3*x):1+19*x
}
export function limiterAmount(ratio:number) {
  const x=ratio<1?(1/ratio-1)/3:(ratio-1)/19
  return Math.sign(ratio-1)*Math.log1p(50*x)/Math.log(51)
}
export const limiterMs=(n:number)=>2*(501**(n/10000)-1)
export const limiterTime=(ms:number)=>10000*Math.log1p(ms/2)/Math.log(501)
