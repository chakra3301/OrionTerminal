import { hash, band, place, tau, tint, type Draw } from './visualSpectrum'

function round(g:CanvasRenderingContext2D,x:number,y:number,r:number){
  g.beginPath();g.arc(x,y,Math.max(.25,r),0,tau);g.fill()
}
function orbits(d:Draw){
  const {g,w,h,v,t,name,signal:s}=d
  const ball=name==='BallZ',cube=name==='CubesGrasping',dance=name==='FruityDanceLine'
  const n=cube?58:dance?Math.floor(v(10,.55)*13)+2:Math.floor(v(7,.5)*76)+8
  const r=Math.min(w,h)*(.06+.46*v(4,.53))
  place(d)
  for(let j=0;j<n;j++){
    const f=j/n
    const z=hash(j*17+373)
    const k=band(s,f)
    const theta=t*(.2+v(9,.5))*z+tau*f
    const a=(t*(1.32+2*z)+z*tau)%Math.PI
    const size=r*(.022+.054*z+.052*k)
    const x=ball||dance?(f-.5)*w*.76:Math.cos(theta)*r*(.74+.33*k)
    const y=ball?r*(.86-Math.sin(a)*(1.26+.52*k)):dance?r*(.25-.29*Math.sin(theta*6)-.3*k):Math.sin(theta)*r*(.7+.24*k)
    g.fillStyle=tint(d,z*.36,.8,.16*z)
    if(cube||dance){
      const side=dance?r*.21:size
      g.save()
      g.translate(x,y);g.rotate(theta*(dance?4:1))
      g.fillRect(-side,-side,side*2,side*2)
      g.fillStyle=tint(d,.24+z*.36,.89,-.24)
      g.beginPath()
      g.moveTo(side,-side);g.lineTo(side*1.44,-side*1.38);g.lineTo(side*1.44,side*.62);g.lineTo(side,side);g.closePath();g.fill()
      g.fillStyle=tint(d,.08+z*.36,.89,.15)
      g.beginPath();g.moveTo(-side,-side);g.lineTo(-side*.56,-side*1.38);g.lineTo(side*1.44,-side*1.38);g.lineTo(side,-side);g.closePath();g.fill()
      g.restore()
    }else{
      round(g,x,y,size)
      g.fillStyle='rgba(255,255,255,.6)'
      round(g,x-size*.26,y-size*.26,size*.3)
    }
  }
}
function cloud(d:Draw){
  const {g,w,h,v,t,signal:s,name}=d
  const grid=name==='8x8x8_Eggs'
  const r=Math.min(w,h)*(.03+.39*v(grid?4:name==='Mandelbulb'?1:6,.55))
  const yaw=t*(.1+v(7,.5)*.55),c=Math.cos(yaw),u=Math.sin(yaw)
  const tilt=t*(.12+v(8,.6)*.4),ct=Math.cos(tilt),st=Math.sin(tilt)
  if(name==='Mandelbulb')g.translate(w*v(2,.5),h*v(3,.5))
  else if(name==='RhodiumLiquidCarbon')g.translate(w*.5,h*.5)
  else place(d)
  const n=grid?512:1824
  const palette=Array.from({length:40},(_,i)=>tint(d,i/40*.43,.8,.14*(i/20-1)))
  for(let i=0;i<n;i++){
    let x=(i%8)/3.5-1,y=(Math.floor(i/8)%8)/3.5-1,z=(Math.floor(i/64)%8)/3.5-1
    const f=i/n,level=band(s,Math.abs(f*2-1))
    if(grid){
      x+=Math.sin(t*f*3.5)*v(12)*.14
      y+=Math.sin(5*x+z*2+t)*v(11)*.23*level
    }else{
      const a=i*2.3999632,b=Math.acos(2*f-1)
      const power=name==='Mandelbulb'?Math.floor(4+v(8,.5)*9):5
      const lobe=Math.sin(a*power+t*.34)*Math.sin(b*power)
      const ripples=Math.cos(a*power*2.5-b*power*3+t*1.6)
      const focus=1+.26*lobe+.08*ripples+level*.15
      x=Math.sin(b)*Math.cos(a)*focus
      y=Math.cos(b)*focus
      z=Math.sin(b)*Math.sin(a)*focus
    }
    const dx=x*c-z*u,dy1=x*u+z*c
    const dy=y*ct-dy1*st,dz=y*st+dy1*ct
    const scale=4/(4+dz)
    const size=(grid?.043:.013)*r*scale*(.84+.58*level)
    g.fillStyle=palette[Math.min(39,Math.max(0,Math.floor((1.8-dz)*11)))]!
    round(g,dx*scale*r,dy*scale*r,size)
  }
}
function filament(d:Draw){
  const {g,w,h,v,t,name,signal:s}=d
  const spokes=name==='DeathClock8'?8:name==='Pentaskelion'?5:name==='OnOffSpikes'?Math.round(6+v(7,.5)*51):27
  const r=Math.min(w,h)*(.14+.32*v(4,.51))
  place(d)
  const alpha=g.globalAlpha
  g.rotate(t*(v(8,.5)-.38))
  g.lineWidth=name==='Filaments'?1.18+v(12,.33)*5:.7+v(12,.33)*3
  for(let j=0;j<spokes;j++){
    g.rotate(tau/spokes)
    const a=j/spokes,level=band(s,a)
    const phase=t*2.31+j*.38
    const length=r*(.72+.24*level+.09*Math.sin(phase))
    const curl=r*(.12+v(9,.5)*.24)*Math.sin(phase*.67)
    g.globalAlpha=alpha*(.58+level*.42)
    g.strokeStyle=g.fillStyle=tint(d,.38*a,.85,name==='Filaments'?.145+level*.16:0)
    g.beginPath();g.moveTo(r*.16,0)
    g.bezierCurveTo(r*.34,curl,length*.7,-curl,length,0)
    g.stroke()
    round(g,length,0,1+level*3)
    if(name==='DeathClock8')for(let i=0;i<4;i++){
      const x=length*.52+i*r*.07
      g.beginPath();g.moveTo(x,-7);g.lineTo(x,7);g.stroke()
    }
    if(name==='Pentaskelion'){
      g.beginPath();g.arc(length,0,r*.11,0,tau);g.stroke()
    }
  }
}
function puppet(d:Draw){
  // Damped pendulum response to a periodic drive and current bass.
  const {g,w,h,v,t,signal:s}=d
  const r=Math.min(w,h)*(.055+.21*v(4,.54))
  const drive=t*(.78+v(7,.74))
  const sway=Math.sin(drive)*.26+Math.sin(2.37*drive)*.12
  place(d);g.rotate(sway)
  g.strokeStyle=g.fillStyle=tint(d)
  g.lineWidth=r*.068
  g.lineCap='round'
  const link=(x:number,y:number,length:number,a:number)=>{
    const dx=x+Math.sin(a)*length,dy=y+Math.cos(a)*length
    g.beginPath();g.moveTo(x,y);g.lineTo(dx,dy);g.stroke();round(g,dx,dy,r*.068)
    return [dx,dy] as const
  }
  round(g,0,-r*1.08,r*.235)
  link(0,-r*.85,r*.96,0)
  for(const side of [-1,1]){
    const phase=drive*1.74+side*.85
    const [x,y]=link(0,-r*.73,r*.62,side*(1.24+.52*Math.sin(phase)+s.level*.41))
    link(x,y,r*.51,side*(.5+.55*Math.sin(phase-.42)+s.bass*.25))
    const [u,z]=link(0,r*.11,r*.64,side*(.47+.24*Math.sin(phase)))
    link(u,z,r*.61,side*(.19-.43*Math.cos(phase-.35)))
  }
}
export function objectScene(d:Draw){
  switch(d.name){
    case 'Ragdoll':return puppet(d)
    case '8x8x8_Eggs':case 'Mandelbulb':case 'RhodiumLiquidCarbon':return cloud(d)
    case 'CubesGrasping':case 'BallZ':case 'FruityDanceLine':return orbits(d)
    default:return filament(d)
  }
}
