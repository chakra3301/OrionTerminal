import { clamp } from './model'
import { portPosition, size, type Cable, type Graph, type PatchNode, type Point, type Port, type RouteSource } from './routingGraph'

export type Camera=Point & {scale:number}
export type Viewport={width:number;height:number}
export type Coordinates=Map<string,Point>
export type Socket={id:string;port:Port}
export type Connection={source:RouteSource;target:number}

export const localKey=(id:string)=>'orion.daw.patch.v1.'+id
export const gridPoint=(point:Point,snap:boolean)=>{
  const snapCoord=(value:number)=>clamp(snap?Math.round(value/8)*8:Math.round(value),-500000,500000)
  return {x:snapCoord(point.x),y:snapCoord(point.y)}
}
export function loadCoordinates(projectId:string):Coordinates {
  try {
    const text=localStorage.getItem(localKey(projectId))
    if(text && text.length<1000000) {
      const list:unknown=JSON.parse(text)
      if (Array.isArray(list)) {
        const result:Coordinates=new Map()
        for (const entry of list.slice(0,6500)) {
          if (Array.isArray(entry) && typeof entry[0]==='string' && Number.isFinite(entry[1]?.x) && Number.isFinite(entry[1]?.y)) {
            result.set(entry[0],gridPoint(entry[1],false))
          }
        }
        return result
      }
    }
  } catch { /* Storage may be disabled in private windows. */ }
  return new Map()
}

export function positioned(scene:Graph,positions:Coordinates,moving?:{id:string;at:Point}):Graph {
  if (!positions.size && !moving)return scene
  const nodes=new Map(scene.nodes)
  for(const [id,point] of positions) {
    const original=nodes.get(id)
    if(original)nodes.set(id,{...original,...point})
  }
  if(moving) {
    const {id,at}=moving
    const original=nodes.get(id)
    if(original)nodes.set(id,{...original,...at})
  }
  return {...scene,nodes}
}

export function zoomAt(camera:Camera,anchor:Point,factor:number):Camera {
  const scale=clamp(camera.scale*factor,.015,2.5)
  const ratio=scale/camera.scale
  return {scale,x:anchor.x-(anchor.x-camera.x)*ratio,y:anchor.y-(anchor.y-camera.y)*ratio}
}
export function worldPosition(camera:Camera,point:Point):Point {
  return {x:(point.x-camera.x)/camera.scale,y:(point.y-camera.y)/camera.scale}
}
export function fit(nodes:Map<string,PatchNode>,box:Viewport,initial=false):Camera {
  let left=Infinity,top=Infinity,right=-Infinity,bottom=-Infinity
  for(const {x,y} of nodes.values()) {
    left=Math.min(x,left)
    right=Math.max(x+size.w,right)
    top=Math.min(y,top)
    bottom=Math.max(y+size.h,bottom)
  }
  if(!nodes.size)return {x:0,y:0,scale:1}
  const scale=clamp(Math.min((box.width-44)/(right-left),(box.height-38)/(bottom-top)),initial ? .64 : .015,initial?1.15:1.45)
  const x=Math.max(22,(box.width-(right-left)*scale)/2)-left*scale
  const y=Math.max(19,(box.height-(bottom-top)*scale)/2)-top*scale
  return {x,y,scale}
}

export function viewportGraph(scene:Graph,camera:Camera,box:Viewport,force?:string) {
  const lo=worldPosition(camera,{x:-42,y:-42})
  const hi=worldPosition(camera,{x:box.width+42,y:box.height+42})
  const nodes:PatchNode[]=[]
  for(const n of scene.nodes.values()) {
    if (n.id===force || (n.x+size.w>=lo.x && n.y+size.h>=lo.y && n.x<=hi.x && n.y<=hi.y))nodes.push(n)
  }
  const wires:{wire:Cable;a:Point;b:Point}[]=[]
  for (const wire of scene.wires) {
    const a=portPosition(scene.nodes.get(wire.from)!,wire.output)
    const b=portPosition(scene.nodes.get(wire.to)!,'input')
    const pad=Math.max(24,Math.abs(b.x-a.x)*.46)
    if (Math.max(a.y,b.y)<lo.y || Math.min(a.y,b.y)>hi.y ||
      Math.max(a.x,b.x)+pad<lo.x || Math.min(a.x,b.x)-pad>hi.x)continue
    wires.push({wire,a,b})
  }
  return {nodes,wires}
}

// A route can be pulled from either end. A drop on an effect targets its
// owning bus, whose first slot is always the actual DSP input.
export function resolveRoute(scene:Graph,start:Socket,end:Socket):Connection|undefined {
  const output=start.port==='input'?end:start
  const input=start.port==='input'?start:end
  if(output.port==='input' || input.port!=='input')return
  const from=scene.nodes.get(output.id),to=scene.nodes.get(input.id)
  if (!from || !to || (to.kind!=='insert' && to.kind!=='fx'))return
  const target=to.bus
  if (from.kind==='channel' && output.port==='main')return {source:{channel:from.source!},target}
  if (from.kind==='insert' && from.bus)return {source:{insert:from.bus,send:output.port==='send'},target}
}

export function miniMap(nodes:Map<string,PatchNode>,camera:Camera,box:Viewport) {
  if (nodes.size===0 || box.width<390 || box.height<180)return
  let left=Infinity,right=-Infinity,top=Infinity,bottom=-Infinity
  for (const p of nodes.values()) {
    left=Math.min(left,p.x)
    top=Math.min(top,p.y)
    right=Math.max(right,p.x+size.w)
    bottom=Math.max(bottom,p.y+size.h)
  }
  const origin=worldPosition(camera,{x:0,y:0})
  const width=box.width/camera.scale,height=box.height/camera.scale
  if (origin.x<=left && origin.y<=top && origin.x+width>=right && origin.y+height>=bottom)return
  const scale=Math.min(126/(right-left),70/(bottom-top))
  const x=68-(left+right)*scale/2,y=40-(top+bottom)*scale/2
  const view={x:origin.x*scale+x,y:origin.y*scale+y,width:width*scale,height:height*scale}
  const point=(n:Point)=>({x:x+n.x*scale,y:y+n.y*scale})
  const path=Array.from(nodes.values(),node=>{
    const p=point(node)
    return 'M'+p.x+' '+p.y+'h'+Math.max(.5,size.w*scale)+'v'+Math.max(.5,size.h*scale)+'h-'+Math.max(.5,size.w*scale)+'Z'
  }).join('')
  return {point,path,view,scale,x,y}
}
