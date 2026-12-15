import { useEffect,useRef,useState } from 'react'
import { analyzerSize as n,analyzerSource,spectrum } from './fxAnalyzer'
import type { Effect } from './model'
import { settings } from './fx'

const channels=['#97e9c7','#94bdf9']
const decibels=(x:number)=>x>=.00001?+(20*Math.log10(x)).toFixed(1)+' dB':'−∞ dB'
const bound=(x:number)=>Math.max(0,Math.min(x,1))

export function Analyzer({fx}:{fx:Effect}){
  const canvas=useRef<HTMLCanvasElement>(null),readout=useRef<HTMLOutputElement>(null)
  const pointer=useRef<number|null>(null)
  const [frozen,setFrozen]=useState(false)
  const current=useRef(fx)
  current.current=fx
  const p=settings(fx)
  const legacy=fx.type==='spectroman'
  const speed=legacy?p('uiSpeed'):100
  const mode=legacy?p('view')===1?1:4:p('view')
  const gain=2**((p('amp')-64)/16),scale=p('scale')/64
  const stereo=p('stereo'),peaks=p('peaks'),hann=p('windowing')
  useEffect(()=>{
    const display=canvas.current!,info=readout.current!
    const ctx=display.getContext('2d')
    if(!ctx||frozen)return
    const left=new Float32Array(n),right=new Float32Array(n)
    const fft=spectrum(),bins=[new Float32Array(n/2),new Float32Array(n/2)]
    const hold=[new Float32Array(n/2),new Float32Array(n/2)]
    const traces=[left,right]
    const labels=['Oscilloscope','Spectrum','Peak and RMS','Stereo field','Sonogram']
    let frame=0,last=-100,ready=false
    const draw=(now:number)=>{
      frame=requestAnimationFrame(draw)
      if(now-last<Math.max(15,3000/speed))return
      last=now
      const source=analyzerSource(current.current)
      const w=display.clientWidth,h=display.clientHeight
      if(w<16||h<16)return
      if(display.width!==w||display.height!==h){display.width=w;display.height=h;ready=false}
      const grid='#8cb0c629'
      const clear=()=>{ctx.fillStyle='#14212c';ctx.fillRect(0,0,w,h)}
      if(!source||mode!==4||!ready)clear()
      if(!source){info.value='Start playback to monitor this slot';ready=false;return}
      ready=true
      const {rate}=source
      source.samples(left,right)
      const count=stereo?2:1
      if(!stereo)for(let i=0;i<n;i++)left[i]=(left[i]! + right[i]!)*.5
      if(mode!==4){
        ctx.fillStyle=grid
        for(let i=1;i<12;i++)ctx.fillRect(Math.round(w*i/12),0,1,h)
        for(let i=1;i<8;i++)ctx.fillRect(0,Math.round(h*i/8),w,1)
      }
      let peak=0
      const stats=traces.map(x=>{
        let max=0,power=0
        for(const v of x){max=Math.max(max,Math.abs(v));power+=v*v}
        peak=Math.max(peak,max)
        return [max,Math.sqrt(power/x.length)] as const
      })
      info.value=labels[mode]+'  ·  '+decibels(peak)+' peak'
      if(mode===0){
        const visible=Math.max(64,Math.round(n*Math.min(1,scale/2)))
        let start=n-visible
        for(let i=start;i>Math.max(0,start-450);i--){
          if(left[i]!>=0&&left[i-1]!<0){start=i;break}
        }
        for(let c=0;c<count;c++){
          ctx.beginPath();ctx.strokeStyle=channels[c]!;ctx.lineWidth=1.25
          for(let j=0;j<visible;j++){
            const u=(c+.5-.46*gain*traces[c]![j+start]!)/count
            ctx.lineTo(w*j/(visible-1),h*u)
          }
          ctx.stroke()
        }
        info.value+='  ·  '+(1000*visible/rate).toFixed(1)+' ms'
      }else if(mode===2){
        for(let c=0;c<count;c++){
          const [max,rms]=stats[c]!
          const y=(c+.5)*h/count
          const width=(v:number)=>bound(1+20*Math.log10(v*gain+1e-9)/72)*(w-32)
          const gradient=ctx.createLinearGradient(0,0,w,0)
          gradient.addColorStop(0,'#5096bb');gradient.addColorStop(.76,'#73deb0')
          gradient.addColorStop(.94,'#ffdc88');gradient.addColorStop(1,'#ff8379')
          ctx.fillStyle=gradient
          ctx.globalAlpha=.52;ctx.fillRect(14,y-13,width(max),30)
          ctx.globalAlpha=1;ctx.fillRect(14,y-13,width(rms),30)
          ctx.fillStyle='#dbe9f1'
          ctx.fillText((stereo?c?'R':'L':'Mono')+'  '+decibels(rms)+' RMS   '+decibels(max)+' peak',14,y-23)
          for(const tick of [-60,-48,-36,-24,-12,-6,0])ctx.fillText(String(tick),10+(w-32)*(1+tick/72),y+31)
        }
      }else if(mode===3){
        const r=.46*Math.min(w,h),k=r*gain
        let ll=0,rr=0,lr=0
        ctx.strokeStyle='#435968'
        ctx.beginPath();ctx.arc(w/2,h/2,r,0,Math.PI*2);ctx.stroke()
        ctx.fillStyle='#a0eccd80'
        for(let j=0;j<n;j++){
          const x=left[j]!,y=right[j]!
          ll+=x*x;rr+=y*y;lr+=x*y
          ctx.fillRect(w/2+(x-y)*k*.5,h/2-(x+y)*k*.5,1.6,1.6)
        }
        info.value+='  ·  Correlation '+(lr/Math.sqrt(ll*rr+1e-12)).toFixed(3)
      }else{
        const maxHz=Math.min(rate/2,20000*Math.max(.02,scale))
        const hz=(u:number)=>20*(maxHz/20)**u
        const index=(u:number)=>Math.min(n/2-1,Math.max(1,Math.round(hz(u)*n/rate)))
        if(mode===4)ctx.drawImage(display,-2,0)
        for(let c=0;c<count;c++){
          const row=bins[c]!,memory=hold[c]!
          fft(traces[c]!,row,!!hann)
          const top=h*c/count
          const len=mode===4?Math.ceil(h/count):Math.min(n/2,Math.floor(w/4))
          for(let i=0;i<len;i++){
            let mag=0
            const a=index(i/len),b=index((i+1)/len)
            for(let j=a;j<=b;j++)mag=Math.max(mag,row[j]!)
            const v=bound(1+20*Math.log10(gain*mag+1e-10)/90)
            if(mode===4){
              ctx.fillStyle='hsl('+(212-184*v)+' 75% '+(10+65*v)+'%)'
              ctx.fillRect(w-2,Math.ceil(top)+len-1-i,2,1)
            }else{
              const x=i*w/len,height=h/count
              ctx.fillStyle=channels[c]!
              ctx.fillRect(x,top+height*(1-v),w/len-1,height*v)
              if(peaks){
                memory[i]=Math.max(v,memory[i]! - .006)
                ctx.fillStyle='#ffc888'
                ctx.fillRect(x,top+height*(1-memory[i]!),w/len-1,1)
              }
            }
          }
        }
        if(pointer.current!==null)info.value+='  ·  '+Math.round(hz(pointer.current))+' Hz'
      }
    }
    frame=requestAnimationFrame(draw)
    return ()=>cancelAnimationFrame(frame)
  },[mode,gain,scale,stereo,peaks,hann,frozen,speed])
  return <div className="dw-analyzer">
    <div className="dw-studio-bar"><output ref={readout}/>
      <button type="button" className="dw-studio-action" aria-pressed={frozen} onClick={()=>setFrozen(!frozen)}>
        {frozen?'Resume':'Freeze'}</button></div>
    <canvas ref={canvas} aria-label="Slot analyzer" onPointerMove={e=>{
      const b=e.currentTarget.getBoundingClientRect()
      pointer.current=mode===4?1-(((e.clientY-b.top)/b.height)*(stereo?2:1))%1:bound((e.clientX-b.left)/b.width)
    }} onPointerLeave={()=>{pointer.current=null}}/>
  </div>
}
