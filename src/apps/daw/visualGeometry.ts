import { band, tint, tau, type Draw } from './visualSpectrum'
export type Texture=HTMLImageElement|HTMLVideoElement|HTMLCanvasElement
type Point={x:number;y:number;z:number}
type Plane=[Point,Point,Point,Point]
function transform(a:number,b:number,c:number,r:number,depth:boolean){
  const ax=Math.cos(a),ay=Math.sin(a),bx=Math.cos(b),by=Math.sin(b),cx=Math.cos(c),cy=Math.sin(c)
  return (x:number,y:number,z:number):Point=>{
    const yy=y*ax-z*ay,zz=y*ay+z*ax
    const xx=x*bx-zz*by,d=x*by+zz*bx
    const scale=depth?r*3/Math.max(.34,3+d):r
    return {x:(xx*cx+yy*cy)*scale,y:(yy*cx-xx*cy)*scale,z:d}
  }
}
function textured(g:CanvasRenderingContext2D,q:Plane,source?:Texture){
  const [a,b,c,d]=q
  g.beginPath()
  g.moveTo(a.x,a.y);g.lineTo(b.x,b.y);g.lineTo(c.x,c.y);g.lineTo(d.x,d.y);g.closePath()
  if(!source||source===g.canvas){g.fill();g.stroke();return}
  if('videoWidth'in source&&!source.videoWidth)return
  if(!('videoWidth'in source)&&!source.width)return
  g.save()
  g.clip()
  for(const [start,u,v] of [[a,b,d],[c,d,b]] as const){
    const xx=u.x-start.x,xy=u.y-start.y,yx=v.x-start.x,yy=v.y-start.y
    if(Math.abs(xx*yy-xy*yx)<.01)continue
    g.save()
    g.beginPath()
    g.moveTo(start.x,start.y);g.lineTo(u.x,u.y);g.lineTo(v.x,v.y);g.closePath()
    g.clip()
    g.transform(xx,xy,yx,yy,start.x,start.y)
    if(start===c){g.translate(1,1);g.rotate(Math.PI)}
    g.drawImage(source,0,0,1,1)
    g.restore()
  }
  g.restore()
}
export function hudImage(d:Draw,image?:Texture){
  const {g,w,h,v,raw,name}=d
  if(!image)return
  if(name==='HUD Image'){
    const width=w*v(4,1)*v(6,.5)*2,height=h*v(5,1)*v(6,.5)*2
    const anchor=raw(7,4)
    g.translate(w*v(2,.5),h*v(3,.5))
    g.rotate(tau*(v(8,.5)-.5))
    const srcW='videoWidth'in image?image.videoWidth:image.width
    const srcH='videoHeight'in image?image.videoHeight:image.height
    // Texture coordinates wrap at the edge. An automated offset of
    // exactly one displays the first row again, including in a buffer.
    const u=v(9)%1,y=v(10)%1,sw=v(11,1),sh=v(12,1)
    if(!sw||!sh||!srcW||!srcH)return
    const x0=-width*(anchor%3)*.5,y0=-height*Math.floor(anchor/3)*.5
    for(let j=0;j<=1;j++)for(let i=0;i<=1;i++){
      const a=Math.max(u,i),b=Math.max(y,j)
      const du=Math.min(i+1,u+sw)-a,dv=Math.min(j+1,y+sh)-b
      if(du<=0||dv<=0)continue
      g.drawImage(image,srcW*(a-i),srcH*(b-j),srcW*du,srcH*dv,
        x0+width*(a-u)/sw,y0+height*(b-y)/sh,width*du/sw,height*dv/sh)
    }
    return
  }
  const count=1+Math.round(14*v(14))
  const s=Math.min(w,h)*(.04+v(13,.5))*(1.45-v(4,.5))
  g.translate(w*v(2,.5),h*v(3,.5))
  const n=(i:number)=>v(i,.5)-.5
  for(let i=count-1;i>=0;i--){
    g.save()
    g.translate(i*s*n(15),i*s*n(16))
    const project=transform(tau*(n(8)+i*n(18)),tau*(n(9)+i*n(19)),tau*(n(10)+i*n(20)),s,!!raw(24,1))
    const x=v(11,.5)*2**(i*n(21)*.45),y=v(12,.5)*2**(i*n(22)*.45)
    const z=Math.max(-1.5,i*n(17))
    g.globalAlpha*=1-i/(count+1)
    textured(g,[project(-x,-y,z),project(x,-y,z),project(x,y,z),project(-x,y,z)],image)
    g.restore()
  }
}
export function cube(d:Draw,image?:Texture){
  const {g,w,h,v,t,signal:s}=d
  const angle=(i:number)=>tau*(v(13+i,.5)-.5)+t*1.7*(v(7+i,.5)-.5)
  const project=transform(angle(0),angle(1),angle(2),Math.min(w,h)*(.11+v(4,.55)*.46+s.peak*.03),true)
  const size=(i:number)=>v(16+i,.5)
  const corners=Array.from({length:8},(_,i)=>project(i&1?size(0):-size(0),i&2?size(1):-size(1),i&4?size(2):-size(2)))
  g.translate(w*v(5,.5),h*v(6,.5))
  const quads=[[0,1,3,2],[5,4,6,7],[4,0,2,6],[1,5,7,3],[4,5,1,0],[2,3,7,6]]
  const planes=quads.map((face,i)=>{
    const points=face.map(k=>corners[k]!) as Plane
    return {points,z:points.reduce((a,p)=>a+p.z,0),i}
  }).sort((a,b)=>b.z-a.z)
  g.lineWidth=1.35
  for(const {points,z,i} of planes){
    if(z>0)continue
    g.strokeStyle=tint(d,.35,.89)
    g.fillStyle=tint(d,.16+.084*i,.86,.08-z*.021)
    textured(g,points,image)
  }
}

export function mesh(d:Draw){
  const {g,w,h,v,t,signal:s}=d
  const r=Math.min(w,h)*v(4,.5)*.48
  const pitch=(v(12,.5)-.5)*tau+.42
  const yaw=t*v(14,.35)+(v(13,.5)-.5)*tau
  const project=transform(pitch,yaw,0,r,true)
  g.translate(w*v(5,.5),h*v(6,.5))
  const mode=d.raw(7)
  const points:Point[][]=[]
  for(let j=0;j<=16;j++){
    const row:Point[]=[]
    const v1=j/16,a=v1*tau
    for(let i=0;i<=36;i++){
      const f=i/36,b=f*tau
      const amp=.27+.11*band(s,Math.abs(2*f-1))
      const axis=1+amp*Math.cos(a)
      const p=project(axis*Math.cos(b),Math.sin(a)*amp+.19*Math.sin(b*3+t),axis*Math.sin(b))
      row.push(p)
    }
    points.push(row)
  }
  g.lineWidth=.4+v(8,.35)*2
  for(let j=0;j<points.length;j++){
    const row=points[j]!
    g.strokeStyle=g.fillStyle=tint(d,.17*j/16,.61)
    g.beginPath()
    for(let i=0;i<row.length;i++){
      const p=row[i]!
      if(mode===0)g.fillRect(p.x,p.y,2,2)
      else g.lineTo(p.x,p.y)
    }
    if(mode>0)g.stroke()
  }
  if(mode>1)for(let i=0;i<36;i++){
    g.strokeStyle=tint(d,v(9),.54)
    g.beginPath()
    for(const row of points)g.lineTo(row[i]!.x,row[i]!.y)
    g.stroke()
  }
}
