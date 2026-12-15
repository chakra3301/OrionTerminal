import { useEffect,useRef,useState } from 'react'
import { analyzerSize,analyzerSource } from './fxAnalyzer'
import type { Effect } from './model'

const format=(value:number)=>value<-95?'−∞':(value>0?'+':'')+value.toFixed(1)
const db=(x:number)=>20*Math.log10(x||1e-7)
const color=(db:number)=>db>=0?'#ff776e':db>=-6?'#f9b262':'#99dec0'

export function DbMeter({fx}:{fx:Effect}){
  const latest=useRef(fx),canvas=useRef<HTMLCanvasElement>(null),readout=useRef<HTMLOutputElement>(null)
  const held=useRef([-140,-140]),pointer=useRef<number|undefined>(undefined),[expanded,setExpanded]=useState(false)
  latest.current=fx
  const clear=()=>held.current.fill(-140)
  useEffect(()=>{
    const view=canvas.current!,info=readout.current!,ctx=view.getContext('2d')
    if(!ctx)return
    const trace=[new Float32Array(analyzerSize),new Float32Array(analyzerSize)] as const
    const peak=[-140,-140],rms=[-140,-140]
    const min=expanded?-24:-72,max=6
    const ticks=expanded?[-24,-21,-18,-15,-12,-9,-6,-3,0,3,6]:[-72,-60,-48,-36,-30,-24,-18,-12,-9,-6,-3,0,3,6]
    const toFraction=(v:number)=>expanded?(v-min)/(max-min):v< -18?(v-min)/108:.5+(v+18)/48
    const fromFraction=(f:number)=>expanded?min+f*(max-min):f<.5?min+108*f:(f-.5)*48-18
    let id=0,last=0
    function draw(now:number){
      id=requestAnimationFrame(draw)
      if(!ctx||document.hidden||now-last<23)return
      const elapsed=Math.min(1,(now-last)*.001);last=now
      const w=view.clientWidth,h=view.clientHeight
      if(w<130||h<100)return
      const scale=Math.min(2,devicePixelRatio)
      const width=Math.round(scale*w),height=Math.round(scale*h)
      if(view.width!==width||view.height!==height){view.width=width;view.height=height}
      ctx.setTransform(scale,0,0,scale,0,0)
      const input=analyzerSource(latest.current)
      if(input)input.samples(...trace)
      const top=38,bottom=h-29,span=bottom-top
      const y=(v:number)=>Math.max(top,Math.min(bottom,bottom-span*toFraction(v)))
      const step=Math.floor((w-82)/2),bar=Math.max(14,step-6)
      ctx.fillStyle='#14212b'
      ctx.fillRect(0,0,w,h)
      const gradient=ctx.createLinearGradient(0,bottom,0,top)
      gradient.addColorStop(0,'#549eb4')
      gradient.addColorStop(toFraction(-6),'#94debf')
      gradient.addColorStop(toFraction(-6),'#e99b52')
      gradient.addColorStop(toFraction(0),'#ffc875')
      gradient.addColorStop(toFraction(0),'#fa8075')
      gradient.addColorStop(1,'#ff5248')
      for(let i=0;i<2;i++){
        let sum=0,a=0
        if(input)for(const v of trace[i]!)if(Number.isFinite(v)){
          a=Math.max(a,Math.abs(v));sum+=v*v
        }
        const level=peak[i]=Math.max(-140,peak[i]!-32*elapsed,db(a))
        const average=rms[i]=Math.max(-140,rms[i]!-46*elapsed,db(Math.sqrt(sum/analyzerSize)))
        const hold=held.current[i]=Math.max(held.current[i]!,level)
        const x=44+step*i,mid=x+bar/2
        ctx.textAlign='center';ctx.fillStyle=color(hold)
        ctx.font='bold 18px ui-monospace,monospace'
        ctx.fillText(format(hold),mid,24)
        ctx.fillStyle='#0a1319';ctx.fillRect(x,top,bar,span)
        ctx.fillStyle=gradient
        ctx.globalAlpha=.52;ctx.fillRect(x,y(level),bar,bottom-y(level))
        ctx.globalAlpha=1;ctx.fillRect(x,y(average),bar,bottom-y(average))
        ctx.fillStyle='#0c17204d'
        for(let j=top;j<bottom;j+=4)ctx.fillRect(x,j,bar,1)
        if(hold>min){ctx.fillStyle=color(hold);ctx.fillRect(x,y(hold),bar,2)}
        ctx.fillStyle='#bbe0e7'
        ctx.font='11px ui-monospace,monospace'
        ctx.fillText((i?'R':'L')+' '+format(average),mid,h-10)
      }
      ctx.font='10px ui-monospace,monospace';ctx.textAlign='center'
      let prior=Infinity
      for(const tick of ticks){
        const line=Math.round(y(tick))
        if(prior-line<11&&tick!==0)continue
        prior=line
        ctx.fillStyle=tick>=0?color(tick):'#93abb7'
        ctx.fillText(String(tick),21,line+3)
        ctx.fillText(String(tick),w-21,line+3)
        ctx.fillStyle=tick===0?'#ff817d88':'#b0d0de2a'
        ctx.fillRect(34,line,w-68,1)
      }
      const point=pointer.current
      if(point!==undefined&&point>=top&&point<=bottom){
        ctx.fillStyle='#d5efffcc';ctx.fillRect(34,Math.round(point),w-68,1)
        info.value=format(fromFraction((bottom-point)/span))+' dB'
      }else info.value=input?'Peak hold  /  RMS':'Waiting for signal'
    }
    id=requestAnimationFrame(draw)
    return ()=>cancelAnimationFrame(id)
  },[expanded])
  return <div className="dw-analyzer">
    <div className="dw-studio-bar"><output ref={readout}/>
      <button type="button" className="dw-studio-action" aria-pressed={expanded}
        title="Zoom to the top 30 dB" onClick={()=>setExpanded(!expanded)}>Zoom</button>
      <button type="button" className="dw-studio-action" title="Reset peak holds" onClick={clear}>Reset</button>
    </div>
    <canvas ref={canvas} aria-label="Stereo level in decibels. Right-click to reset peaks."
      onContextMenu={e=>{e.preventDefault();clear()}}
      onPointerMove={e=>{pointer.current=e.clientY-e.currentTarget.getBoundingClientRect().top}}
      onPointerLeave={()=>{pointer.current=undefined}}/>
  </div>
}
