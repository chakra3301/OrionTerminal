import { pigment, hash, tint, place, tau, band, color, type Draw } from './visualSpectrum'
import type { Texture } from './visualGeometry'

function sky(d:Draw){
  const {g,v,w,h,signal:s}=d
  const gradient=g.createRadialGradient(w*.46,h*.32,0,w*.5,h*.4,w*.67)
  gradient.addColorStop(0,tint(d,.068,.97,.14+s.level*.28))
  gradient.addColorStop(.56,tint(d,-.048,1,-.06))
  gradient.addColorStop(1,'#03040a')
  g.fillStyle=gradient;g.fillRect(0,0,w,h)
  g.fillStyle=tint(d,-.15,.35,.3)
  const size=w*.00084
  for(let i=0;i<360;i++)g.fillRect(w*hash(i*12),h*hash(1+i*329),size*(.3+hash(i+4)),size)
  if(v(4)<1)g.globalAlpha*=.94+.06*v(4)
}
function thorns(d:Draw){
  const {g,w,h,v,t,signal:s}=d
  sky(d)
  g.translate(w/2,h*(.72-v(6,.5)*.4))
  const spin=(v(7)-.5)*3+t*v(5,.32)*.3
  for(let n=0;n<7;n++){
    const f=n/7
    const r=h*(.07+f**1.7*.7)*(1+s.bass*.09)
    const count=31+n*2
    const theta=tau/count
    const path=new Path2D()
    const direction=n%2?1:-1
    for(let i=0;i<count;i++){
      const a=i*theta+spin*direction*(1+f),m=.5+.5*Math.sin(5*a+f*tau+t*.3)
      const x=r*Math.cos(a)*1.2,y=r*Math.sin(a)
      const z=.21+.8*m+hash(i*n)*.1+s.level*.3
      const a2=a+theta
      path.moveTo(x,y)
      path.quadraticCurveTo(x*(1+z*.3),y*(1+z*.3),Math.cos(a+z*.18*direction)*r*(1+z),Math.sin(a+z*.18*direction)*r*(1+z))
      path.quadraticCurveTo(x*(1+z*.12),y*(1+z*.12),r*Math.cos(a2)*1.2,r*Math.sin(a2))
    }
    const paint=g.createLinearGradient(-r,-r,r,r)
    paint.addColorStop(0,tint(d,-.09,.94,.22-f*.27))
    paint.addColorStop(.5,tint(d,.14,1,-.21))
    paint.addColorStop(1,'#030308')
    g.fillStyle=paint;g.strokeStyle=tint(d,.15,.63,.25);g.lineWidth=.8
    g.fill(path);g.stroke(path)
  }
}
function dots(d:Draw){
  const {g,w,h,v,t,signal:s}=d
  const nx=5+Math.floor(40*v(5)),ny=3+Math.floor(32*v(4))
  const drift=v(6)*h*(.09+s.level*.1),a=t*v(7)*3
  const size=.28+1.5*v(15)
  g.translate(w/2,h/2)
  g.rotate((v(16,.5)-.5)*tau+(v(19,.5)-.5)*t*.14)
  g.scale(size,size)
  g.lineWidth=.4+v(11)*(2+v(12)*s.peak*5)
  g.lineCap=v(14)?'round':'butt'
  for(let j=0;j<ny;j++){
    const f=j/ny
    g.beginPath()
    for(let i=0;i<nx;i++){
      const u=i/(nx-1)
      const x=w*(u-.5)+drift*Math.sin(a+f*8+u*2)
      const y=h*(f-.5)+drift*(Math.sin(a+u*5-f*7)+band(s,u)*.74)
      if(v(10)){if(i===0)g.moveTo(x,y);else g.lineTo(x,y)}
      else{const r=Math.max(.4,v(9,.4)*h/(ny*1.8));g.moveTo(x+r,y);g.arc(x,y,r,0,tau)}
    }
    g.fillStyle=g.strokeStyle=tint(d,f*.08,.9-v(13)*(.56-s.level*.56))
    if(v(10))g.stroke()
    else g.fill()
  }
}
function road(d:Draw){
  const {g,w,h,v,t,signal:s}=d
  const horizon=h*(.29+.38*v(8)),sun=h*(.1+.14*v(13))*(1+s.bass*.1)
  const x=w*(.32+.34*v(9,.5))
  const back=g.createLinearGradient(0,0,0,h)
  back.addColorStop(0,'#0a0521');back.addColorStop(horizon/h,tint(d,.1,.96,-.18))
  back.addColorStop(1,'#030519')
  g.fillStyle=back;g.fillRect(0,0,w,h)
  const light=g.createLinearGradient(0,horizon-sun,0,horizon)
  light.addColorStop(0,'#ffecaa');light.addColorStop(1,tint(d,-.08,1,.13))
  g.save()
  g.beginPath();g.arc(x,horizon,sun,Math.PI,2*Math.PI);g.clip()
  g.fillStyle=light
  for(let i=0;i<18;i++)g.fillRect(x-sun,horizon-sun+i*sun/18,sun*2,(1-i/29)*sun/18)
  g.restore()
  const rows=7+Math.floor(v(19)*23),cols=12+Math.floor(v(20)*30)
  const phase=t*(.21+v(11)*3)
  g.fillStyle='#040718';g.fillRect(0,horizon,w,h-horizon)
  const grid=pigment(v(4),v(5),v(6))
  const step=(r:number,j:number)=>{
    const z=(r+1-phase%1)/(rows+1)
    const u=j/cols-.5
    const along=(r-Math.floor(phase))/rows
    const scale=.013+z*z
    const y=horizon+scale*(h-horizon)
    const cut=Math.max(0,Math.abs(u)-v(12)*.106)
    const elevation=cut*(h-y+h*.6)*v(14)*(.85+.44*Math.sin(u*31+along*8)+.37*Math.sin(u*103-along*17)+s.level)
    return [x+u*scale*w*4,y-elevation] as const
  }
  g.strokeStyle=grid
  for(let r=0;r<=rows;r++){
    g.lineWidth=Math.max(.28,(.5+v(15)*2)*(1-v(16)*.66+v(16)*r/rows))
    g.beginPath()
    for(let j=0;j<=cols;j++){
      g.lineTo(...step(r,j))
      if(r<rows){g.lineTo(...step(r+1,j));g.moveTo(...step(r,j))}
    }
    g.stroke()
  }
}
function tunnel(d:Draw,source?:Texture){
  const {g,w,h,v,t,signal:s}=d
  const n=3+Math.round(44*v(12)),time=t*v(11,.23)
  place(d)
  g.rotate(v(9)*tau+(v(16,.5)-.5)*t)
  for(let j=0;j<n;j++){
    const f=(j+time%1)/n
    const z=.06+f**2*2
    const sx=(.08+v(7))*w*z*v(4,.9),sy=(.08+v(8))*h*z*v(4,.9)
    g.save()
    g.translate((v(17,.5)*(1-f)+v(23,.5)*f-.5)*w,(v(18,.5)*(1-f)+v(24,.5)*f-.5)*h)
    g.rotate((v(15,.5)-.5)*tau*f)
    g.globalAlpha*=Math.sin(Math.PI*f)**(.38+v(19))
    if(source)g.drawImage(source,-sx,-sy,2*sx,2*sy)
    else{
      g.strokeStyle=tint(d,f*.13,1,.13+s.level*.28)
      g.lineWidth=.6+z*v(21,.33)*9
      g.beginPath();g.roundRect(-sx,-sy,sx*2,sy*2,Math.min(sx,sy)*v(13));g.stroke()
    }
    g.restore()
  }
}
export function stageScene(d:Draw,source?:Texture){
  const {g,v,w,h,t,signal:s,name}=d
  if(name==='Youlean Background MDL')return dots(d)
  if(name==='Youlean Retro Road')return road(d)
  if(name==='Youlean Tunnel')return tunnel(d,source)
  if(name==='Alien Thorns')return thorns(d)
  if(name==='Youlean Gradient Maker'){
    const grad=v(6)?g.createRadialGradient(w*.5,h*.5,0,w*.5,h*.5,w*(.27+.5*v(7))):g.createLinearGradient(0,0,w,h)
    grad.addColorStop(0,tint(d,.07,1-v(4),.28));grad.addColorStop(1,tint(d))
    g.fillStyle=grad;g.fillRect(0,0,w,h)
    return
  }
  sky(d)
  const r=h*(.13+v(7)*.35+s.bass*.06)
  g.translate(w/2,h/2)
  g.rotate(t*v(10)*.5)
  const segments=6+2*Math.floor(v(6)*6)
  for(let j=0;j<segments;j++){
    const phi=(j+.5)*tau/segments
    const shape=new Path2D()
    for(let k=0;k<=segments;k++){
      const theta=k*tau/segments
      const x=r*Math.cos(theta)*Math.cos(phi),y=r*Math.sin(theta)
      shape.lineTo(x,y)
    }
    g.lineWidth=1.25;g.strokeStyle=tint(d,j/segments*.26,.63,.12)
    g.fillStyle=color(v(1)+j/segments*.23,.8,.48,.05)
    g.fill(shape);g.stroke(shape)
  }
}
