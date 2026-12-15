import { eqFrequency, eqPosition } from './insertEq'
import { limiterAmount, limiterRatio, panRate, panSpeed } from './fxDynamics'
import { clamp, type EffectType } from './model'

export type Conversion={harmonicRange?:[number,number];level?:'input'|'ceiling'|'threshold'|'trim';dynamics?:'saturation'|'gateGain'|'compRatio'|'softClip'|'stereoOffset';scale:number;bias?:number;rate?:boolean;filter?:'cutoff'|'q';roomDry?:number}

// Imported envelopes connect raw knob positions. Persist the scale only,
// never a cached position, so moves and pastes use the edited level.
export const controlDials={
  input:{scale:1,level:'input'},ceiling:{scale:1,level:'ceiling'},
  threshold:{scale:1,level:'threshold'},trim:{scale:1,level:'trim'},
  saturation:{scale:1,dynamics:'saturation'},gateGain:{scale:1,dynamics:'gateGain'},
  compRatio:{scale:1,dynamics:'compRatio'},
  softClip:{scale:1,dynamics:'softClip'},
  stereoOffset:{scale:1,dynamics:'stereoOffset'},
} as const satisfies Record<string,Conversion>
export type ControlDial=keyof typeof controlDials

const rateRange=Math.log(panRate(55000)/panRate(0))
// Fruity Limiter stores the input in 0..2000 and thresholds in 0..1000.
// Orion exposes dB, so a linear sweep through a plugin control is nonlinear
// in the editor. Zero is a distinct silence position in each format.
const trimScale={input:[7,2,-80,18.1],ceiling:[3,2,-80,12.1],threshold:[7,1,-80,0],trim:[11,1.25,-60,12]} as const
export function effectScale(type:EffectType,key:string):Conversion{
  if(type==='stereo'&&key==='width')return {scale:-.75,bias:.875}
  if(type==='stereo'&&key==='delay')return controlDials.stereoOffset
  if((type==='stereo'||type==='clipper')&&key==='trim')return {scale:1,level:'trim'}
  if(type==='clipper'&&key==='threshold')return {scale:1,dynamics:'softClip'}
  if(type==='limiter'){
    if(key==='limitGain')return {scale:1,level:'input'}
    if(key==='limitCeiling')return {scale:1,level:'ceiling'}
    if(key==='saturation'||key==='gateGain'||key==='compRatio')return {scale:1,dynamics:key}
    if(key==='compThreshold'||key==='gateThreshold')return {scale:1,level:'threshold'}
  }
  return {scale:1}
}
export function fromWire(p:number,c:Conversion) {
  if(c.dynamics==='stereoOffset')return .5+Math.sign(p-.5)*Math.expm1(Math.log(1001)*Math.abs(2*p-1))/2000
  if(c.dynamics==='softClip')return 1+20*Math.log10((1+126*p)/128)/43
  if(c.dynamics==='compRatio')return clamp(Math.log(limiterRatio(2*p-1)*4)/Math.log(80),0,1)
  if(c.dynamics==='saturation')return .5*(3**p-1)
  if(c.dynamics==='gateGain')return (7**p-1)/6
  if(c.level){
    if(p<=0)return 0
    const [base,max,low,high]=trimScale[c.level]
    const db=20*Math.log10(Math.expm1(Math.log(base)*max*p)/(base-1))
    return clamp((db-low)/(high-low),0,1)
  }
  if(c.filter==='cutoff')return clamp(Math.log(eqFrequency(p)/20)/Math.log(1000),0,1)
  if(c.filter==='q')return clamp(Math.log((.1+18.9*p)/.35)/Math.log(12/.35),0,1)
  if(c.roomDry!==undefined)return p?clamp(p/(p+c.roomDry),0,1):0
  if(c.rate)return clamp(Math.log(panRate(p*55000)/panRate(0))/rateRange,0,1)
  return clamp(p*c.scale+(c.bias??0),0,1)
}
export function toWire(p:number,c:Conversion) {
  if(c.dynamics==='stereoOffset')return .5+.5*Math.sign(p-.5)*Math.log1p(Math.abs(p-.5)*2000)/Math.log(1001)
  if(c.dynamics==='softClip')return clamp((128*10**(43*(p-1)/20)-1)/126,0,1)
  if(c.dynamics==='compRatio')return clamp(.5+.5*limiterAmount(.25*80**p),0,1)
  if(c.dynamics==='saturation')return Math.log1p(2*p)/Math.log(3)
  if(c.dynamics==='gateGain')return Math.log1p(6*p)/Math.log(7)
  if(c.level){
    if(p<=0)return 0
    const [base,max,low,high]=trimScale[c.level]
    return clamp(Math.log1p((base-1)*10**((low+p*(high-low))/20))/(max*Math.log(base)),0,1)
  }
  if(c.filter==='cutoff')return eqPosition(20*1000**p)
  if(c.filter==='q')return (.35*(12/.35)**p-.1)/18.9
  if(c.rate)return clamp(panSpeed(panRate(0)*Math.exp(p*rateRange))/55000,0,1)
  return clamp((p-(c.bias??0))/c.scale,0,1)
}
