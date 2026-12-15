import { beepImage, beepPixels, imageSize, type BeepImage } from './classicImage'
import type { ClassicPatch } from './classicSynth'

// The map is an embedded uncompressed Windows DIB. No names, paths,
// color profiles, palette data or trailing bytes are copied into sessions.
export function readBitmap(b:Uint8Array) {
  if(b.length<54||b[0]!==66||b[1]!==77)return
  const v=new DataView(b.buffer,b.byteOffset,b.length)
  const u=(i:number)=>v.getUint32(i,true)
  const w=v.getInt32(18,true),signed=v.getInt32(22,true),h=Math.abs(signed)
  const depth=v.getUint16(28,true),start=u(10),stride=4*Math.ceil(w*depth/32)
  if(!imageSize(w,h)||u(2)!==b.length||start!==54||u(14)!==40||v.getUint16(26,true)!==1||
    ![16,24,32].includes(depth)||u(30)!==0||stride*h!==b.length-start||
    (u(34)!==0&&u(34)!==stride*h))return
  const pixels=new Uint8Array(3*w*h)
  const expand=(n:number)=>((n&31)<<3)|((n&31)>>2)
  for(let y=0;y<h;y++){
    let from=start+stride*(signed<0?y:h-1-y)
    for(let x=0;x<w;x++,from+=depth/8){
      const to=(w*y+x)*3
      if(depth===16){
        const n=v.getUint16(from,true)
        pixels[to]=expand(n>>10)
        pixels[to+1]=expand(n>>5)
        pixels[to+2]=expand(n)
      }else{
        pixels[to]=b[from+2]!
        pixels[to+1]=b[from+1]!
        pixels[to+2]=b[from]!
      }
    }
  }
  return beepImage(w,h,pixels)
}

export function writeBitmap(image:BeepImage) {
  const {width:w,height:h}=image
  const rgb=beepPixels(image)
  const b=new Uint8Array(54+4*w*h)
  const v=new DataView(b.buffer)
  const word=(i:number,n:number)=>v.setUint32(i,n,true)
  b.set([66,77])
  word(2,b.length);word(10,54);word(14,40)
  word(18,w);word(22,h);word(26,0x200001);word(34,b.length-54)
  for(let i=0;i<w*h;i++){
    const from=3*(w*(h-1-Math.floor(i/w))+i%w)
    const at=54+4*i
    b[at]=rgb[from+2]!
    b[at+1]=rgb[from+1]!
    b[at+2]=rgb[from]!
  }
  return b
}

export function readBeep(b:Uint8Array):ClassicPatch|undefined {
  if(b.length<122)return
  const v=new DataView(b.buffer,b.byteOffset,b.length)
  const word=(i:number)=>v.getUint32(i*4,true)
  if(word(0)!==0||word(16)!==b.length-68||b.subarray(32,60).some(Boolean))return
  const image=readBitmap(b.subarray(68))
  if(!image)return
  const values=[(word(1)-1)/9999,(word(2)-1)/4095,...[3,4,5,6,7].map(word),(word(15)-1)/255]
  if(values.some(x=>x<0||x>1))return
  return {kind:'beepmap',name:'BeepMap',values,image}
}

export function writeBeep(p:ClassicPatch){
  const pixels=writeBitmap(p.image!)
  const bytes=new Uint8Array(68+pixels.length)
  const v=new DataView(bytes.buffer),values=p.values
  const word=(i:number,x:number)=>v.setUint32(i*4,Math.round(x),true)
  word(1,1+9999*values[0]!)
  word(2,1+4095*values[1]!)
  for(let i=3;i<=7;i++)word(i,values[i-1]!)
  word(15,1+255*values[7]!);word(16,pixels.length)
  bytes.set(pixels,68)
  return bytes
}
