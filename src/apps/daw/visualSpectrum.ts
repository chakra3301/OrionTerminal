import type { VisualSignal } from './visualSound'
import { vizClamp } from './visualizer'

export type Draw={
  g:CanvasRenderingContext2D;w:number;h:number;t:number;name:string;signal:VisualSignal
  raw:(i:number,reset?:number)=>number;v:(i:number,reset?:number)=>number
}
export const tau=Math.PI*2
export const hash=(i:number)=>{
  let n=Math.imul(i+1237,0x9e3779b1)
  n=Math.imul(n^(n>>>16),0x27d4eb2d)
  return ((n^(n>>>15))>>>0)/4294967296
}
export const color=(h:number,s:number,l:number,a=1)=>'hsla('+(h*360)+','+vizClamp(s)*100+'%,'+vizClamp(l)*100+'%,'+vizClamp(a)+')'
// Standard visualizer colors store HSV with an inverted value control.
// Convert to HSL for the canvas color grammar without losing hue near white.
export function pigment(h:number,s:number,dim:number,a=1,light=0){
  const value=1-vizClamp(dim)
  const l=value*(1-vizClamp(s)*.5)
  return color(h,l<=0||l>=1?0:(value-l)/Math.min(l,1-l),l+light,a)
}
export const tint=({v}:Draw,offset=0,a=1,light=0)=>pigment(v(1)+offset,v(2),v(3),a,light)
export function band(s:VisualSignal,f:number){
  const n=vizClamp(f)*(s.bands.length-1),i=Math.floor(n)
  return s.bands[i]!+(n-i)*((s.bands[i+1]??s.bands[i]!)-s.bands[i]!)
}
export function place({g,v,w,h}:Draw){
  g.translate(w*v(5,.5),h*v(6,.5))
}
export function hueRamp(d:Draw,width:number,gradient=.5){
  const fill=d.g.createLinearGradient(-width/2,0,width/2,0)
  fill.addColorStop(0,tint(d,-.12*gradient,1,.05))
  fill.addColorStop(.42,tint(d,.075*gradient))
  fill.addColorStop(1,tint(d,.46*gradient,1,.06))
  return fill
}

export function spectrum(d:Draw){
  const {g,v,w,h,signal:s,name,t}=d
  const size=Math.min(w,h)
  place(d)
  g.strokeStyle=g.fillStyle=tint(d)
  g.lineJoin='round'
  g.lineCap='round'
  if(name==='Polar'||name==='FreqRing'||name.includes('Polar')){
    const polar=name!=='FreqRing'
    const count=polar?Math.round(16+224*v(7,.6)):120
    const mag=polar?v(10,.52):v(9,.6)
    const thick=polar?v(11,.4):v(7,.3)
    const radius=size*(.065+.39*v(4,.5)+.022*s.bass)
    const line=Math.max(.55,tau*radius/count*(.25+thick))
    g.rotate(tau*(polar?v(13):v(8)))
    const power=size*mag*.41
    g.globalCompositeOperation='lighter'
    g.beginPath()
    g.arc(0,0,radius,0,tau)
    g.lineWidth=Math.max(1,line*.45)
    g.strokeStyle=tint(d,0,.34)
    g.stroke()
    const threshold=polar?v(9):0
    const softness=polar?v(12,.35):.4
    for(let i=0;i<count;i++){
      const r=i/count,a=tau*r-Math.PI/2
      const f=2*Math.min(r,1-r)
      const n=Math.max(0,band(s,v(14)>.5?1-f:f)-threshold)
      const y=1+power*n
      const c=Math.cos(a),q=Math.sin(a)
      const reversed=polar&&v(8)>.5
      g.strokeStyle=tint(d,.26*f,.82,.1*n)
      g.lineWidth=line
      const start=radius-(reversed?y:.12*y)
      const end=radius+(reversed?.15*y:y)
      g.beginPath()
      g.moveTo(c*start,q*start)
      g.lineTo(c*end,q*end)
      g.stroke()
      if(softness&&n>.07){
        g.lineWidth=line*(1+softness*2)
        g.strokeStyle=tint(d,.26*f,.18*softness)
        g.stroke()
      }
    }
    return
  }
  if(name==='JoyDividers'){
    const rows=5+Math.round(v(7,.6)*35)
    const gap=size*(.4+v(9,.55)*1.1)/rows
    const width=w*(.24+.64*v(4,.6))
    g.lineWidth=1+v(10,.28)*2.7
    for(let line=0;line<rows;line++){
      const y=gap*(line-rows*.5)
      g.beginPath()
      for(let i=0;i<=160;i++){
        const f=i/160
        const wave=band(s,Math.abs(f-.5)*1.9)
        const motion=(.6+.4*Math.sin(15*f+t*(1+v(11,.6)*7)-line*.44))
        const z=size*(.09+v(8,.5)*.13)*wave*motion*Math.sin(Math.PI*f)**2
        g.lineTo((f-.5)*width,y-z)
      }
      g.strokeStyle=tint(d,.28*line/rows,.85)
      g.stroke()
      g.lineTo(width/2,y+gap);g.lineTo(-width/2,y+gap)
      g.fillStyle='#0b101b'
      g.fill()
    }
    return
  }
  if(name.includes('Wave')){
    const length=w*(.2+.75*v(4,.8))
    const amp=size*(.03+v(9,.36)*.28)
    g.rotate(tau*v(7))
    g.strokeStyle=hueRamp(d,length,.55)
    g.lineWidth=.75+v(8,.3)*4.5
    g.beginPath()
    for(let i=0;i<s.wave.length;i++)g.lineTo(length*(i/(s.wave.length-1)-.5),s.wave[i]!*amp)
    g.stroke()
    g.lineWidth*=3
    g.strokeStyle=tint(d,0,.09)
    g.stroke()
    return
  }
  const reflect=name==='ReflectedPeeks'
  const length=w*(.12+.83*v(4,.72))
  const count=Math.round(10+v(7,.45)*144)
  const pitch=length/count
  const power=size*(reflect?.32:.14+v(11,.55)*.46)
  const down=reflect||v(12)>.35
  const gap=.12+.8*v(10,.21)
  const bar=pitch*(1-gap)
  const cap=Math.min(2.4,bar*.45)
  const drawn=v(14)>.7&&!reflect
  if(!reflect)g.rotate(v(8)*tau)
  g.fillStyle=hueRamp(d,length,v(9,.73))
  g.strokeStyle=g.fillStyle
  g.lineWidth=1.65
  g.beginPath()
  for(let i=0;i<count;i++){
    const f=i/(count-1)
    const value=band(s,reflect?Math.abs(2*f-1):f)
    const edge=reflect?1:(1-v(15,.35)+v(15,.35)*Math.sin(f*Math.PI)**.6)
    const level=value*power*edge
    const floor=reflect?0:-length*.1*Math.sin((f-.5)*Math.PI)*v(16)
    const x=(i+.5)*pitch-length/2
    const y=Math.max(v(13)>.5?0:1.3,level)
    if(drawn){g.lineTo(x,floor-y);continue}
    if(!y)continue
    g.moveTo(x-bar/2+cap,floor-y)
    g.roundRect(x-bar/2,floor-y,bar,y*(down?2:1),cap)
  }
  if(drawn){
    g.stroke()
    g.lineTo(length/2,0)
    g.lineTo(-length/2,0)
    g.globalAlpha*=.22
    g.fill()
  }else g.fill()
}
