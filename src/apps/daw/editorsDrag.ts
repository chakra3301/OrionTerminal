import type { PointerEvent as Pointer } from 'react'
import { drag } from './controls'

/** Scroll only after crossing the visible edge. The last pointer can be held
 * still outside the viewport and the edit continues at a bounded rate. */
export function dragAcross(e:Pointer,viewport:HTMLElement,move:(dx:number,dy:number,event:PointerEvent)=>void,
  end?:()=>void, vertical=true,pan?:(distance:number)=>boolean,horizontal=true){
  const node=e.currentTarget
  const initialX=viewport.scrollLeft,initialY=viewport.scrollTop
  const rect=viewport.getBoundingClientRect()
  const right=rect.left+viewport.clientWidth,bottom=rect.top+viewport.clientHeight
  let frame=0,time=0,last:PointerEvent,dx=0,dy=0
  const advance=()=>move(last.clientX-e.clientX+viewport.scrollLeft-initialX,last.clientY-e.clientY+viewport.scrollTop-initialY,last)
  const speed=(distance:number)=>Math.sign(distance)*Math.min(1100,90+Math.abs(distance)*7)
  const tick=(now:number)=>{
    frame=0
    if(!node.isConnected||!node.hasPointerCapture(e.pointerId)||!document.hasFocus())return
    const dt=Math.max(1/240,Math.min(.05,(now-time)/1000))
    time=now
    const x=viewport.scrollLeft,y=viewport.scrollTop
    if(pan) {
      if(!pan(dx*dt))return
    } else {
      viewport.scrollBy(Math.round(dx*dt),Math.round(dy*dt))
      if(x===viewport.scrollLeft&&y===viewport.scrollTop)return
    }
    advance()
    frame=requestAnimationFrame(tick)
  }
  drag(e,(_x,_y,event)=>{
    last=event
    dx=horizontal?speed(event.clientX<rect.left?event.clientX-rect.left:Math.max(0,event.clientX-right)):0
    dy=vertical?speed(event.clientY<rect.top?event.clientY-rect.top:Math.max(0,event.clientY-bottom)):0
    if(!dx&&!dy){cancelAnimationFrame(frame);frame=0}
    else if(!frame){time=performance.now();frame=requestAnimationFrame(tick)}
    advance()
  },()=>{
    cancelAnimationFrame(frame)
    end?.()
  })
}
