/** Raw independent-grain controls. Convert to/from normalized values only at automation boundaries. */
export type GranularPatch={values:number[];regions?:number[]}
export type GranularParameter=`grain${number}`
export const grainNames=['Attack','Hold','Grain spacing','Wave spacing','LFO depth','LFO speed','Scatter','Pan','Loop','Freeze','Start','Transient hold','Transients','Key mapping']
// Host knob bounds from normalized clip sweeps. Event 223 instead uses
// the integer knobs stored in the instrument. Older patches can exceed the
// visible range, so keep the original integers when the knob is untouched.
export const grainMin=[50,0,125,-1000,0,0,0,0,0,0,0,0,0,0]
export const grainMax=[500,500,1000,1000,384,200,256,64,1,1,4096,500,2,3]
const grainRawMax=[1000,1000,1000,1000,1000,1000,1024,64,1,1,4096,1000,2,3]
export const grainKeys=['Pitch','Percent','Step','Transient']
export const grainModes=['Off','Regions','Detect']
export const defaultGranular=():GranularPatch=>({values:[204,50,611,611,0,180,0,0,0,0,0,228,0,0]})
export const cloneGranular=(p:GranularPatch):GranularPatch=>({values:p.values.slice(),regions:p.regions?.slice()})
export function isGranularParameter(s:string):s is GranularParameter{return /^grain(?:[0-9]|1[0-3])$/.test(s)}
export function grainIndex(s:GranularParameter){return Number(s.slice(5))}
export function isGranularPatch(data:unknown):data is GranularPatch{
  const p=data as GranularPatch
  return !!p&&Array.isArray(p.values)&&p.values.length===14&&
    (p.regions===undefined||Array.isArray(p.regions)&&p.regions.length<=512&&p.regions.every((t,i)=>Number.isFinite(t)&&t>=0&&t<=86400&&(!i||t>=p.regions![i-1]!)))&&
    p.values.every((n,i)=>Number.isInteger(n)&&n>=(i===3?-1000:0)&&n<=grainRawMax[i]!)
}
export function grainValue(p:GranularPatch,i:number){
  return Math.min(1,Math.max(0,(p.values[i]!-grainMin[i]!)/(grainMax[i]!-grainMin[i]!)))
}
export function grainControl(p:GranularPatch,i:number,x:number){
  if(Number.isInteger(i)&&i>=0&&i<14&&Number.isFinite(x))
    p.values[i]=Math.round(grainMin[i]!+Math.min(1,Math.max(0,x))*(grainMax[i]!-grainMin[i]!))
}
export const grainPresets=['Natural','Half time','Double time','Reverse','Frozen chord','Shimmer','Crumble','Beat grid']
export function grainPreset(index:number){
  const p=defaultGranular()
  const programs:Record<number,number>[]=[{},{3:410},{2:413},{3:-611,10:4070},{9:1,10:1300,7:64},{0:126,1:70,2:590,3:120,4:80,5:140,7:48},{0:107,1:165,2:690,3:260,6:112,7:32},{0:155,1:125,8:1,12:2,13:2}]
  Object.assign(p.values,programs[index])
  return p
}
