import { clamp } from './model'
import { imageFromRgba } from './spectralAnalysis'
import { makeImage, maxPixels, packPlanes, type SpectralImage } from './spectralImage'

export function drawSpectrum(canvas:HTMLCanvasElement,width:number,height:number,bytes:Uint8Array,pitch=false) {
  const w=Math.min(1600,width),h=Math.min(600,height)
  if(w!==canvas.width)canvas.width=w
  if(h!==canvas.height)canvas.height=h
  const ctx=canvas.getContext('2d')
  if(!ctx)return
  const image=ctx.createImageData(w,h)
  const plot=image.data
  // Retain short transients when a long spectrum is reduced to screen size.
  for(let x=0;x<width;x++)for(let y=0;y<height;y++){
    const index=4*((h-1-Math.floor(y*h/height))*w+Math.floor(x*w/width))
    let val=bytes[x*height+y]!
    if(pitch){
      const at=width*height+2*(x*height+y)
      const shift=((bytes[at]!|bytes[at+1]!<<8)<<16>>16)/8192
      val=val?clamp(128+shift*128,0,255):0
    }
    if(plot[index+3]!>=val)continue
    plot[index+3]=val
    if(pitch){
      plot[index]=Math.max(0,val-96)*2
      plot[index+1]=Math.min(255,310-Math.abs(val-128)*2)
      plot[index+2]=Math.max(0,256-val)
    } else {
      plot[index]=clamp(2.5*val-90,16,255)
      plot[index+1]=clamp(2.7*val-290,42,255)
      plot[index+2]=clamp(155-Math.abs(val-100)*.8+Math.max(0,val-218)*4,34,255)
    }
  }
  ctx.putImageData(image,0,0)
}

export function paintImage(bytes:Uint8Array,width:number,height:number,from:[number,number],to:[number,number],level:number,radius:number) {
  const [x,y]=from,dx=to[0]-x,dy=to[1]-y
  const count=Math.max(1,Math.abs(dx),Math.abs(dy))
  for(let i=0;i<=count;i++){
    const col=Math.round(x+i*dx/count),row=Math.round(y+i*dy/count)
    if(col<0||col>=width)continue
    for(let j=Math.max(0,row-radius);j<=Math.min(height-1,row+radius);j++){
      const n=col*height+j
      bytes[n]=level
      if(bytes.length>width*height){
        const at=width*height+2*n
        bytes[at]=0
        bytes[at+1]=0
      }
    }
  }
}
export function blankImage(){
  const v=makeImage(256,64,'New spectrum')
  v.duration=2
  v.pixels=packPlanes(new Uint8Array(v.width*v.height))
  return v
}
export function imageTransform(v:SpectralImage,pixels:Uint8Array,action:'reverse'|'flip'|'normalize'|'pitch'){
  const {width,height,pitch}=v
  const count=width*height
  if(action==='pitch')return {...v,pitch:false,pixels:packPlanes(pixels.subarray(0,count))}
  const out=new Uint8Array(pixels.length)
  let factor=1
  if(action==='normalize'){
    let peak=1
    for(let i=0;i<count;i++)peak=Math.max(peak,pixels[i]!)
    factor=255/peak
  }
  for(let x=0;x<width;x++)for(let y=0;y<height;y++){
    const k=x*height+y
    const i=(action==='reverse'?width-1-x:x)*height+(action==='flip'?height-1-y:y)
    out[i]=Math.round(factor*pixels[k]!)
    if(pitch){
      out[count+2*i]=pixels[count+2*k]!
      out[count+2*i+1]=pixels[count+2*k+1]!
    }
  }
  return {...v,pixels:packPlanes(out)}
}
export async function importPicture(file:File){
  if(!file.size||file.size>24*1024*1024)throw Error('Choose a picture up to 24 MiB.')
  const url=URL.createObjectURL(file)
  try{
    const pic=new Image()
    pic.src=url
    await pic.decode()
    const height=Math.min(516,pic.naturalHeight)
    const width=Math.min(32768,pic.naturalWidth,Math.floor(maxPixels/height))
    if(!width||!height)throw Error('Empty picture.')
    const canvas=document.createElement('canvas')
    canvas.width=width
    canvas.height=height
    const ctx=canvas.getContext('2d',{willReadFrequently:true})
    if(!ctx)throw Error('Canvas unavailable.')
    ctx.drawImage(pic,0,0,width,height)
    return imageFromRgba(ctx.getImageData(0,0,width,height).data,width,height,file.name)
  } finally{URL.revokeObjectURL(url)}
}
