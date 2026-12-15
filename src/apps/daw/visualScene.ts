import { band, color, hash, hueRamp, place, tau, tint, type Draw } from './visualSpectrum'
import { vizClamp } from './visualizer'

const fract=(n:number)=>n-Math.floor(n)
export function backdrop(d:Draw){
  const {g,w,h,name,v,t,signal:s}=d
  if(name==='SolidColor'){
    g.fillStyle=tint(d)
    g.fillRect(0,0,w,h)
    return
  }
  if(name==='FourCornerGradient'){
    const rgb=(i:number,a:number)=>color(v(i),v(i+1),v(i+2)*.68,a)
    const top=g.createLinearGradient(0,0,w,0)
    top.addColorStop(0,rgb(2,1));top.addColorStop(1,rgb(5,1))
    g.fillStyle=top
    g.fillRect(0,0,w,h)
    for(const [idx,x] of [[8,0],[11,w]] as const){
      const grad=g.createRadialGradient(x,h,0,x,h,Math.hypot(w,h)*.77)
      grad.addColorStop(0,rgb(idx,1))
      grad.addColorStop(.48,rgb(idx,.58))
      grad.addColorStop(1,rgb(idx,0))
      g.fillStyle=grad
      g.fillRect(0,0,w,h)
    }
    return
  }
  place(d)
  g.globalCompositeOperation='lighter'
  if(name==='ItsFullOfStars'){
    const central=v(8,.5)
    const distance=Math.hypot(w,h)
    const time=t*(.03+.42*v(7,.4))
    const size=.34+v(4,.32)*1.2+s.peak*v(10,.4)*.6
    const hold=v(9,.1)
    for(let i=0;i<520;i++){
      const z=1-fract(hash(18*i+4)+time*.26)
      const r=(.018+.33*hash(18*i+1)**(1+central*2))*distance/(.22+z)
      const a=tau*hash(18*i+3)+time*.04
      const x=r*Math.cos(a),y=r*Math.sin(a)
      const radius=(.34+hash(i*18+6)*.95)*size/(.42+z)
      if(Math.abs(x)>w||Math.abs(y)>h)continue
      g.fillStyle=tint(d,.14*hash(i*18+11),Math.sin(z*Math.PI)*.8)
      g.beginPath()
      g.arc(x,y,radius,0,tau)
      g.fill()
      if(hold>.12){
        g.strokeStyle=tint(d,0,.15*hold)
        g.lineWidth=radius*.7
        g.beginPath()
        g.moveTo(x,y)
        const skew=1-hold*(1-z)*.11
        g.lineTo(x*skew,y*skew)
        g.stroke()
      }
    }
    return
  }
  const blobs=name==='ColorBlobs'
  if(!blobs)g.globalCompositeOperation='source-over'
  const count=blobs?44:19
  const speed=.055+v(blobs?9:11,.4)*.38
  for(let i=0;i<count;i++){
    const l=t*speed*(.42+hash(i*45+16))+hash(i*45+23)*tau
    const x=w*(.29+hash(i*45+5)*.43)*Math.sin(l)*(blobs?1:.5+v(7,.5))
    const y=h*(.26+hash(i*45+8)*.46)*Math.cos(l*1.76)*(blobs?1:.5+v(8,.5))
    const f=band(s,hash(i*45+1))
    const radius=Math.max(1,(blobs?.016+v(7,.26)*.22:.51)*Math.min(w,h)*
      (.21+hash(37*i+1)*1.4)*(.33+v(4,.5))*(1+f*(blobs?v(8,.74):.52)))
    const glow=g.createRadialGradient(x,y,0,x,y,radius)
    const hue=hash(i*45+21)*(blobs?.54:v(10,.5))+.08*Math.cos(l)
    const a=(blobs?.76:.16+v(9,.25)*.34)*(.39+.6*f)
    glow.addColorStop(0,tint(d,hue,a,.18))
    if(blobs)glow.addColorStop(.52,tint(d,hue,a*.8,.04))
    glow.addColorStop(1,tint(d,hue,0))
    g.fillStyle=glow
    g.fillRect(x-radius,y-radius,radius*2,radius*2)
  }
}

export function particles(d:Draw){
  const {g,w,h,t,v,signal:s,name}=d
  place(d)
  const size=Math.min(w,h)*(.12+v(4,.5)*.52)
  g.globalCompositeOperation='lighter'
  const flow=name==='ReactiveFlow'||name==='ReactiveMob'||name==='fLuids'
  const rings=name==='Rings'||name==='ShimeringCage'
  const tilt=t*(.1+.58*v(9,.2))
  const ct=Math.cos(tilt),st=Math.sin(tilt)
  if(rings){
    const count=Math.round(4+v(11,.54)*23)
    for(let j=0;j<count;j++){
      const u=j/count
      const a=t*(.085+.46*v(8,.3))+u*tau*(.12+v(7,.8))
      const r=size*(.35+.47*u+.21*s.bass*v(10,.6))
      const pitch=a*.8+Math.cos(a)
      g.beginPath()
      for(let i=0;i<=96;i++){
        const f=i/96
        const y=Math.sin(f*tau),x=Math.cos(f*tau)
        const z=x*Math.sin(a)
        const depth=2.4/(2.4+z)
        const k=r*depth*(1+band(s,2*Math.abs(f-.5))*.18)
        g.lineTo(x*Math.cos(a)*k,(y*Math.cos(pitch)+z*Math.sin(pitch))*k)
      }
      g.lineWidth=.75+1.5*s.high
      g.strokeStyle=tint(d,.4*u,.5,.07*Math.sin(a))
      g.stroke()
    }
    return
  }
  const n=flow?680:Math.round(480+1420*v(8,.6))
  const radius=(flow?1.24:.65)+1.38*v(7,.35)
  const spread=flow?.11+.36*v(7,.5):.38
  const turn=t*(flow?.2+v(11,.3):.11+.43*v(9,.55))
  const alpha=g.globalAlpha
  const shade=Array.from({length:32},(_,i)=>tint(d,spread*i/32,.87,(i/32-.5)*.2))
  for(let i=0;i<n;i++){
    const r=i/n
    const freq=band(s,Math.abs(r*2-1))
    const angle=flow?tau*hash(41*i+9)+turn*(1+r):i*2.3999632297+turn
    const y=2*r-1
    const horizontal=Math.sqrt(1-y*y)
    const z=horizontal*Math.sin(angle)
    const x=horizontal*Math.cos(angle)
    const depth=ct*z+st*y
    const perspective=2.8/(2.8+depth)
    const rad=(flow?0.16+1.2*fract(hash(i+12)+t*.22):.87)+
      (.04+.37*v(10,.64))*freq+.05*s.bass
    let px=x*perspective*size*rad,py=(ct*y-st*z)*perspective*size*rad
    if(name==='fLuids'){
      const age=fract(hash(127*i)+t*(.08+v(16,.27)*.38))
      px=size*((v(10,.5)-.5)*2+(hash(i+31)-.5)*v(12,.7)*age+age*.37*Math.sin(8*age+t))
      py=size*((v(11,.5)-.5)*1.8+.72-2*age*(.63+.26*freq+.33*hash(i)))
      px+=size*age*.17*Math.cos(26*age+hash(i)*4+t*1.2+v(8)*4)
    }
    if(name==='ReactiveMob'){
      px+=size*.32*Math.sin(5*r+t)
      py+=size*.41*Math.cos(t*.71+26*r)
    }
    const a=vizClamp(.55-.41*depth+.16*freq)
    g.globalAlpha=alpha*a
    g.fillStyle=shade[Math.floor(31*r)]!
    const point=Math.max(.43,radius*a*perspective*(1+.43*freq))
    g.beginPath()
    g.arc(px,py,point,0,tau)
    g.fill()
  }
  g.globalAlpha=alpha
}

export function electric(d:Draw){
  const {g,w,h,t,v,signal:s,name}=d
  place(d)
  const brain=name==='Digital Brain'
  const time=t*(.42+v(brain?11:7,.44)*3.1)
  const power=vizClamp((s.level-v(8)*.25)*2)
  const width=w*(.47+v(4,.7))
  g.globalCompositeOperation='lighter'
  g.strokeStyle=hueRamp(d,width,.68)
  const a=g.globalAlpha
  for(let j=0;j<(brain?45:14);j++){
    const f=j/(brain?45:14)
    g.beginPath()
    for(let i=0;i<=195;i++){
      const u=i/195
      const amp=band(s,u)
      const drift=Math.sin(9*u+time+f*1.45)+.4*Math.cos(15*u-time*1.41-2*f)
      const wiggle=.22*Math.sin(57*u+time*3+f*4)+.084*Math.sin(103*u-time*2.8-f*3)
      const energy=Math.sin(340*u+time*4.9+5*f)*amp
      const y=(drift+wiggle+energy*power)*Math.sin(u*Math.PI)*.095
      if(brain){
        const angle=u*tau
        const radius=Math.min(w,h)*(.15+.19*f+y)
        g.lineTo(radius*Math.cos(angle),radius*Math.sin(angle))
      }else g.lineTo(width*(u-.5),h*(y+.16*(f-.5)))
    }
    g.lineWidth=.8+1.4*power
    g.globalAlpha=a*(brain?.14:.29)
    g.stroke()
  }
  g.globalAlpha=a
}

export function terrain(d:Draw){
  const {g,w,h,t,v,name,signal:s}=d
  const mountain=name==='GoopFlow'
  const lantern=name==='Lantern'
  const grid=mountain?38:lantern?11:15
  const pitch=lantern?.32:.18+v(8,.27)*1.3
  const cp=Math.cos(pitch),sp=Math.sin(pitch)
  const yaw=t*.087+tau*v(7,.23)
  const cy=Math.cos(yaw),sy=Math.sin(yaw)
  const radius=Math.min(w,h)*(.32+.61*v(4,.7))
  const distance=2.22+v(9,.46)*2.8
  const objects=[]
  for(let j=0;j<grid;j++){
    let last:[number,number]|undefined
    for(let i=0;i<grid;i++){
      const x=2*i/(grid-1)-1,z=2*j/(grid-1)-1
      const a=hash(j*37+i)
      const intensity=band(s,.5+.5*x)
      const y=lantern?Math.sin(t*.37+4*z+23*a)*.58:
        .22*Math.cos(t*1.65+z*3+x*5)+.14*Math.cos(Math.hypot(x,z)*9-t)+intensity*(.26+.46*v(17,.5))
      const dx=cy*x+sy*z,dz=cy*z-sy*x
      const depth=dz*cp+y*sp
      const scale=distance/(distance+depth)
      const px=radius*dx*scale,py=radius*(sp*dz-y*cp)*scale
      if(mountain){
        if(last){
          g.beginPath()
          g.moveTo(w/2+last[0],h/2+last[1])
          g.lineTo(w/2+px,h/2+py)
          g.lineWidth=.9*scale
          g.strokeStyle=tint(d,.3*i/grid,vizClamp(.53-.24*depth))
          g.stroke()
        }
        last=[px,py]
      }else objects.push({px,py,depth,scale,a,intensity})
    }
  }
  if(mountain)return
  if(lantern)g.translate(w/2,h/2)
  else place(d)
  objects.sort((x,y)=>y.depth-x.depth)
  for(const {px,py,depth,scale,a,intensity} of objects){
    const r=radius*scale/grid*(lantern?.18+v(5,.8)*.5:.15+.88*v(10,.46))*(.58+.49*intensity)
    const hue=lantern?.067+.079*a:a>.52?v(11,.26):v(14,.64)
    const sat=lantern?.78:a>.52?v(12,.75):v(15,.85)
    const l=vizClamp(.43-.14*depth+.27*intensity)
    if(a>.54||lantern){
      const light=g.createRadialGradient(px-r*.38,py-r*.45,0,px,py,r)
      light.addColorStop(0,color(hue,sat,l+.38));light.addColorStop(1,color(hue,sat,l*.52))
      g.fillStyle=light
      g.beginPath()
      g.arc(px,py,r,0,tau)
      g.fill()
    }else{
      g.fillStyle=color(hue,sat,l*.65)
      g.fillRect(px-r,py-r,r*2,r*2)
      g.fillStyle=color(hue,sat,l)
      g.fillRect(px-r*.48,py-r,r*1.48,r*2)
      g.fillStyle=color(hue,sat,l+.18)
      g.fillRect(px-r,py-r,2*r,r*.56)
    }
  }
}
