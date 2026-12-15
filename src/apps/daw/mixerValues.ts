import { isSend } from './audioRouting'
import { decodeTarget, level, normalized, type Target } from './automation'
import { controls } from './fx'
import { faderGain } from './levels'
import { faderPosition } from './mixerTools'

export type ValueScale={name:string;lower:number;upper:number;read:(native:number)=>number;write:(amount:number)=>number}
const identity=(x:number)=>x

// Keep the same law as automation and hardware links. Copying pan to a filter
// carries the dial position, while typing a value can use engineering units.
export function valueScales(target:Target['target']):ValueScale[]{
  const d=decodeTarget(target)
  const scales:ValueScale[]=[]
  const native=(name:string)=>scales.push({name,lower:level(target,0),upper:level(target,1),read:identity,write:identity})
  if(d?.kind==='mixer'&&(d.key==='volume'||isSend(d.key))){
    const read=(v:number)=>20*Math.log10(faderGain(v))
    scales.push({name:'dB',lower:-Infinity,upper:read(1.25),read,write:faderPosition})
  } else if((d?.kind==='mixer'||d?.kind==='channel')&&(d.key==='pan'||d.key==='separation')){
    scales.push({name:d.key==='pan'?'Pan % · L / R':'Width % · split / merge',lower:-100,upper:100,read:x=>100*x,write:x=>x/100})
  } else if(d?.kind==='mixer'&&d.key.endsWith(':frequency')||d?.kind==='channel'&&d.key==='cutoff')native('Hz')
  else if(d?.kind==='mixer'&&d.key.endsWith(':gain'))native('dB')
  else if(d?.kind==='global'&&d.key==='tempo')native('BPM')
  else if(d?.kind==='global'&&d.key==='masterPitch'||d?.kind==='channel'&&d.key==='bend')native('Semitones')
  else if(d?.kind==='effect'&&d.key!=='enabled'&&d.key!=='mix'){
    const control=controls(d.effect,.5)[d.key]
    if(control?.unit&&!control.choices&&!control.display&&control.unit!=='%')native(control.unit)
  }
  scales.push({name:'Percent',lower:0,upper:100,read:x=>100*normalized(target,x),write:x=>level(target,x/100)},
    {name:'Normalized',lower:0,upper:1,read:x=>normalized(target,x),write:x=>level(target,x)})
  return scales
}

export const numericText=(n:number)=>Number.isFinite(n)?String(+n.toPrecision(8)):n<0?'−∞':'∞'
export function readTypedValue(scale:ValueScale,raw:string){
  let text=raw.trim().replace('−','-').replace(',','.')
  let multiplier=1
  if(scale.name==='Hz'&&/k(?:hz)?$/i.test(text)){
    text=text.replace(/k(?:hz)?$/i,'').trim()
    multiplier=1000
  }else if(scale.name==='Percent'||scale.name.includes('%'))text=text.replace(/%$/,'').trim()
  else if(text.toLowerCase().endsWith(scale.name.toLowerCase()))text=text.slice(0,-scale.name.length).trim()
  if(scale.lower===-Infinity&&/^-(∞|inf(inity)?)$/i.test(text))return scale.write(-Infinity)
  if(!/^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/.test(text))return
  const v=Number(text)*multiplier
  if(!Number.isFinite(v)||v<scale.lower||v>scale.upper)return
  const result=scale.write(v)
  return Number.isFinite(result)?result:undefined
}
