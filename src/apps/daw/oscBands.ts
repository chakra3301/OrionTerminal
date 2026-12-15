import { stereoFrame } from './waveFft'

// Build a one-cycle table from the harmonics below Nyquist. The saw
// starts on the half-cell of the source grid and its upper harmonics
// follow a sinc envelope. Never quantize a high note to the next octave.
const size=4096
let frame:ReturnType<typeof stereoFrame>|undefined
const cache=new Map<string,Float32Array>()
export function harmonicCycle(square:boolean,steps:number){
  const count=Math.max(1,Math.min(1023,Math.floor(.5/steps)))
  const key=Number(square)+':'+count
  const found=cache.get(key)
  if(found)return found
  const sine=new Float64Array(count+1),cosine=new Float64Array(count+1)
  for(let n=1;n<=count;n+=square?2:1){
    const a=Math.PI*n/2048
    const offset=a*.995
    const y=(square?4:-2)*Math.sin(a)/(Math.PI*n*a)
    sine[n]=y*Math.cos(offset)
    cosine[n]=y*Math.sin(offset)
  }
  const table=(frame??=stereoFrame(size)).periodic(sine,cosine)
  if(cache.size>=128)cache.delete(cache.keys().next().value!)
  cache.set(key,table)
  return table
}
