import { clamp, type Channel } from './model'
import type { SpectralImage } from './spectralImage'

export const imageParams=['offset','speed','mix','gain','formant','formantMix','scale','sharp','smooth','level','duration'] as const
export type ImageParam=typeof imageParams[number]
export type ImageTarget=`image${number}`
export const imageRanges:Record<ImageParam,readonly [string,number,number,number]>={
  offset:['Position',0,1,0],speed:['Speed',-32,32,1],mix:['Gain mix',0,1,1],gain:['Brightness',0,2,1],
  formant:['Formant',-48,48,0],formantMix:['Formant mix',0,1,0],scale:['Pitch scale',-2,2,1],
  sharp:['Sharp',-1,1,0],smooth:['Smooth',0,1,.12],level:['Level',0,4,1],duration:['Length',.001,300,2],
}
export const imageKey=(part:number,key:ImageParam):ImageTarget=>`image${part*16+imageParams.indexOf(key)}`
export function isImageTarget(k:string):k is ImageTarget{
  return /^image(?:[0-9]|10|1[6-9]|2[0-6])$/.test(k)
}
export function imageParameter(k:ImageTarget){
  const index=Number(k.slice(5)),part=index>>4
  return {part,key:imageParams[index%16]!}
}
export function imageModule(c:Channel|undefined,k:ImageTarget){
  return c?.voice==='additive'?c.additive?.parts[imageParameter(k).part]?.image:undefined
}
export function imageControl(k:ImageParam,x:number) {
  const [,min,max]=imageRanges[k]
  if(k==='speed')return .5+.5*Math.asinh(x*4)/Math.asinh(4*max)
  return k==='duration'?Math.log(x/min)/Math.log(max/min):(x-min)/(max-min)
}
export function imageScale(k:ImageParam,v:number) {
  const [,min,max]=imageRanges[k]
  const x=clamp(v,0,1)
  return clamp(k==='speed'?.25*Math.sinh((x*2-1)*Math.asinh(4*max)):
    k==='duration'?min*(max/min)**x:min+(max-min)*x,min,max)
}
export function imageValue(v:SpectralImage|undefined,target:ImageTarget,reset=false) {
  const {key}=imageParameter(target)
  return imageControl(key,v&&!reset?v[key]:imageRanges[key][3])
}
export function setImageControl(c:Channel,k:ImageTarget,value:number){
  const image=imageModule(c,k)
  if(!image)return
  const {key}=imageParameter(k)
  image[key]=Number(imageScale(key,value).toPrecision(9))
}
