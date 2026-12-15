import { hash, tau, tint, type Draw } from './visualSpectrum'
import { copySurface } from './visualPost'

type Cache={source:HTMLCanvasElement;prior:HTMLCanvasElement;last:number}
export class VisualFeedback{
  private items=new Map<number,Cache>()
  draw(id:number,d:Draw){
    const {g,w,h,name,t,v,signal:s}=d
    const width=Math.min(640,g.canvas.width)
    const height=Math.round(width*h/w)
    let item=this.items.get(id)
    if(!item){
      if(this.items.size>=8){
        const key=this.items.keys().next().value!
        this.items.get(key)!.source.width=this.items.get(key)!.prior.width=0
        this.items.delete(key)
      }
      item={source:document.createElement('canvas'),prior:document.createElement('canvas'),last:-100}
      this.items.set(id,item)
    }
    const {source,prior}=item
    const dt=t-item.last
    if(dt<0||dt>.2||prior.width!==width||prior.height!==height){
      prior.width=width
      prior.height=height
    }
    const current=copySurface(source,g.canvas,width,height)
    if(dt>0&&dt<=.2){
      current.save()
      current.globalAlpha=Math.pow(.26+.69*v(4,.62),dt*30)
      current.translate(width/2,height/2)
      current.rotate(dt*(v(5,.5)-.5)*.39)
      const scale=1+dt*.46*(v(6,.65)-.1)
      current.scale(scale,scale)
      current.drawImage(prior,-width/2,-height/2)
      current.restore()
    }
    const alpha=g.globalAlpha
    g.translate(w/2,h/2)
    if(name==='70sKaleido'){
      const n=Math.max(4,2*Math.round(2+v(4)*9)),r=Math.hypot(w,h)
      for(let i=0;i<n;i++){
        g.save()
        g.rotate(tau*i/n)
        g.beginPath()
        g.moveTo(0,0);g.lineTo(r,0);g.arc(0,0,r,0,tau/n+.003)
        g.closePath();g.clip()
        if(i%2){g.rotate(tau/n);g.scale(1,-1)}
        g.rotate(t*(v(5,.5)-.28)*.36)
        g.drawImage(source,-w*.69,-h*.69,w*1.38,h*1.38)
        g.restore()
      }
    }else if(name==='SphericalProjection'){
      const r=Math.min(w,h)*(.18+v(4,.5)*.39)
      g.translate(w*(v(5,.5)-.5),h*(v(6,.5)-.5))
      g.rotate(tau*(v(9,.5)-.5))
      g.beginPath();g.arc(0,0,r,0,tau);g.clip()
      for(let y=-r;y<r;y+=2){
        const f=y/r
        const z=Math.sqrt(Math.max(0,1-f*f))
        g.drawImage(source,0,height*(.5+Math.asin(f)/Math.PI),width,3,-r*z,y,2*r*z,2.2)
      }
    }else if(name.startsWith('WormHole')){
      const dark=name.endsWith('Darkn')
      const n=4+Math.round(12*v(5,.45)),rotation=v(dark?8:7,.5)
      const speed=v(dark?9:8,.5)
      const drift=(t*speed*.52)%1
      g.translate(w*(v(dark?11:10,.5)-.5),h*(v(dark?10:9,.5)-.5))
      for(let i=0;i<n;i++){
        const f=(i+drift)/n
        const r=(1-f)*Math.hypot(w,h)*.52
        g.save()
        g.beginPath();g.arc(0,0,r,0,tau);g.clip()
        g.rotate((rotation-.45)*i+speed*t*.13)
        g.globalAlpha=alpha*(dark?.36:.66)
        const z=r*(1+v(6,.32))
        g.drawImage(source,-z,-z,z*2,z*2)
        g.globalAlpha=alpha
        g.fillStyle=dark?'rgba(0,0,0,.3)':tint(d,f*.21,.07)
        g.fillRect(-r,-r,2*r,2*r)
        g.restore()
      }
    }else if(name==='BoxedIn'){
      for(let i=0;i<8;i++){
        g.rotate((v(5+i%2,.48)-.5)*.34+Math.sin(t*.6)*.025)
        const scale=.74+.19*v(7,.5)
        g.scale(scale,scale)
        g.globalAlpha=alpha*(1-i/12)
        g.drawImage(source,-w/2,-h/2,w,h)
      }
    }else if(name==='WarpBack'){
      const n=87,bend=v(6,.4)*w*.14
      for(let i=0;i<n;i++){
        const k=i/n
        const x=bend*Math.sin(k*11+t*2)*(1+Math.cos(k*5-t)*.4)
        g.drawImage(source,0,k*height,width,height/n+1,-w/2+x,(k-.5)*h,w,h/n+1)
      }
    }else{
      const speed=v(5,.6)-.5
      g.rotate(speed*.11)
      const zoom=1+.34*speed+.024*s.peak
      g.scale(zoom,zoom)
      g.globalAlpha=alpha*v(4,.67)
      g.drawImage(source,-w/2,-h/2,w,h)
    }
    if(dt!==0){
      copySurface(prior,g.canvas,width,height)
      item.last=t
    }
  }
  destroy(){
    for(const entry of this.items.values())entry.source.width=entry.prior.width=0
    this.items.clear()
  }
}

export function feedbackPost(d:Draw,scratch:HTMLCanvasElement){
  const {g,w,h,t,v,name,signal:s}=d
  if(name==='Projection'||name==='Youlean Handheld'){
    copySurface(scratch,g.canvas)
    if(name==='Projection'){
      g.clearRect(0,0,w,h)
      const n=120
      const line=(k:number,y:number)=>v(k,k%4===2?1:0)*(1-y)+v(k+4,k%4===2?1:0)*y
      for(let i=0;i<n;i++){
        const u=i/n
        const left=line(0,u)*w,right=line(2,u)*w
        const top=((1-u)*v(1)+v(5,1)*u)*h,end=((1-u)*v(3)+v(7,1)*u)*h
        const dy=h*((v(5,1)-v(1))+(v(7,1)-v(3)))*.5/n
        g.save();g.transform(right-left,end-top,0,dy+1,left,top)
        g.drawImage(scratch,0,u*scratch.height,scratch.width,scratch.height/n,0,0,1,1)
        g.restore()
      }
    }else{
      const phase=t*(.4+v(1)*2.3)
      const a=phase*4
      const n=v(0)*(.6+.4*s.bass)
      g.translate(w*(.5+.06*n*Math.sin(a*.87)),h*(.5+.07*n*Math.sin(a*1.02)))
      g.rotate(Math.cos(phase)*v(2,.35)*.1)
      const z=1+n*.13+v(3,.1)*.15
      g.drawImage(scratch,-w*z/2,-h*z/2,w*z,h*z)
    }
    return
  }
  if(name==='Youlean Pixelate'){
    const cells=4+Math.round(286*(1-v(0))**3)
    copySurface(scratch,g.canvas,cells,Math.max(1,Math.round(cells*h/w)))
    g.imageSmoothingEnabled=false
    g.globalAlpha*=v(3,1)
    g.drawImage(scratch,0,0,w,h)
    return
  }
  if(name==='TransitionEffects'){
    const stop=v(0)
    if(!stop)return
    const bands=1+Math.round(v(8)*32)
    g.fillStyle='black'
    g.globalAlpha*=stop
    for(let j=0;j<bands;j++){
      const x=w*(j/bands),a=stop*(1+v(6)*hash(j))
      g.fillRect(x,0,w/bands+1,h*Math.min(1,a))
    }
    return
  }
  if(name==='Edge Detect'){
    const width=Math.min(848,g.canvas.width),height=Math.round(width*h/w)
    const ctx=copySurface(scratch,g.canvas,width,height)
    const image=ctx.getImageData(0,0,width,height),p=image.data
    const l=new Float32Array(width*height)
    for(let i=0;i<l.length;i++)l[i]=p[4*i]!*.299+p[4*i+1]!*.587+p[4*i+2]!*.114
    const level=255*v(0,.12)**2,amp=1+v(1,.5)*5,mix=v(3,.1)
    for(let i=width+1;i<l.length-width-1;i++){
      const x=l[i-1]!-l[i+1]!,y=l[i-width]!-l[i+width]!
      const n=Math.min(255,Math.max(0,Math.hypot(x,y)-level)*amp)
      const color=(v(2)>.5?255-n:n)*(1-mix)
      for(let j=0;j<3;j++)p[4*i+j]=p[4*i+j]!*mix+color
    }
    ctx.putImageData(image,0,0)
    g.drawImage(scratch,0,0,w,h)
    return
  }
  const cloud=name.startsWith('Point Cloud')
  const nx=cloud?(name.endsWith('High')?110:name.endsWith('Low')?42:76):Math.round(18+112*v(0))
  const ny=Math.max(5,Math.round(nx*h/w))
  const ctx=copySurface(scratch,g.canvas,nx,ny),data=ctx.getImageData(0,0,nx,ny).data
  if(v(cloud?15:7)<.5){g.fillStyle='#030509';g.fillRect(0,0,w,h)}
  const roll=(v(6,.5)-.5)*tau,tilt=(v(7,.5)-.5)*tau
  const scaleX=cloud?v(1,.5)*2:1,scaleY=cloud?v(2,.5)*2:1
  if(cloud)g.translate(w*v(3,.5),h*v(4,.5))
  const a=Math.cos(roll),b=Math.sin(roll),c=Math.cos(tilt),d1=Math.sin(tilt)
  for(let y=0,i=0;y<ny;y++)for(let x=0;x<nx;x++,i+=4){
    const r=data[i]!,green=data[i+1]!,blue=data[i+2]!
    const bright=(r+green+blue)/765
    if(bright<.025||data[i+3]!<8)continue
    g.fillStyle='rgb('+r+','+green+','+blue+')'
    const xx=(x+.5)*w/nx,yy=(y+.5)*h/ny
    if(cloud){
      const dx=(xx-w/2)*scaleX,dy=(yy-h/2)*scaleY,dz=(bright-.3)*h*v(9,.55)
      const wx=dx*a+dz*b,wy=dy*c-(dz*a-dx*b)*d1
      const r=(.22+v(8,.3)*w/nx)*(.63+s.level*.4)
      g.fillRect(wx-r,wy-r,r*2,r*2)
    }else{
      const radius=w/nx*.47*Math.min(1,bright*(1.2+v(2)))
      g.beginPath();g.arc(xx,yy,radius,0,tau);g.fill()
    }
  }
}
