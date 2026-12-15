// Pixels are normalized to row-major RGB, with the highest row at y=0.
// Base64 keeps image edits independent from the session's sample library.
export type BeepImage={width:number;height:number;rgb:string}
export function imageSize(w:number,h:number) {
  return Number.isInteger(w)&&Number.isInteger(h)&&w>0&&w<=2048&&h>0&&h<=256&&w*h<=131072
}
export function isBeepImage(image?:BeepImage):image is BeepImage {
  return !!image&&imageSize(image.width,image.height)&&typeof image.rgb==='string'&&
    image.rgb.length===4*image.width*image.height&&/^[A-Za-z0-9+/]+$/.test(image.rgb)
}
export function beepImage(width:number,height:number,pixels:Uint8Array):BeepImage {
  if(!imageSize(width,height)||pixels.length!==3*width*height)throw new Error('Invalid image dimensions.')
  let raw=''
  for(let i=0;i<pixels.length;i+=8192)raw+=String.fromCharCode(...pixels.subarray(i,i+8192))
  return {width,height,rgb:btoa(raw)}
}
export function beepPixels(image:BeepImage){
  return Uint8Array.from(atob(image.rgb),c=>c.charCodeAt(0))
}
export const beepPrograms=['Satin ribbon','Rising light','Falling harp','Split orbit','Pulse train','Crystal path']
const cache=new Map<number,BeepImage>()
export function beepPreset(n:number) {
  const cached=cache.get(n)
  if(cached)return cached
  const w=96,h=32
  const pixels=new Uint8Array(w*h*3)
  const mark=(x:number,y:number,r:number,g:number,b=0)=>{
    if(y<0||y>=h)return
    pixels.set([r,g,b],(h-1-Math.round(y))*w*3+3*x)
  }
  for(let x=0;x<w;x++){
    const t=x/w,angle=Math.PI*2*t,curve=Math.sin(angle)
    if(n===0) {
      mark(x,7,196,196)
      mark(x,17+1.3*curve,105,134)
      mark(x,24-curve,84,57)
    }else if(n===1){
      const rise=t*t*(3-2*t)
      mark(x,2+24*rise,221,140)
      mark(x,4+23*rise,124,184)
    }else if(n===2){
      const k=Math.floor(x/12)
      mark(x,29-[0,4,7,9,12,16,19,21][k]!,242-16*(x%12),204-11*(x%12))
    }else if(n===3) {
      mark(x,15+11*curve,220,46)
      mark(x,15-11*curve,46,220)
    }else if(n===4){
      if(x%12<7)mark(x,x%24<7?8:18,230,221)
      if(x%24<4)mark(x,23,98,106)
    }else{
      mark(x,5,156,156)
      mark(x,13+8*Math.sin(2*angle),91,117)
      mark(x,22+6*Math.cos(3*angle),113,76)
    }
  }
  const image=beepImage(w,h,pixels)
  if(Number.isInteger(n)&&n>=0&&n<beepPrograms.length)cache.set(n,image)
  return image
}
