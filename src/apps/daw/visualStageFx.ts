import { copySurface, postProcess } from './visualPost'
import { hash, tau, tint, band, pigment, place, type Draw } from './visualSpectrum'
import { vizClamp } from './visualizer'
import type { Texture } from './visualGeometry'

export function stagePost(d:Draw,scratch:HTMLCanvasElement,source?:Texture){
  const {g,w,h,t,signal:s,name,raw,v}=d
  if(name==='Blur'){
    postProcess({...d,name:'Youlean Blur'},scratch)
    return
  }
  copySurface(scratch,g.canvas)
  if(name==='Youlean Drop Shadow'){
    const scale=g.canvas.width/w
    g.globalCompositeOperation='destination-over'
    g.shadowColor='rgba('+Array(3).fill(Math.round(255*v(6))).join(',')+','+v(0,.55)+')'
    g.shadowBlur=v(1)*scale*h*(v(2)?1:.25)
    g.shadowOffsetX=Math.cos(tau*v(5))*v(4)*h*scale+g.canvas.width*2
    g.shadowOffsetY=Math.sin(tau*v(5))*v(4)*h*scale
    g.drawImage(scratch,-w*2,0,w,h)
    return
  }
  if(name==='Watercolor'){
    g.globalAlpha=1-v(0)
    const wide=42+Math.round(438*(1-v(3)))
    copySurface(scratch,g.canvas,wide,Math.max(1,Math.round(h*wide/w)))
    g.drawImage(scratch,0,0,w,h)
    g.globalCompositeOperation='overlay'
    g.globalAlpha*=v(2)
    g.drawImage(scratch,-v(1)*4,0,w,h)
    return
  }
  if(name==='Raindrops'){
    for(let i=0,n=Math.round(220*v(0));i<n;i++){
      const r=h*(.004+.018*hash(i+750)),x=w*hash(i),y=h*((t*(.02+.12*hash(i+13))+hash(i+386))%1)
      g.save()
      g.beginPath();g.ellipse(x,y,r,r*1.15,0,0,tau);g.clip()
      g.translate(x,y);g.scale(1.25+v(1),1.25+v(1));g.drawImage(scratch,-x,-y+r*.25,w,h)
      g.fillStyle='rgba(255,255,255,.4)'
      g.beginPath();g.arc(-r*.36,-r*.52,r*.13,0,tau);g.fill()
      g.restore()
    }
    return
  }
  if(name==='Youlean From Buffer'||name==='Youlean Mask'){
    if(!source)return
    if(name.endsWith('Mask'))g.globalCompositeOperation=v(0)>.5?'source-over':'destination-in'
    else {
      if(v(0)>.5)g.globalCompositeOperation='screen'
      g.globalAlpha=v(1,1)
      g.translate(v(3)?w:0,v(4)?h:0);g.scale(v(3)?-1:1,v(4)?-1:1)
    }
    g.drawImage(source,0,0,w,h)
    return
  }
  g.clearRect(0,0,w,h)
  if(name==='Youlean Audio Shake'){
    let level=0
    for(let i=0;i<8;i++)level=Math.max(level,band(s,v(3)+(v(4)-v(3))*i/7))
    const a=Math.max(0,level+s.bass*v(5)-v(2))*v(1)*.08*(v(12)?-1:1)
    const rhythm=Math.sin(t*37)*a
    const cx=w*v(8,.5),cy=h*v(9,.5)
    const mode=Math.round(raw(0))
    g.translate(cx+(mode===1?0:rhythm*w),cy+(mode===2?0:Math.cos(t*27)*a*h))
    if(mode===3||mode===4)g.rotate(rhythm)
    const scale=1+Math.abs(a)*(1+v(11)*4)
    g.scale(scale,scale)
    g.drawImage(scratch,-cx,-cy,w,h)
    return
  }
  const x=v(0,.5)*w,y=v(1,.5)*h
  g.translate(x,y)
  g.rotate((v(3,.5)-.5)*tau)
  if(name==='Youlean Image Rotation'){
    g.rotate(t*(v(5,.5)-.5)*2)
    const scale=Math.max(.01,v(4,.5)*2)
    g.scale(scale,scale)
    const node=v(6)>.5&&source?source:scratch
    if(v(7)>.5)for(let i=-1;i<=1;i++)for(let j=-1;j<=1;j++){
      g.save()
      g.translate(w*i,h*j)
      if(raw(7)>1){g.translate(i?2*(x-w/2):0,j?2*(y-h/2):0);g.scale(i?-1:1,j?-1:1)}
      g.drawImage(node,-x,-y,w,h)
      g.restore()
    }
    else g.drawImage(node,-x,-y,w,h)
    return
  }
  const n=4+Math.round(12*(1-v(4)))*2
  const scale=1+v(9)*Math.sin(t*v(10)*2)*.6
  const a=tau/n,r=Math.hypot(w,h)*2
  for(let i=0;i<n;i++){
    g.save()
    g.rotate(i*a)
    g.beginPath();g.moveTo(0,0);g.lineTo(r,0);g.lineTo(r*Math.cos(a+.004),r*Math.sin(a+.004));g.closePath();g.clip()
    if(i%2){g.rotate(a);g.scale(1,-1)}
    g.scale(scale,scale)
    g.rotate(t*(v(6,.5)-.5)*2)
    g.drawImage(scratch,-w*v(7,.5),-h*v(8,.5),w,h)
    g.restore()
  }
}

export function timeIndicator(d:Draw,duration=0){
  const {g,w,h,t,name,raw,v}=d
  const progress=duration?vizClamp(t/duration):0
  if(name==='Youlean Time Stamp'){
    const n=Math.floor(raw(7)===1?Math.max(0,duration-t):t)
    const pad=(s:number)=>String(s).padStart(2,'0')
    const time=(n>=3600?pad(Math.floor(n/3600))+':':'')+pad(Math.floor(n/60)%60)+':'+pad(n%60)
    g.translate(w*v(4,.5),h*v(5,.5))
    g.rotate((v(6,.5)-.5)*tau)
    g.font='600 '+Math.max(6,h*.19*v(9,.24))+'px Menlo,monospace'
    g.textBaseline='middle';g.textAlign='center';g.fillStyle=tint(d)
    g.fillText(time,0,0)
    return
  }
  const circle=!!v(19),r=Math.min(w,h)*v(10)*.44
  const x=w*v(11,.5),y=h*v(12,.5)
  g.translate(x,y)
  g.rotate(v(15)*tau)
  g.lineWidth=Math.max(1,h*.043*v(13))
  g.lineCap=v(18)?'round':'butt'
  const a=progress*tau-Math.PI/2
  const edge=(n:number,full:boolean)=>{
    g.strokeStyle=pigment(v(n),v(n+1),v(n+2))
    g.beginPath()
    if(circle)g.arc(0,0,r,-Math.PI/2,full?1.5*Math.PI:a)
    else{g.moveTo(-w*v(10)*.5,0);g.lineTo(w*v(10)*(full?.5:progress-.5),0)}
    g.stroke()
  }
  if(!v(16))edge(7,true)
  if(!v(17))edge(1,false)
  g.fillStyle=pigment(v(4),v(5),v(6))
  g.beginPath()
  g.arc(circle?r*Math.cos(a):w*v(10)*(progress-.5),circle?r*Math.sin(a):0,v(14)*h*.1,0,tau)
  g.fill()
}

export function shapePeaks(d:Draw){
  const {g,w,h,name,signal:s,v,raw}=d
  const scope=name==='Youlean Waveform'
  const n=Math.floor(12+v(scope?8:9)*240)
  const circle=scope?!!v(15):!!raw(23)||!!raw(31)
  const cx=w*v(4,.5)*.94,r=h*v(4,.5)*v(scope?9:11,.5)*.53
  const power=v(scope?11:13,.44)*h*.54
  const polar=2*v(scope?10:14,.5)-1
  const bars=scope?!v(16):!v(26)
  place(d)
  g.rotate((v(7,.5)-.5)*tau)
  g.lineWidth=Math.max(.6,v(scope?12:20,.5)*(bars?1.64*Math.max(1,cx/n):h*.014))
  g.lineCap=v(scope?13:25)?'round':'butt'
  g.strokeStyle=tint(d,scope?(v(21,.5)-.5)*s.bass:0)
  g.lineJoin='round'
  g.beginPath()
  for(let k=0;k<=n;k++){
    const x=k/n
    const wave=s.wave[Math.round(x*(s.wave.length-1))]!
    const amp=scope?wave:Math.max(0,band(s,x*v(8,1))-v(10))**(.85+v(30)*1.4)
    const z=(amp+v(scope?14:12)*.3)*power
    const a=x*tau+v(24)*tau
    const dx=circle?Math.sin(a):0,dy=circle?-Math.cos(a):-1
    const px=circle?r*dx:cx*(x-.5),py=r*dy*(circle?1:0)
    if(bars)g.moveTo(px-dx*z*.5*(1+polar),py-dy*z*.5*(1+polar))
    g.lineTo(px+dx*z*(bars?.5-.5*polar:1),py+dy*z*(bars?.5-.5*polar:1))
  }
  g.stroke()
}
