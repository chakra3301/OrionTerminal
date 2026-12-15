import { clamp } from './model'
import { makeImage, maxPixels, packOffset, packPlanes, type SpectralImage } from './spectralImage'
import { rememberReference } from './formatsReference'

const decoder=new TextDecoder('windows-1252')

// Optional tail of a Harmor part, following the 26 shaping maps. Some
// old or stripped states end before it. Read only within this part's view.
export function harmonicImage(data:DataView,at:number,get:(index:number)=>number,cached?:SpectralImage) {
  const int=(i:number)=>data.getInt32(i,true)
  if(data.byteLength<at+48||int(at)!==0)return
  const source=int(at+4),loop=int(at+8),width=int(at+40),height=int(at+44)
  const length=width*height
  if((source!==0&&source!==1)||width<1||height<1||width>32768||height>516||length>maxPixels)return
  const begin=data.getFloat64(at+16,true),finish=data.getFloat64(at+24,true)
  const v=makeImage(width,height,'Embedded spectrum',source?'audio':'native')
  // Retain headroom for dense imported spectra and stacked unison.
  v.level=.5/Math.max(1,Math.abs(get(11)*get(12))/1250000)
  v.duration=clamp(source?(width-2)*256/44100:width*.1,.001,300)
  if(loop===0||loop===2)v.loop=loop
  if(Number.isFinite(begin)&&begin>=0&&begin<width)v.start=begin/width
  if(Number.isFinite(finish)&&finish>0&&finish<=width&&finish/width>v.start)v.end=finish/width
  v.smooth=clamp(get(82)/1000,0,1)
  v.offset=clamp(get(83)/1048576,0,1)
  v.speed=clamp(get(84)/10000*2**clamp(get(85)/10000,-8,8),-32,32)
  v.sharp=clamp(get(86)/1000,-1,1)
  v.curve=clamp(get(87),0,6)
  v.gain=clamp(get(88)/500,0,2)
  v.mix=clamp(get(89)/1000,0,1)
  v.mode=clamp(get(90),0,3) as 0|1|2|3
  v.pitchCurve=clamp(get(91),0,6)
  v.scale=clamp(get(92)/1000,-2,2)
  v.formant=clamp(get(93)/100,-48,48)
  v.formantMix=clamp(get(94)/1000,0,1)
  if(cached&&cached.width===width&&cached.height===height)return {...cached,...v,pitch:cached.pitch,name:cached.name}
  let pos=at+48
  if(source===1){
    if(pos>=data.byteLength)return
    let n=data.getUint8(pos++)
    if(n===255){
      if(data.byteLength<pos+4)return
      n=int(pos);pos+=4
    }
    if(n<1||n>4096||n>data.byteLength-pos)return
    const path=decoder.decode(new Uint8Array(data.buffer,data.byteOffset+pos,n)).split('\0',1)[0]!
    const name=path.split(/[\\/]/).at(-1)
    if(!name||name.length>255||/[\x00-\x1f:]/.test(name)||!name.includes('.'))return
    v.source=v.name=name
    rememberReference(v,path)
    return v
  }
  const planes:number[]=[]
  for(let i=0;i<3;i++){
    if(pos+4>data.byteLength)return
    const n=int(pos);pos+=4
    if((n!==0&&n!==length)||4*n>data.byteLength-pos)return
    planes.push(n?pos:0)
    pos+=4*n
  }
  const [brightness,freq]=planes
  if(!brightness&&!freq)return
  v.pitch=!!freq
  const packed=new Uint8Array(length*(v.pitch?3:1))
  // Older monochrome planes use signed normalised intensity. Later
  // resynthesis records hold a fractional byte value for each level.
  let min=0,max=0
  if(brightness)for(let i=0;i<length;i++){
    const n=data.getFloat32(brightness+i*4,true)
    if(!Number.isFinite(n))return
    min=Math.min(min,n);max=Math.max(max,n)
  }
  const signed=min<0&&min>=-1.001&&max<=1.001
  for(let i=0;i<length;i++){
    const n=brightness?data.getFloat32(brightness+4*i,true):255
    packed[i]=clamp(Math.round(signed?128*(1+n):n),0,255)
    if(freq){
      const pitch=data.getFloat32(freq+4*i,true)
      if(!Number.isFinite(pitch))return
      packOffset(packed,length+2*i,pitch)
    }
  }
  v.pixels=packPlanes(packed)
  return v
}
