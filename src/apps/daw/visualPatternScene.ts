import { color, hash, tau, type Draw } from './visualSpectrum'
import { patternGroups, patternLabels } from './visualPatterns'
import { vizClamp } from './visualizer'

// These are interpretations of grouped scene types. The palette, speed,
// transport and audio come from the preset. Geometry is generated here.
function brush(d:Draw) {
  const {name,v,g,w,h,t,signal:s}=d
  let seed=223
  for(let i=0;i<name.length;i++)seed=(seed*31+name.charCodeAt(i))|0
  const labels=patternLabels[name]!
  const read=(key:string,def:number)=>{
    const i=labels.indexOf(key)
    return i<0?def:v(i,def)
  }
  const shift=hash(seed+21)
  const hue=read('Hue',0)+(shift>.47?.56+.48*hash(seed):.1*hash(seed))
  const sat=.29+.49*read('Saturation',.72)+hash(seed+54)*.21
  const luminance=.98-.74*read('Lightness',.15)
  const speed=read('Speed',.37)
  const time=t*speed*2.4+hash(seed)*24
  const palette=(x:number,bright:number,a=1)=>color(hue+x*(.12+shift*.38),sat,luminance*bright,a)
  const n=(i:number)=>hash(seed+Math.imul(i,1009))
  const step=(.5+read('Scale',.45))*(1+s.level*.085)
  return {g,v,w,h,s,name,n,time,read,palette,step}
}
type Brush=ReturnType<typeof brush>
function atmosphere({g,w,h,palette,n}:Brush){
  const m=g.createRadialGradient(w*.5,h*.49,0,w*.5,h*.5,.74*Math.max(w,h))
  m.addColorStop(0,palette(.07,.28))
  m.addColorStop(.56,palette(n(35),.125))
  m.addColorStop(1,'#010208')
  g.fillStyle=m;g.fillRect(0,0,w,h)
}
function tube(b:Brush){
  const {g,w,h,palette,n,time,step,name,s}=b
  atmosphere(b)
  const facets=/Cube|Block|Corridor|Voxel|Panel|Box|Passageway|Steel|Industrial/.test(name)?4:6+2*Math.round(n(1)*6)
  const bands=20+Math.round(n(42)*12),z=time*(.54+n(2)*.81)
  const twist=(n(9)-.5)*1.86
  const drift=n(22)*.34
  const clear=/Lava|Water|Canyon|Cave|Desert|Biome/.test(name)
  const holes=/Lattice|Truchet|Tube|Structure|Menger|Maze/.test(name)
  const angle=(facets===4?Math.PI/4:0)+Math.sin(time*.31)*twist*.36
  const row=(j:number)=>{
    const a=angle+j/bands*twist
    const f=(j+z-Math.floor(z))/(bands+1)
    const index=Math.floor(z)-j
    const r=h*.012*Math.pow(215*step,f)
    const x=w*(.5+drift*Math.sin(time*.37+(1-f)*3)*(1-f))
    const y=h*(.5+drift*Math.cos(time*.7+(1-f)*2)*(1-f))
    return Array.from({length:facets},(_,i)=>{
      const u=i*826+index*151
      const point=i*tau/facets+a
      const outer=r*(.95+n(u)*(clear?.82:.14))
      return {x:x+outer*Math.cos(point),y:y+outer*Math.sin(point),c:n(u+7),z:n(u+17),f}
    })
  }
  let prior=row(0)
  for(let j=1;j<=bands;j++){
    const outer=row(j)
    for(let i=0;i<facets;i++){
      const k=(i+1)%facets
      const a=prior[i]!,b=prior[k]!,c=outer[k]!,d=outer[i]!
      const bright=vizClamp(a.f*1.6)*(.11+a.c*.32+s.bass*.15)
      g.beginPath()
      g.moveTo(a.x,a.y);g.lineTo(b.x,b.y);g.lineTo(c.x,c.y);g.lineTo(d.x,d.y);g.closePath()
      g.fillStyle=palette(a.c*.36+Math.sin(i*7)*.21,bright,holes&&a.c<.38?.32:1)
      g.fill()
      g.lineWidth=clear?.65:.44+a.f*a.f*(1+a.c*2)
      g.strokeStyle=palette(a.z>.81?.8:a.c*.17,bright+(holes?.38:.075),clear?.42:.86)
      g.stroke()
      if(holes&&a.z>.6){
        g.beginPath();g.moveTo(a.x,a.y);g.quadraticCurveTo(c.x,c.y,b.x,b.y)
        g.stroke()
      }
    }
    prior=outer
  }
}
function mosaic(b:Brush){
  const {g,w,h,n,time,step,read,palette,name,s}=b
  const hex=/Hex|Diamond|Honey/.test(name)
  const ink=/Character|CJK|Flow|Grid|Line|Mesh/.test(name)
  const size=(22+42*n(0))*step
  const span=Math.min(37,Math.ceil(Math.hypot(w,h)/size*.64))
  g.fillStyle=palette(0,.083);g.fillRect(0,0,w,h)
  g.translate(w/2,h/2);g.rotate((read('Rotation',.5)-.5)*tau)
  const pos=time*(.1+.6*read('Scroll',.55))
  const drift=pos-Math.floor(pos)
  g.translate(size*drift,size*.39*Math.sin(time*.72))
  g.lineCap='round'
  g.lineWidth=size*(ink?.046:.074+n(320)*.11)
  for(let row=-span;row<=span;row++)for(let col=-span;col<=span;col++){
    const i=col-Math.floor(pos)
    const key=i+row*281
    const value=n(key)
    const x=(col+(hex?(row&1)*.5:0))*size,y=row*size*(hex?.86:1)
    const r=size*.5
    const f=Math.sin(Math.hypot(i,row)*.48-time*.82)
    g.strokeStyle=palette(value*.56+f*.25,.54+f*.22+s.level*.36)
    g.beginPath()
    if(hex){
      for(let a=0;a<7;a++)g.lineTo(x+r*.94*Math.sin(a*tau/6),y+r*.94*Math.cos(a*tau/6))
      if(value>.52){g.moveTo(x+r*.33,y);g.arc(x,y,r*(.21+.1*f),0,tau)}
    }else if(ink){
      for(let a=0;a<6;a++){
        const k=key*13+a*5
        const u=x+(Math.round(n(k)*3)-1.5)*r*.51,dy=(Math.round(n(k+1)*3)-1.5)*r*.55
        g.moveTo(u,y+dy)
        if(n(k+2)<.5)g.lineTo(x+r*.75,y+dy);else g.lineTo(u,y+r*.85)
      }
    }else if(value>.5){
      g.arc(x-r,y-r,r,0,tau*.25)
      g.moveTo(x,y+r);g.arc(x+r,y+r,r,Math.PI,Math.PI*1.5)
    }else{
      g.arc(x+r,y-r,r,tau*.25,Math.PI)
      g.moveTo(x-r,y);g.arc(x-r,y+r,r,-Math.PI*.5,0)
    }
    g.stroke()
  }
}
function ridges(b:Brush){
  const {g,w,h,palette,time,n,s,name,read}=b
  const horizon=h*(.54+.25*(read('Camera',.5)-.5))
  const desert=/Desert|Canyon|Gorge/.test(name)
  const sky=g.createLinearGradient(0,0,0,h)
  sky.addColorStop(0,palette(.32,.18));sky.addColorStop(.5,palette(desert?.72:.05,.89));sky.addColorStop(1,palette(-.08,.045))
  g.fillStyle=sky;g.fillRect(0,0,w,h)
  const sun=w*(.28+n(115)*.44)
  g.fillStyle='rgba(255,232,186,.85)';g.beginPath();g.arc(sun,horizon-h*.064,h*.103*(1+s.bass*.06),0,tau);g.fill()
  const amplitudes=[1,.36,.21,.095,.049,.024]
  for(let row=0;row<18;row++){
    const f=row/18
    const t=time*(.04+f*f*.16)
    g.beginPath();g.moveTo(0,h)
    for(let i=0;i<=172;i++){
      const x=i/172
      let peak=0
      for(let k=0;k<6;k++){
        const r=n(row*9+k)
        peak+=amplitudes[k]!*Math.sin((t+x*7)*(1<<k)+tau*r)
      }
      let y=horizon+h*(f*.61-.1+.13*peak*(1-f*.63))
      if(/Terraced|Voxel|Block/.test(name))y=Math.round(y/8)*8
      g.lineTo(x*w,y)
    }
    g.lineTo(w,h);g.closePath()
    g.fillStyle=palette(n(row+441)*.18-f*.11,.062+(.9-f)*.33,1)
    g.fill()
    g.strokeStyle=palette(.12,.78,Math.max(0,.84-f));g.lineWidth=.9;g.stroke()
  }
}
function vapor(b:Brush){
  const {g,w,h,palette,time,n,s}=b
  atmosphere(b)
  g.globalCompositeOperation='screen'
  for(let i=0;i<52;i++){
    const x=w*((n(i)+time*.033*(.2+n(i*19)))%1.4-.2)
    const y=h*(.2+.62*n(i+132)+.24*Math.sin(i*31+time*.67))
    const r=h*(.07+.28*n(91*i))*(1+s.bass*.12)
    const f=g.createRadialGradient(x,y,0,x,y,r)
    f.addColorStop(0,palette(n(i*15)*.7,.59,.26))
    f.addColorStop(.54,palette(n(i)*.24,.47,.09))
    f.addColorStop(1,'rgba(0,0,0,0)')
    g.fillStyle=f;g.fillRect(x-r,y-r,2*r,2*r)
  }
}

function arrays(b:Brush){
  const {g,w,h,n,time,step,palette,s,name}=b
  atmosphere(b)
  const radial=/Gears|Sphere|Ring|Mobius|Sierpinski|Object/.test(name)
  const outlines=/Transparent|Lattice|Weave/.test(name)
  const cubes=!radial||/Block|Cube|Hex|Fruity/.test(name)
  const points=[]
  const theta=time*.29+n(24)*2,ca=Math.cos(theta),sa=Math.sin(theta)
  const phi=Math.sin(time*.37)*.54
  for(let i=0;i<248;i++){
    const f=i/248,a=tau*f*5.7+time*.12
    const k=Math.sin(a*6+time*.51)*.25
    const x=radial?Math.cos(a)*(.8+k):(n(i*7)-.5)*3.3
    const y=radial?Math.sin(a)*(.8+k):(n(i*7+1)-.5)*2.1
    const z=radial?Math.sin(a*2+time*.4)*.72:(n(i*7+2)-.5)*2.64
    const u=z*ca-x*sa,depth=3+u*Math.cos(phi)-y*Math.sin(phi)
    const scale=h*.9*step/depth
    points.push({x:w/2+(x*ca+z*sa)*scale,y:h/2+(y*Math.cos(phi)+u*Math.sin(phi))*scale,
      r:scale*(.019+.126*n(i*7+3)+s.level*.032),depth,f})
  }
  points.sort((a,b)=>b.depth-a.depth)
  for(const {x,y,r,depth,f} of points){
    if(x+r<0||y+r<0||x-r>w||y-r>h)continue
    const light=.12+1.14/depth
    if(cubes){
      for(const k of [0,1,2]){
        g.beginPath();g.moveTo(x,y)
        for(let i=0;i<=2;i++){
          const angle=(2*k+i)*tau/6+theta
          g.lineTo(x+r*Math.cos(angle),y+r*Math.sin(angle))
        }
        g.closePath()
        g.fillStyle=palette(f*.6,light*(1-.26*k),outlines?.18:1)
        g.strokeStyle=palette(f*.55,light*1.55,outlines?.92:.42);g.lineWidth=.74;g.fill();g.stroke()
      }
    }else{
      g.beginPath();g.arc(x,y,r,0,tau)
      const gradient=g.createRadialGradient(x-r*.38,y-r*.45,0,x,y,r)
      gradient.addColorStop(0,palette(f*.45,.96));gradient.addColorStop(.72,palette(f*.58,light*.71))
      gradient.addColorStop(1,palette(f*.32,light*.18))
      g.fillStyle=gradient;g.fill()
    }
  }
}
// Clip convex polygons by neighbor bisectors, avoiding a full-screen
// nearest-neighbor search for the moving cellular masks.
type Point=[number,number]
function cells(b:Brush){
  const {g,w,h,n,palette,time,s,step,name}=b
  const size=(49+n(26)*66)*step
  const nx=Math.min(30,Math.ceil(w/size)+4),ny=Math.min(34,Math.ceil(h/size)+4)
  const organic=!/Til|Grid|Block/.test(name)
  const points=Array.from({length:nx*ny},(_,i):Point=>[
    (i%nx-1.5+.43*Math.sin(time+n(i)*tau))*size,
    (Math.floor(i/nx)-1.5+.43*Math.sin(time*.7+n(i+873)*tau))*size])
  const side=size*1.43
  g.fillStyle=palette(.52,.84);g.fillRect(0,0,w,h)
  for(let k=nx+1;k<points.length-nx-1;k++){
    const [x,y]=points[k]!
    if(x+side<0||x-side>w||y+side<0||y-side>h)continue
    let poly:Point[]=[[x-side,y-side],[x+side,y-side],[x+side,y+side],[x-side,y+side]]
    for(let j=-2;j<=2;j++)for(let i=-2;i<=2;i++){
      const p=points[k+i+j*nx]
      if(!p||!poly.length||!i&&!j)continue
      const dx=p[0]-x,dy=p[1]-y
      const c=(dx*dx+dy*dy)/2
      const next:Point[]=[]
      let [u,v]=poly[poly.length-1]!
      let before=dx*(u-x)+dy*(v-y)-c
      for(const point of poly){
        const [a,b]=point
        const after=dx*(a-x)+dy*(b-y)-c
        if((before>0)!==(after>0)){
          const mix=before/(before-after)
          next.push([u+(a-u)*mix,v+(b-v)*mix])
        }
        if(after<=0)next.push(point)
        u=a;v=b;before=after
      }
      poly=next
    }
    if(poly.length<3)continue
    const f=n(k+72)
    const grad=g.createRadialGradient(x,y,0,x,y,size*.72)
    grad.addColorStop(0,palette(f,.062+f*.12))
    grad.addColorStop(.8,palette(.2+f*.33,.23+.11*f))
    grad.addColorStop(1,palette(.7,.6+s.bass*.28))
    g.fillStyle=grad;g.strokeStyle=palette(.5,.6+s.level*.25);g.lineWidth=.46+n(72)*2
    g.beginPath()
    if(organic){
      const a=poly[poly.length-1]!,b=poly[0]!
      g.moveTo((a[0]+b[0])/2,(a[1]+b[1])/2)
      for(let i=0;i<poly.length;i++){
        const a=poly[i]!,b=poly[(i+1)%poly.length]!
        g.quadraticCurveTo(a[0],a[1],(a[0]+b[0])/2,(a[1]+b[1])/2)
      }
    }else for(const p of poly)g.lineTo(...p)
    g.closePath();g.fill();g.stroke()
  }
}
export function patternScene(d:Draw){
  const b=brush(d),type=patternGroups.get(d.name)
  if(type==='Tunnel'||/Passage|Industrial|Entrance/.test(d.name))tube(b)
  else if(type==='Clouds'||/Clouds/.test(d.name))vapor(b)
  else if(type==='Terrain'||/Alps|Terrain|Mountain|Frozen|Canyon|Wasteland/.test(d.name))ridges(b)
  else if(type==='Canvas effects'||/Voronoi|Cellular/.test(d.name))cells(b)
  else if(type==='Patterns'||type==='Background')mosaic(b)
  else arrays(b)
}
