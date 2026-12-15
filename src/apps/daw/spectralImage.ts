import { clamp, type Channel } from './model'

// Columns advance in time. The bottom row is the fundamental. Each pixel
// stores a level and an optional signed frequency offset (1/8192 of a bin).
// Keep immutable planes in base64 so history shares them across knob moves.
export type SpectralImage={
  width:number; height:number; duration:number; kind:'image'|'audio'|'native'
  name:string; pixels?:string; source?:string; pitch:boolean
  start:number; end:number; loop:0|1|2; offset:number; speed:number; smooth:number
  gain:number; mix:number; sharp:number; curve:number; pitchCurve:number
  scale:number; mode:0|1|2|3; formant:number; formantMix:number; level:number
}
export const maxPixels=4*1024*1024
export const imageCurves=['Block','Cap','Bell','Linear','Cubic','Rise','Fall']
export const frequencyModes=['Octaves','Hz','Wide Hz','Unison']
export const loops=['One shot','Loop','Ping pong']

export function makeImage(width:number,height:number,name:string,kind:SpectralImage['kind']='image'):SpectralImage{
  return {width,height,name:name.slice(0,255),kind,pitch:false,duration:Math.min(300,Math.max(1/200,width/100)),
    start:0,end:1,loop:1,offset:0,speed:1,smooth:.12,sharp:0,gain:1,mix:1,curve:3,pitchCurve:3,
    scale:1,mode:1,formant:0,formantMix:0,level:1}
}
export function packPlanes(bytes:Uint8Array){
  const parts=[]
  for(let i=0;i<bytes.length;i+=24576)parts.push(btoa(String.fromCharCode(...bytes.subarray(i,i+24576))))
  return parts.join('')
}
export function unpackPlanes(image:SpectralImage) {
  const length=image.height*image.width*(image.pitch?3:1)
  if(!image.pixels||image.pixels.length!==Math.ceil(length/3)*4||length>maxPixels*3)return
  const raw=atob(image.pixels)
  if(raw.length!==length)return
  const out=new Uint8Array(length)
  for(let i=0;i<length;i++)out[i]=raw.charCodeAt(i)
  return out
}
export function packOffset(bytes:Uint8Array,at:number,bins:number){
  const offset=clamp(Math.round(bins*8192),-32768,32767)
  bytes[at]=offset&255
  bytes[at+1]=offset>>8
}
export function validImage(value:unknown):value is SpectralImage {
  const v=value as SpectralImage
  const range=(x:number,min=0,max=1)=>Number.isFinite(x)&&x>=min&&x<=max
  const index=(x:number,max:number)=>Number.isInteger(x)&&range(x,0,max)
  if(!v||!index(v.width,32768)||!index(v.height,516)||!v.width||!v.height||typeof v.pitch!=='boolean'||
    !['image','audio','native'].includes(v.kind)||typeof v.name!=='string'||v.name.length>255)return false
  const cells=v.height*v.width,bytes=cells*(v.pitch?3:1)
  if(cells>maxPixels)return false
  if(v.source!==undefined&&(typeof v.source!=='string'||!v.source||v.source.length>255||/[\\/:\x00-\x1f]/.test(v.source)))return false
  if(v.pixels!==undefined) {
    const digits=Math.ceil(bytes*4/3)
    if(typeof v.pixels!=='string'||v.pixels.length!==Math.ceil(bytes/3)*4||
      !/^[A-Za-z0-9+/]+$/.test(v.pixels.slice(0,digits))||v.pixels.slice(digits)!=='='.repeat(v.pixels.length-digits))return false
  } else if(!v.source)return false
  return range(v.duration,.001,300)&&range(v.offset)&&range(v.speed,-32,32)&&range(v.smooth)&&range(v.start)&&
    range(v.end)&&v.start<v.end&&index(v.loop,2)&&range(v.sharp,-1,1)&&range(v.gain,0,2)&&range(v.mix)&&
    index(v.curve,6)&&index(v.pitchCurve,6)&&index(v.mode,3)&&range(v.scale,-2,2)&&range(v.formant,-48,48)&&
    range(v.formantMix)&&range(v.level,0,4)
}

export function imageReferences(ch:Channel){
  return ch.additive?.parts.flatMap(({image},index)=>image?.source&&!image.pixels?
    [{id:'image:'+ch.id+':'+index,source:image.source,image,index}]:[])??[]
}
export function assignImage(channel:Channel,index:number,image:SpectralImage) {
  const part=channel.additive?.parts[index]
  if(!part?.image||part.image.pixels||part.image.source!==image.source||!image.pixels)return
  const {width,height,duration,kind,pitch,pixels}=image
  part.image={...part.image,width,height,duration,kind,pitch,pixels}
}

// Scrubbing past a loop boundary wraps, while the attack before a loop is
// played once. Running in reverse starts at the end when offset is zero.
export function imagePosition(time:number,start:number,end:number,loop:number,reverse:boolean) {
  const span=Math.max(.000001,end-start)
  if(!loop)return Math.min(1,Math.max(0,time))
  if(reverse?time>=start:time<=end)return time
  const t=(reverse?start-time:time-end)/span
  const f=t-Math.floor(t)
  const forward=loop===1||Math.floor(t)%2===1
  return (forward!==reverse)?start+span*f:end-span*f
}
