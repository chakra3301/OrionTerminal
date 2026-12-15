import { useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent } from 'react'
import { drag } from './controls'
import { nodeWidth, type ControlNode } from './controlGraph'
import { gridPoint, loadCoordinates, localKey, worldPosition, zoomAt, type Camera } from './routingLayout'
import type { Point } from './routingGraph'
import { clamp } from './model'

export function controlViewportBounds(nodes:Map<string,ControlNode>,width:number,height:number,initial=false) {
  let x=Infinity,y=Infinity,right=-Infinity,bottom=-Infinity
  for(const n of nodes.values()){
    x=Math.min(x,n.x)
    y=Math.min(y,n.y)
    right=Math.max(right,n.x+nodeWidth)
    bottom=Math.max(bottom,n.y+n.height)
  }
  if(!nodes.size)return {scale:1,x:22,y:22}
  const scale=clamp(Math.min((width-54)/(right-x),(height-46)/(bottom-y)),initial?.72:.014,initial?1.1:1.4)
  return {scale,x:Math.max(27,(width-(right-x)*scale)/2)-x*scale,y:Math.max(23,(height-(bottom-y)*scale)/2)-y*scale}
}

export function useControlViewport(key:string,layout:Map<string,ControlNode>){
  const board=useRef<HTMLDivElement>(null)
  const [size,setSize]=useState({width:780,height:390})
  const [manual,setCamera]=useState<Camera>()
  const [positions,save]=useState(()=>loadCoordinates(key))
  const [move,setMove]=useState<{id:string;at:Point}>()
  const [focus,reveal]=useState<string>()
  const locations=useMemo(()=>{
    const map=new Map(layout)
    for(const [id,at] of positions)if(layout.has(id))map.set(id,{...layout.get(id)!,...at})
    return map
  },[layout,positions])
  const nodes=useMemo(()=>{
    if(!move||!locations.has(move.id))return locations
    return new Map(locations).set(move.id,{...locations.get(move.id)!,...move.at})
  },[locations,move])
  const initial=useMemo(()=>controlViewportBounds(locations,size.width,size.height,true),[locations,size])
  const camera=manual??initial
  useLayoutEffect(()=>{
    const el=board.current!
    const update=()=>{if(el.clientWidth&&el.clientHeight)setSize({width:el.clientWidth,height:el.clientHeight})}
    const observer=new ResizeObserver(update)
    observer.observe(el)
    update()
    return ()=>observer.disconnect()
  },[])
  useLayoutEffect(()=>{
    if(!focus)return
    const m=nodes.get(focus)
    if(m) {
      const scale=Math.max(.86,Math.min(1.3,camera.scale))
      setCamera({scale,x:size.width/2-(m.x+nodeWidth/2)*scale,
        y:Math.max(18,(size.height-m.height*scale)/2)-m.y*scale})
      reveal(undefined)
    }
  },[nodes,focus,camera.scale,size])
  useEffect(()=>{
    try{
      if(positions.size)localStorage.setItem(localKey(key),JSON.stringify([...positions]))
      else localStorage.removeItem(localKey(key))
    }catch{/* Keep positions in memory in a private session. */}
  },[key,positions])
  useEffect(()=>{
    const el=board.current!
    function wheel(e:WheelEvent) {
      e.preventDefault()
      const r=el.getBoundingClientRect(),anchor={x:e.clientX-r.left,y:e.clientY-r.top}
      setCamera(c=>{
        const pos=c??initial
        if(e.shiftKey||e.altKey||e.deltaX&&!e.metaKey&&!e.ctrlKey)return {
          ...pos,x:pos.x-(e.deltaX||(e.shiftKey?e.deltaY:0)),y:pos.y-(e.shiftKey?0:e.deltaY)}
        return zoomAt(pos,anchor,Math.exp(-clamp(e.deltaY,-150,150)*.003))
      })
    }
    el.addEventListener('wheel',wheel,{passive:false})
    return ()=>el.removeEventListener('wheel',wheel)
  },[initial])
  const pan=(e:PointerEvent)=>{
    if(e.button!==0&&e.button!==1)return
    board.current?.focus({preventScroll:true})
    drag(e,(dx,dy)=>setCamera({...camera,x:camera.x+dx,y:camera.y+dy}))
  }
  const relocate=(e:PointerEvent,m:ControlNode)=>{
    let at:Point|undefined
    drag(e,(dx,dy,event)=>{
      if(Math.abs(dx)+Math.abs(dy)<4&&!at)return
      if(!at)setCamera(camera)
      at=gridPoint({x:m.x+dx/camera.scale,y:m.y+dy/camera.scale},!event.altKey)
      setMove({id:m.id,at})
    },()=>{
      const point=at
      if(point)save(prev=>new Map(prev).set(m.id,point))
      setMove(undefined)
    })
  }
  const zoom=(factor:number)=>setCamera(zoomAt(camera,{x:size.width/2,y:size.height/2},factor))
  const fit=()=>setCamera(controlViewportBounds(locations,size.width,size.height))
  const arrange=()=>{save(new Map());setCamera(undefined)}
  const lo=worldPosition(camera,{x:-45,y:-45}),hi=worldPosition(camera,{x:size.width+45,y:size.height+45})
  const visible=[...nodes.values()].filter(n=>move?.id===n.id||n.x+nodeWidth>lo.x&&n.y+n.height>lo.y&&n.x<hi.x&&n.y<hi.y)
  const point=(clientX:number,clientY:number)=>{
    const r=board.current!.getBoundingClientRect()
    return worldPosition(camera,{x:clientX-r.left,y:clientY-r.top})
  }
  return {board,nodes,visible,camera,size,lo,hi,pan,zoom,fit,relocate,arrange,reveal,point}
}
