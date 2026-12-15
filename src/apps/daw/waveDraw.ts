import { clamp } from './model'
import { type Samples, type Span, type Wave } from './waveData'
import { stereoFrame } from './waveFft'

const N=1024
export function spectrumAnalyzer(wave:Wave) {
  const frame=stereoFrame(N),db=new Float32Array(N/2)
  return (center:number)=>{
    const bins=frame.analyze(wave,center)
    for(let i=0;i<db.length;i++)db[i]=10*Math.log10(Math.max(1e-12,bins[i]!))
    return db
  }
}

const palette=[[12,15,24],[35,24,55],[94,24,67],[181,39,59],[244,91,32],[255,193,60],[255,253,199]]
const colors=Array.from({length:256},(_,i)=>{
  const v=i/255*(palette.length-1)
  const index=Math.min(palette.length-2,Math.floor(v))
  return palette[index]!.map((start,k)=>Math.round(start+(palette[index+1]![k]!-start)*(v-index)))
})
function spectral(ctx:CanvasRenderingContext2D,wave:Wave,[a,b]:Span,w:number,h:number) {
  const canvas=document.createElement('canvas')
  canvas.width=Math.min(1280,Math.ceil(w))
  canvas.height=Math.min(512,Math.ceil(h))
  const pixels=canvas.getContext('2d')!
  const img=pixels.createImageData(canvas.width,canvas.height)
  const bins=Array.from({length:canvas.height+1},(_,y)=>Math.min(N/2-1,Math.floor((1-y/canvas.height)**2*(N/2))))
  const sample=spectrumAnalyzer(wave)
  for(let x=0;x<canvas.width;x++) {
    const data=sample(Math.floor(a+x/canvas.width*(b-a)))
    for(let y=0;y<canvas.height;y++) {
      let peak=-120
      for(let k=bins[y+1]!;k<=bins[y]!;k++) peak=Math.max(peak,data[k]!)
      const color=colors[clamp(Math.round((peak+90)*255/90),0,255)]!
      const pos=(y*canvas.width+x)*4
      img.data[pos]=color[0]!
      img.data[pos+1]=color[1]!
      img.data[pos+2]=color[2]!
      img.data[pos+3]=255
    }
  }
  pixels.putImageData(img,0,0)
  ctx.drawImage(canvas,0,0,w,h)
  ctx.font='10px system-ui'
  let last=-1
  for (const freq of [10000,5000,2000,1000,500,100]) {
    if (freq>=wave.rate/2)continue
    const y=(1-Math.sqrt(freq*2/wave.rate))*h
    if(y<last+14)continue
    last=y
    ctx.fillStyle='#080919ae'
    ctx.fillRect(1,y-9,40,12)
    ctx.fillStyle='#f0e9e2'
    ctx.fillText(freq>=1000?freq/1000+' kHz':freq+' Hz',5,y)
  }
}

const blockSize=256
const summaries=new WeakMap<Samples,Float32Array>()
function summary(data:Samples) {
  const old=summaries.get(data)
  if (old) return old
  const out=new Float32Array(Math.floor(data.length/blockSize)*2)
  for (let i=0;i<out.length;i+=2) {
    const start=i*blockSize/2
    let min=Infinity,max=-Infinity
    for(let j=start; j<start+blockSize;j++) {
      const v=data[j]!
      if(v<min)min=v
      if(v>max)max=v
    }
    out[i]=min
    out[i+1]=max
  }
  summaries.set(data,out)
  return out
}

function amplitude(ctx:CanvasRenderingContext2D,data:Samples,[a,b]:Span,w:number,h:number) {
  const stride=(b-a)/w
  const y=(n:number)=>h*(.5-.48*clamp(n,-1,1))
  ctx.beginPath()
  if (stride<2) {
    for(let i=a;i<b;i++)ctx.lineTo((i-a)/stride,y(data[i]!))
    ctx.stroke()
    if(stride<=.25){
      ctx.fillStyle='#f5ce8d'
      for(let i=a;i<b;i++)ctx.fillRect((i-a)/stride-1.5,y(data[i]!)-1.5,3,3)
    }
    return
  }
  const peaks=stride>blockSize*2?summary(data):null
  for(let x=0;x<w;x++) {
    let start=Math.floor(a+x*stride)
    const end=Math.min(b,Math.floor(a+(x+1)*stride))
    let lo=Infinity,hi=-Infinity
    while (start<end) {
      if (peaks && start%blockSize===0 && start+blockSize<=end) {
        const k=start*2/blockSize
        lo=Math.min(lo,peaks[k]!)
        hi=Math.max(hi,peaks[k+1]!)
        start+=blockSize
      } else {
        const n=data[start++]!
        lo=Math.min(lo,n)
        hi=Math.max(hi,n)
      }
    }
    ctx.moveTo(x+.5,y(hi)-.35)
    ctx.lineTo(x+.5,y(lo)+.35)
  }
  ctx.stroke()
}

type Mode='wave'|'spectrum'|'overview'
export function drawWave(node:HTMLCanvasElement,wave:Wave,span:Span,mode:Mode) {
  const w=node.clientWidth,h=node.clientHeight
  const ctx=node.getContext('2d')
  if (!ctx || !w || !h) return
  const ratio=Math.min(devicePixelRatio || 1,2)
  node.width=w*ratio
  node.height=h*ratio
  ctx.scale(ratio,ratio)
  if (mode==='spectrum') return spectral(ctx,wave,span,w,h)
  if (mode==='overview') {
    ctx.strokeStyle='#97a9bc'
    amplitude(ctx,wave.left,span,w,h)
    return
  }
  for(const [ch,label] of [[wave.left,'L'],[wave.right,'R']] as const) {
    ctx.fillStyle='#61707c75'
    ctx.fillRect(0,h/4,w,1)
    ctx.strokeStyle='#d1dceb'
    amplitude(ctx,ch,span,w,h/2)
    ctx.fillStyle='#152232ce'
    ctx.fillRect(4,4,15,14)
    ctx.fillStyle='#c9d4e0'
    ctx.font='10px system-ui'
    ctx.fillText(label,8,14)
    ctx.translate(0,h/2)
    ctx.fillStyle='#18212a'
    ctx.fillRect(0,0,w,1)
  }
}
