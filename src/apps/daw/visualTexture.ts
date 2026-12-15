import type { Texture } from './visualGeometry'
import { hash, place, tau, tint, type Draw } from './visualSpectrum'

const shape=(src:Texture)=>'videoWidth'in src?[src.videoWidth,src.videoHeight] as const:[src.width,src.height] as const
export function texture(d:Draw,input:Texture|undefined,sources:Texture[]){
  const {g,w,h,v,t,name,signal:s}=d
  if(name==='FourImages'){
    for(let i=0;i<4;i++){
      const item=sources[i]??input
      if(item)g.drawImage(item,i%2*w/2,i>1?h/2:0,w/2,h/2)
    }
    return
  }
  if(!input||input===g.canvas)return
  const [sw,sh]=shape(input)
  if(!sw||!sh)return
  if(name==='ImageWall'){
    const nx=1+Math.round(v(5)*9),ny=1+Math.round(v(6)*9)
    for(let x=0;x<nx;x++)for(let y=0;y<ny;y++)g.drawImage(input,x*w/nx,y*h/ny,w/nx,h/ny)
    return
  }
  if(name==='ImageTileSprite'){
    const columns=Math.max(1,Math.min(64,Math.floor(1/Math.max(.015625,v(0)))))
    const rows=Math.max(1,Math.min(64,Math.floor(1/Math.max(.015625,v(1)))))
    const n=columns*rows
    const begin=Math.min(n-1,Math.floor(v(13)*n))
    const last=Math.max(begin+1,Math.ceil(v(14,1)*n))
    const index=begin+Math.floor(t*(1+v(11,.3)*42))%(last-begin)
    const x=index%columns,y=Math.floor(index/columns)
    const width=w*v(7,.52)*(.2+v(12)*1.6),height=h*v(8,.52)*(.2+v(12)*1.6)
    g.drawImage(input,x*sw/columns,y*sh/rows,sw/columns,sh/rows,w*v(9,.5)-width/2,h*v(10,.5)-height/2,width,height)
    return
  }
  if(name==='ImageSphereWarp'||name==='MatCap'){
    const cap=name==='MatCap',r=Math.min(w,h)*(.03+.44*v(cap?3:1,.65))
    g.translate(w*v(cap?4:7,.5),h*v(cap?5:8,.5))
    g.beginPath();g.arc(0,0,r,0,tau);g.clip()
    const spin=cap?v(7,.5)-.5:v(6)>.5?0:t*v(2)*.08
    const offset=spin-Math.floor(spin)
    g.rotate(cap?(v(9,.5)-.5)*tau:0)
    for(let j=0;j<160;j++){
      const f=j/80-1,y=r*f
      const dx=r*Math.sqrt(Math.max(0,1-f*f))
      if(dx<=0)continue
      const sy=sh*(.5+Math.asin(f)/Math.PI)
      const stop=(.5-offset)*dx*2
      if(offset<1)g.drawImage(input,sw*offset,sy,sw*(1-offset),sh/126,-dx,y,dx+stop,r/80+1)
      if(offset>0)g.drawImage(input,0,sy,sw*offset,sh/126,stop,y,dx-stop,r/80+1)
    }
    const light=g.createRadialGradient(-r*.3,-r*.36,r*.05,0,0,r)
    light.addColorStop(0,'rgba(255,255,255,.5)')
    light.addColorStop(.36,'rgba(250,250,255,0)')
    light.addColorStop(1,'rgba(0,0,0,.86)')
    g.fillStyle=light
    g.globalAlpha*=v(cap?10:4,.63)
    g.fillRect(-r,-r,r*2,r*2)
    return
  }
  place(d)
  const width=w*v(4,.75),height=width*sh/sw
  const count=3+Math.floor(v(7,.37)*28)
  if(name==='ImageSlices'){
    for(let j=0;j<count;j++){
      const y=(j/count-.5)*height
      const offset=Math.sin(t*(.5+v(9,.4)*4)+j*.5)
      const x=width*(v(8)*.26*offset*(s.level+.4)+v(10)*.3*(hash(j)-.5))
      g.drawImage(input,0,j*sh/count,sw,sh/count,x-width*.5,y,width,height/count+.5)
    }
    return
  }
  g.rotate((v(12,.5)-.5)*tau)
  for(let i=0;i<count;i++){
    g.save()
    const a=tau*i/count
    g.rotate(a)
    const radius=width*.5
    const inner=radius*(.04+.18*v(11)*Math.cos(t*3))
    g.beginPath();g.moveTo(inner,0);g.arc(0,0,radius,0,tau/count+.002)
    g.lineTo(inner,0);g.clip()
    g.rotate(t*v(9,.35))
    const z=1+.42*v(10)*Math.sin(a*4+t)
    g.scale(z,z)
    g.drawImage(input,-radius,-radius,2*radius,2*radius)
    g.restore()
  }
}

export function meshText(d:Draw,lines:string[]){
  const {g,w,h,v,t,signal:s}=d
  const text=lines[Math.min(lines.length-1,Math.floor(v(14)*lines.length))]?.slice(0,200)
  if(!text)return
  place(d)
  g.rotate((v(10,.5)-.5)*tau)
  const width=w*(.12+.77*v(4,.5))
  const depth=v(7,.35)*h*.08
  const x=Math.sin((v(9,.5)-.5)*tau)+Math.cos(t)*.32
  const y=Math.sin((v(8,.5)-.5)*tau)+.3
  g.font='900 '+Math.max(5,h*v(11,.5)*.28)+'px system-ui,sans-serif'
  g.textBaseline='middle'
  g.textAlign='center'
  g.transform(.62+v(12,.5)*.8,y*.18,x*.19,.9+.1*s.level,0,0)
  for(let i=16;i>=0;i--){
    g.fillStyle=i?tint(d,.13*i/16,1,-.42+i*.009):tint(d,0,1,.1)
    g.fillText(text,x*depth*i/16,y*depth*i/16,width)
  }
}
