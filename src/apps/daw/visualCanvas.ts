import { band, color, hash, hueRamp, place, tau, tint, type Draw } from './visualSpectrum'
import { vizClamp } from './visualizer'

function grid(d:Draw){
  const {g,w,h,v}=d
  const pitch=8+68*(1-v(6,.65))
  g.strokeStyle=tint(d)
  for(let i=0;i<2;i++){
    g.lineWidth=.4+v(4+i)*2
    g.beginPath()
    for(let j=0;j<(i?h:w);j+=pitch){
      if(i){g.moveTo(0,j);g.lineTo(w,j)}
      else{g.moveTo(j,0);g.lineTo(j,h)}
    }
    g.stroke()
  }
}
function sky(d:Draw){
  const {g,w,h,v,t,signal:s}=d
  const horizon=h*(.28+.4*v(6,.5))
  const fill=g.createLinearGradient(0,0,0,h)
  fill.addColorStop(0,tint(d,-.08,1,-.36));fill.addColorStop(horizon/h,tint(d,.22,1,.12))
  fill.addColorStop(1,'#030b15')
  g.fillStyle=fill;g.fillRect(0,0,w,h)
  const x=w*v(5,.5),y=horizon-h*.13
  const radius=(.044+.16*v(4,.5))*h
  g.fillStyle=color(v(1)+.35,.74,.75)
  g.beginPath();g.arc(x,y,radius,0,tau);g.fill()
  g.fillStyle='#111326'
  g.fillRect(0,horizon,w,h-horizon)
  const cloud=d.name==='Cloud Ten'
  const phase=t*(.4+v(cloud?6:8,.4))
  for(let i=0;i<(cloud?33:74);i++){
    const f=i/74,py=horizon+f*f*(h-horizon)
    g.beginPath()
    const c=hash(i)
    const level=band(s,Math.abs(f-.5)*2)
    for(let j=0;j<=128;j++){
      const u=j/128
      const ripple=.07*Math.sin(u*58+phase*3+7*f)+.42*Math.cos(18*u+8*f-phase)+Math.sin(u*11+6*f+phase*.42)
      const dy=(.04+f*f)*h*(.024+level*.028)*ripple
      g.lineTo(u*w,cloud?c*h*.46+dy*4:py+dy)
    }
    g.strokeStyle=tint(d,.19*f,.13+.43*level,.16-.3*f)
    g.lineWidth=cloud?2+c*4:.72+2*f
    g.stroke()
  }
}
function weather(d:Draw){
  const {g,w,h,v,t,signal:s,name}=d
  const rain=name==='Rain',laser=name==='StarTaser2'
  const alpha=g.globalAlpha
  const n=rain?100+v(9,.65)*570:100+v(laser?11:10,.43)*200
  const speed=.14+.75*v(rain?7:10,.56)
  const width=w*(.23+v(rain?4:7,.55))
  const height=h*(.6+v(rain?4:8,.45))
  place(d)
  g.globalCompositeOperation='lighter'
  for(let i=0;i<n;i++){
    const p=hash(i*21+11),f=hash(i*7+1)
    const age=(p+t*speed*(.73+.5*f))%1
    const a=hash(i+8)*tau
    const x=rain?(f-.5)*width+(age-.5)*w*.23*(v(8,.5)-.5):Math.cos(a)*width*.53*age
    const y=rain?(age-.5)*height:Math.sin(a)*height*.51*age
    const energy=.34+s.peak*.4+f*.21
    g.globalAlpha=alpha*energy*Math.sin(age*Math.PI)
    g.lineWidth=laser?1+v(12,.65)*3:.48+1.6*f
    g.strokeStyle=tint(d,.29*f,.93)
    const fz=rain?4+23*f:laser?17+29*f:6+age*14
    g.beginPath();g.moveTo(x,y)
    if(rain)g.lineTo(x-fz*.35*(v(8,.5)-.5),y-fz)
    else{
      const r=name==='DarkSpark'?7*Math.sin(age*tau*3):0
      g.lineTo(x+fz*Math.cos(a),y+fz*Math.sin(a)+r)
    }
    g.stroke()
  }
}
function glow(d:Draw){
  const {g,w,h,v,t,name,signal:s}=d
  const lava=name==='Lava',noise=name==='Flow Noise'
  const n=noise?40:lava?30:10
  const size=Math.min(w,h)*(.08+.49*v(4,.66))
  const turn=t*(.24+.96*v(7,.42))
  const alpha=g.globalAlpha
  g.globalCompositeOperation='lighter'
  place(d)
  for(let i=0;i<n;i++){
    const u=hash(18*i+40)
    const z=hash(12*i+20)
    const angle=tau*z+turn*(.3+u)
    const x=Math.sin(angle+u)*w*(lava?.51:.45)
    const y=h*(noise?.62*Math.cos(17*u+turn):lava?.66*Math.sin(5*u+angle):.11*Math.cos(3*angle))
    const amp=band(s,u)
    const r=size*(.08+.68*z+.5*amp)
    if(!r)continue
    const fill=g.createRadialGradient(x,y,0,x,y,r)
    const hue=(lava?.16:.42)*z+.06*amp
    fill.addColorStop(0,tint(d,hue,1,.14))
    fill.addColorStop(.38,tint(d,hue,.58))
    fill.addColorStop(1,tint(d,hue+.08,0,-.14))
    g.globalAlpha=alpha*(lava?.44:noise?.22:.69)*(.44+.56*Math.sin(2*angle)**2)
    g.fillStyle=fill;g.fillRect(x-r,y-r,2*r,2*r)
    if(!lava&&!noise){
      g.strokeStyle=tint(d,hue,.7)
      g.lineWidth=.6+amp*1.5
      g.beginPath();g.moveTo(x-r*.81,y);g.lineTo(x+r*.81,y);g.stroke()
    }
  }
}
function contours(d:Draw){
  const {g,w,h,v,t,name,signal:s}=d
  const ngon=name==='N-gonFigure',satisfy=name==='OverlySatisfying'
  const radius=Math.min(w,h)*(.075+.37*v(4,.65))
  const sides=ngon?3+Math.round(v(7,.42)*11):120
  const count=9+Math.floor(v(9,.65)*53)
  const alpha=g.globalAlpha
  if(satisfy)g.translate(w/2,h/2);else place(d)
  g.globalCompositeOperation='lighter'
  g.lineJoin='round'
  g.lineWidth=1.35
  const time=t*(.13+.66*v(satisfy?5:8,.55))
  for(let i=0;i<count;i++){
    const f=(i+1)/count
    const phase=4*f+time
    g.strokeStyle=tint(d,.24*f,.55)
    g.globalAlpha=alpha*(.24+.61*f)
    g.beginPath()
    for(let j=0;j<=sides;j++){
      const u=j/sides
      const angle=u*tau+time+f*(ngon?1.1:.45)
      const mod=ngon?0:.13*Math.cos(angle*3+phase)+.17*Math.sin(4*angle-3*f-time*1.4)
      const r=radius*(.16+.87*f+mod)*(1+.11*s.bass)
      if(name==='TaffyPulls'){
        const yy=Math.sin(phase+u*7)*.41+Math.sin(11*u+phase*3)*.21+f-.5
        g.lineTo((u-.5)*radius*3,yy*radius*(1+v(8,.41)))
      }else g.lineTo(Math.cos(angle)*r+radius*.19*Math.sin(phase),Math.sin(angle)*r)
    }
    g.stroke()
  }
}
function code(d:Draw,text:string[]){
  const {g,w,h,t,v,signal:s}=d
  const alphabet=(text.join(' ')||'0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ').slice(0,256)
  const size=9+v(4,.54)*11,columns=Math.ceil(w/size)
  g.font=size+'px monospace'
  g.fillStyle=hueRamp(d,w)
  const alpha=g.globalAlpha
  for(let i=0;i<columns;i++){
    const drop=(t*(.17+.23*hash(i))+hash(i*15+87))%1
    const n=Math.floor(4+hash(i*7)*18)
    for(let j=0;j<n;j++){
      const y=drop*(h+size*n)-j*size
      if(y<0||y>h+size)continue
      const index=Math.floor(hash(i*77+j+Math.floor(t*4))*alphabet.length)
      g.globalAlpha=alpha*vizClamp((1-j/n)*(.52+s.peak*.48))
      g.fillText(alphabet[index]!,i*size,y)
    }
  }
}
export function canvasEffect(d:Draw,text:string[]){
  switch(d.name){
    case 'Grid':return grid(d)
    case 'CoreDump':return code(d,text)
    case 'Cloud Ten':case 'SkyOcean':return sky(d)
    case 'Rain':case 'StarTaser2':case 'DarkSpark':return weather(d)
    case 'Lava':case 'Flow Noise':case 'Flaring':return glow(d)
    default:return contours(d)
  }
}
