import { tint, pigment as ink, band, hash, tau, type Draw } from './visualSpectrum'
import { vizClamp } from './visualizer'

// A small original vector library. Native shape numbers select a family
// of geometry. Paths, fonts and scripts from third-party files stay inert.
function move(d:Draw,x:number,y:number,w:number,h:number,anchor:number,rotation:number){
  const k=Math.round(anchor)%9
  d.g.translate(d.v(x,.5)*d.w,d.v(y,.5)*d.h)
  d.g.rotate((rotation-.5)*tau)
  d.g.translate((1-k%3)*w/2,(1-Math.floor(k/3))*h/2)
}
function ring(d:Draw,r:number,start:number,end:number){
  if(end<=start||r<=0)return
  const {g}=d
  g.beginPath()
  g.arc(0,0,r,(start-.25)*tau,(end-.25)*tau)
  g.stroke()
}
function prefab(d:Draw){
  const {g,v,raw,w,h,t,signal:s}=d
  const k=Math.round(raw(0))
  if(!k)return
  const size=Math.min(w,h)*v(7,.5)
  const width=size*v(8,1),height=size*v(9,1)
  if(width<.001||height<.001)return
  move(d,5,6,width,height,raw(10,4),v(12,.5))
  const flip=raw(11)
  g.scale(flip&1?-1:1,flip&2?-1:1)
  const pigment=(n=0,a=1)=>ink(v(2)+n,v(3),v(4),a)
  g.strokeStyle=g.fillStyle=pigment()
  const stroke=.6+v(14,.3)*4
  g.lineWidth=stroke*(v(13)>.5?.44+v(7):1)
  const from=v(15),to=v(16,1)
  if(to<=from)return
  const seed=hash(k)
  const r=Math.min(width,height)/2
  if(k>=11&&k<=32){
    const count=24+12*(k%11)
    g.save()
    g.scale(width/(2*r),height/(2*r))
    g.strokeStyle=pigment(0,.32)
    ring(d,r*.87,from,to)
    ring(d,r*.71,from,to)
    g.lineWidth*=.5
    for(let j=0;j<3;j++){
      const offset=(j%2?1:-1)*(t*.036+seed*3+j*.33)
      const begin=Math.max(from,seed*.17),end=Math.min(to,.44+.32*hash(k+j))
      g.strokeStyle=pigment(j*.053,.84)
      g.lineWidth=(j+1)*.55+stroke*.48
      ring(d,(.77+.085*j)*r,begin+offset,end+offset)
    }
    for(let i=Math.floor(count*from);i<count*to;i++){
      const f=i/count,a=f*tau
      const offset=i%6===0?.145:.052
      const amp=offset+band(s,(f*2)%1)*.062
      const x=Math.sin(a),y=-Math.cos(a)
      g.strokeStyle=pigment(f*.13,i%6===0?.96:.6)
      g.lineWidth=Math.max(.55,Math.min(tau*r/count*.55,stroke))
      g.beginPath()
      g.moveTo(x*r*(1-amp),y*r*(1-amp));g.lineTo(x*r,y*r);g.stroke()
    }
    g.restore()
    return
  }
  g.beginPath()
  g.rect(-width/2+width*from,-height/2,width*(to-from),height)
  g.clip()
  if(k<11||k>=66&&k<=93){
    const n=8+k%15
    g.lineWidth=stroke*.39
    g.beginPath()
    for(let i=0;i<=n;i++){
      const f=i/n-.5
      g.moveTo(width*f,-height/2);g.lineTo(width*f,height/2)
      g.moveTo(-width/2,height*f);g.lineTo(width/2,height*f)
    }
    g.stroke()
    return
  }
  if(k>=218&&k<=240){
    const n=8+k%26,gap=width/n
    for(let i=0;i<n;i++){
      g.fillStyle=pigment(i/n*.15,i/n<Math.max(s.peak,to)?.82:.22)
      g.fillRect(i*gap-width/2,-height*.24,gap*.72,height*.48)
    }
    return
  }
  if(k>=94&&k<=185||k>=33&&k<=38){
    const y=height*(seed-.5)*.85
    g.beginPath()
    g.moveTo(-width*.5,0)
    g.lineTo(-width*.16,0)
    g.lineTo(0,y)
    g.lineTo(width*.5,y)
    g.stroke()
    for(let i=0;i<3+k%8;i++)g.fillRect(width*.1+width*i*.032,y-10,width*.015,6)
    return
  }
  if(k>=186&&k<218){
    const corner=Math.min(r*.25,13)
    g.beginPath()
    g.moveTo(-width/2+corner,-height/2)
    g.lineTo(width/2,-height/2)
    g.lineTo(width/2,height/2-corner)
    g.lineTo(width/2-corner,height/2)
    g.lineTo(-width/2,height/2)
    g.lineTo(-width/2,-height/2+corner)
    g.closePath()
    g.stroke()
    g.fillStyle=pigment(0,.06)
    g.fill()
    for(let i=0;i<6;i++)g.fillRect(-width/2+corner+6*i,height/2-8,3,4)
    return
  }
  const count=4+k%13
  for(let i=0;i<count;i++){
    g.rotate(tau/count)
    g.fillRect(r*.47,-stroke*.6,r*(.25+.22*hash(i+k)),stroke)
  }
  ring(d,r*.24,0,1)
}
function grid(d:Draw){
  const {g,w,h,v,raw,t,signal:s}=d
  const x=w*v(6,1)*v(8,.8),y=h*v(7,1)*v(8,.8)
  move(d,4,5,x,y,raw(9,4),v(10,.5))
  const nx=2+Math.floor(v(11,.5)*39),ny=2+Math.floor(v(12,.3)*26)
  const speed=t*v(13,.5)*2
  const noise=v(14,.2)*v(15,.5)
  g.lineWidth=.38+v(17,.2)*2.8
  const px=new Float32Array(nx+1),py=new Float32Array(nx+1)
  const r=.15+v(19)*3.5
  const original=g.globalAlpha
  g.beginPath()
  for(let j=0;j<=ny;j++){
    let lx=0,ly=0
    for(let i=0;i<=nx;i++){
      const k=hash(i+j*79)
      const dx=Math.sin(speed+k*6+4*i/nx),dy=Math.cos(speed*.6+3*j/ny+k*8)
      const u=x*(i/nx-.5)+dx*noise*28
      const z=y*(j/ny-.5)+dy*noise*(32+24*s.bass)
      if(i&&k<=v(16,1)){g.moveTo(lx,ly);g.lineTo(u,z)}
      if(j&&hash(3*i+11*j)<=v(16,1)){g.moveTo(px[i]!,py[i]!);g.lineTo(u,z)}
      if(r>.25)g.fillRect(u-r/2,z-r/2,r,r)
      px[i]=lx=u;py[i]=ly=z
    }
  }
  g.globalAlpha=original*(.22+.75*v(18,.3))
  g.stroke()
}
function graph(d:Draw){
  const {g,w,h,v,raw,name,signal:s}=d
  const round=name==='HUD Graph Polar'
  const edge=Math.min(w,h)
  const width=round?v(6)*edge*1.4:v(6)*w*v(8)
  const height=round?width:v(7)*h*v(8)
  const k=round?10:11
  move(d,4,5,width,height,raw(round?7:9,4),v(round?8:10,.5))
  const start=v(k+1),stop=v(k+2,1)
  const count=128,base=v(k+3,.25)
  const min=v(k+4)
  const radius=width*.5
  g.lineWidth=.5+4*v(k+6,.4)
  g.lineJoin='round'
  const dots=v(k+7)*3.2
  const mode=raw(19),power=band(s,0)
  g.beginPath()
  for(let j=0;j<=count;j++){
    const f=j/count,p=start+(stop-start)*f
    const y=v(k)?band(s,p):Math.abs(s.wave[Math.round(p*511)]!)
    const n=Math.max(min,y*(.75+.85*v(k+5,.45)))
    const a=(f*(v(9)||1)-.25)*tau
    const r=radius*(.56+.18*base+.22*n+power*.04)
    const dx=round?Math.cos(a)*r:(f-.5)*width
    const dy=round?Math.sin(a)*r:(.47-n-base*.2)*height
    if(mode===1)g.moveTo(round?Math.cos(a)*radius*.54:dx,round?Math.sin(a)*radius*.54:height*.47)
    g.lineTo(dx,dy)
    if(dots>.1)g.fillRect(dx-dots/2,dy-dots/2,dots,dots)
  }
  g.stroke()
  if(mode===2||mode===3){
    if(!round){g.lineTo(width/2,height*.47);g.lineTo(-width/2,height*.47)}
    g.globalAlpha*=v(20,.4)
    g.fill()
  }
}
function meter(d:Draw){
  const {g,w,h,v,name,signal:s}=d
  const bar=name==='HUD Meter Bar',round=name==='HUD Meter Radial'
  const r=Math.min(w,h)*v(10,.42)*.38
  const label=round?14:17
  const level=bar?s.peak:v(label+2)||s.level
  const accent=bar?tint(d,.08):ink(v(5),v(6),v(7),1-v(4))
  const width=bar?v(7)*w:v(10)*w
  g.translate(w*v(bar?4:8,.5),h*v(bar?5:9,.5))
  if(round){
    g.lineWidth=1+v(11,.28)*r*.32
    g.strokeStyle=tint(d,0,.25)
    ring(d,r,-.36,.36)
    g.strokeStyle=accent
    ring(d,r,-.36,-.36+.72*level)
  }else{
    if(bar)g.rotate((v(6,.5)-.5)*tau)
    const size=.8+h*(bar?v(8):v(11,.35))*.08
    for(let i=0;i<48;i++){
      g.fillStyle=i/48<level?accent:tint(d,0,.23)
      g.fillRect((i/48-.5)*width,-size/2,width/66,size)
    }
    g.translate(0,-size-9)
  }
  if(!bar&&v(label)>.5){
    g.fillStyle=accent
    g.font='bold '+Math.max(10,h*v(label-1,.33)*.1)+'px Menlo,monospace'
    g.textAlign='center'
    g.textBaseline='middle'
    g.fillText(Math.round(level*100)+'%',0,0)
  }
}
function path(d:Draw){
  const {g,w,h,v,signal:s}=d
  const call=d.name==='HUD Callout Line'
  const x=w*v(4,.5),y=h*v(5,.5),r=h*v(15,.3)
  const dx=call?w*v(6):x+r*Math.cos(v(16)*tau)
  const dy=call?h*v(7):y+r*Math.sin(v(16)*tau)
  g.lineWidth=1+v(call?12:6,.33)*3
  g.beginPath();g.moveTo(x,y);g.lineTo(dx,dy)
  if(call)g.lineTo(dx+Math.sign(dx-x)*w*v(13,.21)*.42,dy)
  g.stroke()
  const dot=(x:number,y:number,i:number)=>{
    if(v(i)===0)return
    g.beginPath();g.arc(x,y,1+v(i+1)*14+2*s.high,0,tau);g.fill()
  }
  dot(x,y,8);dot(dx,dy,10)
}
export function hud(d:Draw,text:string[]){
  const {g,w,h,v,raw,name,t}=d
  g.strokeStyle=g.fillStyle=tint(d)
  if(name==='HUD Prefab'){prefab(d);return}
  if(name==='HUD Grid'){grid(d);return}
  if(name.includes('Graph')){graph(d);return}
  if(name.includes('Meter')){meter(d);return}
  if(name.endsWith('Line')){path(d);return}
  if(name==='HUD Text'){
    const line=Math.round(v(7)*Math.max(0,text.length-1))
    const str=(text[line]??'')+(v(8)>.5?' '+Math.round(v(9)*100):'')
    const count=Math.min(256,str.length)
    const begin=Math.round(v(19)*count),end=Math.round(v(20,1)*count)
    g.translate(w*v(4,.5),h*v(5,.5))
    g.rotate((v(6,.5)-.5)*tau)
    g.textAlign=raw(14)===0?'left':raw(14)===1?'center':'right'
    g.textBaseline=raw(15)===0?'top':raw(15)===1?'middle':'bottom'
    g.font='600 '+Math.max(6,v(12,.32)*h*.22)+'px '+(raw(11)%2?'Menlo,monospace':'system-ui,sans-serif')
    g.globalAlpha*=vizClamp(.96+Math.sin(t*v(22)*8)*v(21)*.24)
    g.fillText(str.slice(begin,end),0,0,Math.max(1,v(16,1)*w))
  }
}
