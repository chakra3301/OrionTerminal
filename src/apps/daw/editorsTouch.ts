import { useEffect, useRef, type PointerEvent as Pointer } from 'react'

type Touch=Pointer<HTMLDivElement>
type Position={x:number;y:number}
type Rectangle=Position&{width:number;height:number}
export type Pinch={start:Position;center:Position;zoom:number;rows:number}

const distance=(a:Position,b:Position)=>Math.hypot(a.x-b.x,a.y-b.y)
const center=(a:Position,b:Position)=>({x:(a.x+b.x)/2,y:(a.y+b.y)/2})
const angle=(a:Position,b:Position)=>Math.atan2(b.y-a.y,b.x-a.x)
const location=(e:{clientX:number;clientY:number}):Position=>({x:e.clientX,y:e.clientY})

export function pinch(a:Position,b:Position,c:Position,d:Position):Pinch {
  const delta=angle(c,d)-angle(a,b)
  const rotation=Math.atan2(Math.sin(delta),Math.cos(delta))
  const start=distance(a,b),end=distance(c,d)
  return {start:center(a,b),center:center(c,d),
    zoom:start<28||Math.abs(end-start)<4?1:end/start,
    rows:start<28||Math.abs(rotation)<.08?1:Math.exp(rotation)}
}
export function corners(a:Position,b:Position) {
  const dx=b.x-a.x,dy=b.y-a.y
  if(Math.abs(dx)<20||Math.abs(dy)<20||dx*dy>=0)return
  return {zoom:dx<0,area:{x:Math.min(a.x,b.x),y:Math.min(a.y,b.y),width:Math.abs(dx),height:Math.abs(dy)}}
}

type Actions={
  occupied:boolean
  tap:(event:Touch,double:boolean)=>void
  draw:(event:Touch)=>void
  scroll:(dx:number,dy:number)=>void
  pinch:(gesture:Pinch)=>void
  fit:()=>void
  box:(rect?:Rectangle,action?:'zoom'|'select')=>void
}
type Gesture={join:(event:Touch)=>void;cancel:()=>void}

// Draw mode only. Delay the first edit until we can distinguish navigation
// from drawing. Other tools still take immediate single-touch input.
export function useEditorTouch() {
  const current=useRef<Gesture|undefined>(undefined)
  const previous=useRef<{time:number;at:Position}|undefined>(undefined)
  useEffect(()=>()=>current.current?.cancel(),[])
  return (e:Touch,actions:Actions)=>{
    if(e.pointerType!=='touch')return false
    e.preventDefault()
    e.currentTarget.setPointerCapture(e.pointerId)
    if(current.current) {
      current.current.join(e)
      return true
    }
    if(!e.isPrimary)return true
    const at=location(e),now=performance.now(),id=e.pointerId
    const double=!!previous.current&&now-previous.current.time<365&&distance(at,previous.current.at)<19
    previous.current=undefined
    const saved:Touch={...e,currentTarget:e.currentTarget,preventDefault:()=>{}}
    const points=new Map([[id,at]])
    let start:Position|undefined,second:number|undefined,stationary=true,pan:Position|undefined
    let region:ReturnType<typeof corners>,timer=0
    let frame=0
    let gesture:Pinch|undefined
    const flush=()=>{
      if(frame)cancelAnimationFrame(frame)
      if(gesture)actions.pinch(gesture)
      frame=0
      gesture=undefined
    }
    const cleanup=()=>{
      clearTimeout(timer)
      if(frame)cancelAnimationFrame(frame)
      current.current=undefined
      window.removeEventListener('pointermove',move,true)
      window.removeEventListener('pointerup',end,true)
      window.removeEventListener('pointercancel',end,true)
      window.removeEventListener('blur',cancel)
    }
    const cancel=()=>{
      cleanup()
      if(region)actions.box()
    }
    function move(ev:PointerEvent) {
      if(!points.has(ev.pointerId))return
      const p=location(ev)
      const old=points.get(ev.pointerId)!
      points.set(ev.pointerId,p)
      if(pan) {
        actions.scroll(old.x-p.x,old.y-p.y)
        return
      }
      if(start&&second!==undefined) {
        const a=points.get(id)!,b=points.get(second)!
        if(stationary&&Math.max(distance(at,a),distance(start,b))<6)return
        clearTimeout(timer)
        stationary=false
        if(region) {
          const next=corners(a,b)
          if(next){region=next;actions.box(region.area)}
        } else {
          // Browsers emit two pointermove events per hardware scan. Applying
          // a half-updated pinch to the grid produces scroll jitter.
          gesture=pinch(at,start,a,b)
          if(!frame)frame=requestAnimationFrame(flush)
        }
      } else if(distance(at,p)>=6) {
        stationary=false
        if(actions.occupied||double) {
          cleanup()
          actions.draw(saved)
        } else {
          pan=at
          actions.scroll(at.x-p.x,at.y-p.y)
        }
      }
    }
    function end(ev:PointerEvent) {
      if(!points.has(ev.pointerId))return
      if(ev.type==='pointercancel')return cancel()
      flush()
      points.delete(ev.pointerId)
      if(pan)return cleanup()
      if(start) {
        if(region) {
          actions.box(region.area,region.zoom?'zoom':'select')
          actions.box()
        } else if(stationary)actions.fit()
        else if(points.size) {
          pan=points.values().next().value
          return
        }
      } else if(stationary) {
        if(!double)previous.current={time:performance.now(),at}
        // At pointerup the original contact is still captured until event
        // dispatch finishes, so the normal draw command can handle this tap.
        if(double&&!actions.occupied)actions.draw(saved)
        else actions.tap(saved,double)
      }
      cleanup()
    }
    current.current={cancel,join:next=>{
      if(points.size!==1||pan||!stationary)return
      start=location(next)
      second=next.pointerId
      points.set(second,start)
      timer=window.setTimeout(()=>{
        if(!stationary||!start)return
        region=corners(at,start)
        if(region)actions.box(region.area)
      },350)
    }}
    window.addEventListener('pointermove',move,true)
    window.addEventListener('pointerup',end,true)
    window.addEventListener('pointercancel',end,true)
    window.addEventListener('blur',cancel)
    return true
  }
}
