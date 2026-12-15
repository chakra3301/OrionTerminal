import { memo, useLayoutEffect, useRef } from 'react'
import { rowOf, type Item } from './editorsTimeline'
import type { Pattern, TimeMarker } from './model'

// The overview stays a single bitmap even with large imported arrangements.
// Keep playback and scroll position in the separate CSS thumb.
export const Overview=memo(function Overview({items,patterns,pixels,width,markers}:{
  markers?:TimeMarker[];items:Item[];patterns:Map<string,Pattern>;pixels:number;width:number
}) {
  const canvas=useRef<HTMLCanvasElement>(null)
  useLayoutEffect(()=>{
    const el=canvas.current
    const ctx=el?.getContext('2d')
    if(!el||!ctx)return
    const scale=el.width/width
    ctx.clearRect(0,0,el.width,el.height)
    let min=Infinity,max=-Infinity
    for(const item of items) {
      min=Math.min(min,rowOf(item))
      max=Math.max(max,rowOf(item))
    }
    const rows=max+1-min
    const h=el.height/Math.max(3,rows)
    const offset=rows<3?(el.height-h*rows)/2:0
    for(const item of items) {
      if(item.muted)continue
      ctx.fillStyle='pattern' in item?patterns.get(item.pattern)?.color??'#92b9cd':'source' in item?'#ce99bb':'#a4e8c3'
      ctx.fillRect(Math.round(item.start*scale),Math.floor((rowOf(item)-min)*h+offset),Math.max(.75,item.length*scale-.7),Math.ceil(h))
    }
    ctx.fillStyle='#ffbe72'
    if(markers)for(const m of markers)if(!m.pattern) {
      const x=m.step*scale
      ctx.beginPath()
      ctx.moveTo(x-6,0)
      ctx.lineTo(x+6,0)
      ctx.lineTo(x,9)
      ctx.fill()
    }
  },[items,patterns,pixels,width,markers])
  return <canvas aria-hidden="true" className="daw-ed-overview-score" ref={canvas} width={Math.min(8192,pixels*2)} height={26}/>
})
