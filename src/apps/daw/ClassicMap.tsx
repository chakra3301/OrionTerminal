import { useLayoutEffect, useRef, useState, type PointerEvent } from 'react'
import { Eraser, FolderOpen, Trash2 } from 'lucide-react'
import { beepImage, beepPixels, type BeepImage } from './classicImage'
import { readBitmap } from './formatsBeep'
import { Tool } from './controls'

const shades=[
  ['Center',247,233,0],['Left',239,0,0],['Right',0,236,0],['Blue range',234,240,250],['Erase',0,0,0],
] as const
async function imageFile(file:File) {
  if(file.size>8*1024*1024)throw new Error('Choose a BMP or PNG up to 8 MB.')
  const bytes=new Uint8Array(await file.arrayBuffer())
  const bmp=readBitmap(bytes)
  if(bmp)return bmp
  const view=new DataView(bytes.buffer)
  if(bytes.length<33||view.getUint32(0)!==0x89504e47||view.getUint32(4)!==0x0d0a1a0a||
    view.getUint32(8)!==13||view.getUint32(12)!==0x49484452)
    throw new Error('Use a PNG or a 16, 24 or 32 bit BMP up to 2048 × 256 and 131072 pixels.')
  const width=view.getUint32(16),height=view.getUint32(20)
  if(!width||!height||width>8192||height>8192||width*height>16*1024*1024)
    throw new Error('Choose a PNG up to 16 megapixels.')
  const bitmap=await createImageBitmap(new Blob([bytes],{type:'image/png'}))
  try{
    const w=Math.min(bitmap.width,512),h=Math.min(bitmap.height,128)
    const canvas=document.createElement('canvas')
    canvas.width=w;canvas.height=h
    const ctx=canvas.getContext('2d')!
    ctx.fillStyle='black';ctx.fillRect(0,0,w,h)
    ctx.drawImage(bitmap,0,0,w,h)
    const pixels=ctx.getImageData(0,0,w,h).data
    const rgb=new Uint8Array(w*h*3)
    for(let i=0;i<w*h;i++)rgb.set(pixels.subarray(4*i,4*i+3),3*i)
    return beepImage(w,h,rgb)
  }finally{bitmap.close()}
}
function draw(canvas:HTMLCanvasElement,pixels:Uint8Array){
  const {width,height}=canvas
  const ctx=canvas.getContext('2d')!
  const image=ctx.createImageData(width,height)
  for(let i=0;i<pixels.length/3;i++){
    image.data[4*i]=pixels[3*i]!
    image.data[4*i+1]=pixels[3*i+1]!
    image.data[4*i+2]=pixels[3*i+2]!
    image.data[4*i+3]=255
  }
  ctx.putImageData(image,0,0)
}
type Drag={id:number;x:number;y:number;pixels:Uint8Array}
type Props={image:BeepImage;save:(patch:BeepImage,reset?:boolean)=>void}
export function ClassicMap({image,save}:Props){
  const ref=useRef<HTMLCanvasElement>(null),file=useRef<HTMLInputElement>(null),drag=useRef<Drag|null>(null)
  const [shade,choose]=useState(0),[level,adjust]=useState(202),[error,warn]=useState('')
  const {width:w,height:h}=image
  useLayoutEffect(()=>{
    drag.current=null
    draw(ref.current!,beepPixels(image))
  },[image.rgb,w,h])
  const paint=(e:PointerEvent<HTMLCanvasElement>,start=false)=>{
    const target=e.currentTarget
    const box=target.getBoundingClientRect()
    const x=Math.min(w-1,Math.max(0,Math.floor((e.clientX-box.left)*w/box.width)))
    const y=Math.min(h-1,Math.max(0,Math.floor((e.clientY-box.top)*h/box.height)))
    if(start){
      if(drag.current)return
      e.preventDefault()
      target.setPointerCapture(e.pointerId)
      warn('')
      drag.current={x,y,id:e.pointerId,pixels:beepPixels(image)}
    }
    const d=drag.current
    if(d?.id!==e.pointerId)return
    const n=Math.max(1,Math.abs(x-d.x),Math.abs(y-d.y))
    const [,r,g,b]=shades[e.buttons&2?4:shade]!
    const rgb=[r,g,b].map(u=>Math.round(u*level/255))
    for(let i=0;i<=n;i++){
      const xx=Math.round(d.x+i*(x-d.x)/n),yy=Math.round(d.y+i*(y-d.y)/n)
      d.pixels.set(rgb,3*(yy*w+xx))
    }
    d.x=x;d.y=y
    draw(target,d.pixels)
  }
  const finish=(e:PointerEvent<HTMLCanvasElement>,cancel=false)=>{
    const d=drag.current
    if(d?.id!==e.pointerId)return
    drag.current=null
    if(cancel)draw(e.currentTarget,beepPixels(image))
    else save(beepImage(w,h,d.pixels))
  }
  return <div className="dw-beepmap">
    <div>
      <Tool title="Open PNG or BMP" onClick={()=>file.current?.click()}><FolderOpen size={14}/></Tool>
      <input ref={file} hidden type="file" aria-label="Open spectral image" accept=".png,.bmp" onChange={async e=>{
        const source=e.target.files?.[0]
        e.target.value=''
        if(!source)return
        warn('')
        try{
          const next=await imageFile(source)
          if(ref.current)save(next,true)
        }catch(e){if(ref.current)warn(e instanceof Error?e.message:'Could not read the image.')}
      }}/>
      {shades.map(([name,r,g,b],i)=><button key={name} title={name} aria-label={name}
        aria-pressed={shade===i} onClick={()=>choose(i)}>
        {i===4?<Eraser size={12}/>:<span style={{background:'rgb('+[r,g,b].join(',')+')'}}/>}
      </button>)}
      <input type="range" aria-label="Paint intensity" value={level} min={1} max={255}
        onChange={e=>adjust(+e.target.value)}/>
      <small>{w} × {h}</small>
      <Tool title="Clear image" onClick={()=>save(beepImage(w,h,new Uint8Array(w*h*3)))}><Trash2 size={13}/></Tool>
    </div>
    <canvas width={w} height={h} ref={ref} aria-label="Pitch map, high notes on top"
      title="Drag to paint. Right-drag to erase. Left to right sets the order of playback."
      onPointerDown={e=>paint(e,true)} onPointerMove={e=>paint(e)} onPointerUp={e=>finish(e)}
      onPointerCancel={e=>finish(e,true)} onLostPointerCapture={e=>finish(e,true)} onContextMenu={e=>e.preventDefault()}/>
    {error?<small role="alert">{error}</small>:<small>Red plays left · Green plays right · Yellow plays both</small>}
  </div>
}
