import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import type { DawAudio } from './audio'
import type { Insert } from './model'
import { monitor } from './monitor'

export function meterPosition(db:number) {
  return Math.max(0,Math.min(1,(db+60)/66))**1.65
}
const ticks=[6,3,0,-3,-6,-9,-12,-15,-18,-24,-30,-36,-42,-48]
export function Meter({index,large=false,scale=large,wave=false}:{index:number;large?:boolean;scale?:boolean;wave?:boolean}) {
  return <div className={'dw-meter'+(large?' current':'')+(wave?' history':'')+(scale?' scaled':'')} data-meter={index}
    title={large?'Selected track · stereo peak dB':wave?'Stereo peak waveform':'Stereo peak meter'}>
    {scale&&<div className="dw-db">{ticks.map(db=>
      <span key={db} style={{bottom:meterPosition(db)*100+'%'}}>{db>0?'+'+db:db}</span>)}</div>}
    {wave?<canvas width="48" height="250" aria-label="Level history"/>:<>
      <span className="dw-vu"><i/><b/></span><span className="dw-vu"><i/><b/></span>
    </>}
    {large&&<output aria-label="Selected track peak" className="dw-peak">−∞</output>}
  </div>
}

function history(canvas:HTMLCanvasElement){
  const ctx=canvas.getContext('2d')
  if(!ctx)return
  const {width,height}=canvas,mid=width/2
  return (l:number,r:number)=>{
    ctx.drawImage(canvas,0,0,width,height-2,0,2,width,height-2)
    ctx.clearRect(0,0,width,2)
    const level=(v:number)=>mid*Math.min(1,Math.sqrt(v))
    ctx.fillStyle=l>1||r>1?'#ff8056':l>.7||r>.7?'#ffdf5c':'#b7ee72'
    ctx.fillRect(mid-level(l),0,Math.max(1,level(l)+level(r)),2)
  }
}

function pair(element:HTMLElement) {
  const sides=Array.from(element.querySelectorAll<HTMLElement>('.dw-vu'))
  const canvas=element.querySelector('canvas')
  const output=element.querySelector('output')
  return {index:Number(element.dataset.meter),output,paint:canvas&&history(canvas),sides:sides.map(side=>({
    cover:side.firstElementChild as HTMLElement,line:side.lastElementChild as HTMLElement,value:0,hold:0,until:0,
  }))}
}
// Keep headers, dock geometry and routing anchors for every bus. In large
// projects mount the faders, FX slots and controller subscriptions only near
// the viewport. Using the element bounds also covers sticky and grouped rows.
export function useStripWindow(body:RefObject<HTMLDivElement|null>,count:number,shown:boolean) {
  const [near,setNear]=useState(()=>new Set(Array.from({length:24},(_,i)=>i)))
  useLayoutEffect(()=>{
    const root=body.current?.querySelector<HTMLElement>('.dw-strips')
    if(!root||count<=48||!shown)return
    const observer=new IntersectionObserver(entries=>setNear(previous=>{
      const next=new Set(previous)
      let changed=false
      for(const entry of entries) {
        const index=Number((entry.target as HTMLElement).dataset.strip)
        if(entry.isIntersecting===next.has(index))continue
        changed=true
        if(entry.isIntersecting)next.add(index)
        else next.delete(index)
      }
      return changed?next:previous
    }),{root,rootMargin:'0px 260px'})
    root.querySelectorAll('[data-strip]').forEach(el=>observer.observe(el))
    return ()=>observer.disconnect()
  },[body,count,shown])
  return count<=48?undefined:near
}

export function useMeters(body:RefObject<HTMLDivElement|null>,audio:DawAudio,visible:boolean,signature:string,near?:Set<number>) {
  const watch=useRef<(()=>void)|undefined>(undefined)
  useEffect(()=>{
    const root=body.current
    if(!visible||!root)return
    const rows=new Map<Element,ReturnType<typeof pair>>()
    const mounted=new Set<Element>()
    const observer=new IntersectionObserver(entries=>{
      for(const entry of entries){
        if(entry.isIntersecting)rows.set(entry.target,pair(entry.target as HTMLElement))
        else rows.delete(entry.target)
      }
    },{root,threshold:0})
    watch.current=()=>{
      for(const el of mounted)if(!root.contains(el)){
        rows.delete(el)
        observer.unobserve(el)
        mounted.delete(el)
      }
      root.querySelectorAll('[data-meter]').forEach(el=>{
        if(mounted.has(el))return
        mounted.add(el)
        observer.observe(el)
      })
    }
    watch.current()
    let last=0
    function draw() {
      const now=performance.now(),playing=audio.monitoring()
      if(playing&&now-last<24)return
      const dt=Math.max(0,Math.min(1,(now-last)/1000))
      last=now
      for(const {index,sides,output,paint} of rows.values()) {
        const peaks=playing?audio.stereo(index):undefined
        if(playing)paint?.(peaks?.[0]??0,peaks?.[1]??0)
        for(let i=0;i<sides.length;i++) {
          const side=sides[i]!
          const v=peaks?.[i]??0
          side.value=playing?Math.max(v,side.value*.023**dt):0
          if(v>side.hold){side.hold=v;side.until=now+720}
          else if(side.until<now)side.hold=Math.max(side.value,side.hold*.05**dt)
          if(!playing)side.hold=0
          const level=meterPosition(20*Math.log10(Math.max(.000001,side.value)))
          const peak=meterPosition(20*Math.log10(Math.max(.000001,side.hold)))
          side.cover.style.transform='scaleY('+(1-level).toFixed(3)+')'
          side.line.style.bottom=peak>0?(peak*100).toFixed(2)+'%':'-4px'
          side.line.style.background=side.hold>1?'#ff703f':'#ffbc3f'
        }
        if(output){
          const max=Math.max(0,...sides.map(s=>s.hold))
          const text=max>.001?(20*Math.log10(max)).toFixed(1):'−∞'
          if(output.textContent!==text){
            output.textContent=text
            output.classList.toggle('over',max>1)
          }
        }
      }
    }
    const stop=monitor(audio,draw)
    return ()=>{stop();watch.current=undefined;observer.disconnect()}
  },[body,audio,visible,signature])
  useEffect(()=>{watch.current?.()},[near])
}

export function MixerWires({body,track,active,signature}:{
  body:RefObject<HTMLDivElement|null>;track:number;active:Insert;signature:string
}) {
  const ref=useRef<SVGSVGElement>(null)
  const n=active.noOutput?0:1
  const routes=track?[...n?[active.route??0]:[],...active.sends?.map(s=>s.insert)??[]]:[]
  const destinations=routes.join(',')
  useLayoutEffect(()=>{
    const svg=ref.current,wrapper=body.current
    const viewport=wrapper?.querySelector<HTMLElement>('.dw-strips')
    if(!svg||!wrapper||!viewport||!track)return
    const from=wrapper.querySelector<HTMLElement>('[data-strip="'+track+'"] .dw-send')
    if(!from)return
    const target=destinations.split(',').map(i=>wrapper.querySelector<HTMLElement>('[data-strip="'+i+'"] .dw-send'))
    const lines=svg.querySelectorAll('path')
    const update=()=>{
      const area=svg.getBoundingClientRect()
      const anchor=(node:HTMLElement)=>{
        const r=node.getBoundingClientRect()
        return r.left+r.width*.5-area.left
      }
      const left=wrapper.querySelector<HTMLElement>('.dw-strip.master')?.getBoundingClientRect()
      const x=Math.max((left?.right??0)-area.left,anchor(from))
      target.forEach((node,i)=>{
        if(!node)return
        const end=anchor(node)
        const y=Math.max(5,Math.min(19,Math.abs(end-x)/4))
        lines[i]?.setAttribute('d','M'+x+' 0 C'+x+' '+y+' '+end+' '+y+' '+end+' 0')
      })
    }
    update()
    const observer=new ResizeObserver(update)
    observer.observe(viewport)
    observer.observe(from)
    viewport.addEventListener('scroll',update,{passive:true})
    return ()=>{observer.disconnect();viewport.removeEventListener('scroll',update)}
  },[body,track,destinations,signature])
  return <svg className="dw-mix-wires" ref={ref} aria-hidden="true">
    {routes.map((id,i)=><path key={id} className={i<n?'main':active.sends?.[i-n]?.amount?'send':'sidechain'}/>)}
  </svg>
}
