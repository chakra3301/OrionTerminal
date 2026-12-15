import { band, hash, hueRamp, place, tau, tint, type Draw } from './visualSpectrum'
export function audioTrace(d:Draw){
  const {g,w,h,t,name,v,signal:s}=d
  const size=Math.min(w,h)
  const alpha=g.globalAlpha
  const spline=name==='SplinePeaks'
  const width=(.14+.83*v(spline?6:4,.8))*w
  g.lineCap='round'
  g.lineJoin='round'
  g.strokeStyle=g.fillStyle=hueRamp(d,width)
  if(name==='Stack Trace'){
    const n=6+Math.floor(v(4)*34)
    g.translate(w/2,h/2)
    for(let j=0;j<n;j++){
      const y=(j/n-.5)*h*.83
      const threshold=v(7)*.4,offset=Math.sin(t*.82+j*.31)
      const motion=(hash(j+Math.floor(t*5))-.5)*v(6)*s.peak*.13
      g.beginPath()
      for(let i=0;i<100;i++){
        const f=i/99
        const q=(f+.5*v(5)+.07*offset+1)%1
        const r=Math.max(0,band(s,q)-threshold)
        g.lineTo((f-.5+motion)*w*.76,y-r*h*.13)
      }
      g.globalAlpha=alpha*(.45+.45*Math.sin(j/n*Math.PI))
      g.lineWidth=1.3
      g.stroke()
    }
    return
  }
  if(spline){
    g.translate(w*v(5,.5),h*v(4,.5))
    g.lineWidth=2
    g.beginPath()
    g.moveTo(-width/2,0)
    let px=-width/2,py=0
    for(let i=0;i<=44;i++){
      const f=i/44
      const x=width*(f-.5),y=-size*.36*band(s,f)
      g.quadraticCurveTo(px,py,(px+x)/2,(py+y)/2)
      px=x;py=y
    }
    g.lineTo(width/2,0)
    g.stroke()
    g.globalAlpha*=.25
    g.fill()
    return
  }
  place(d)
  if(name==='VectorScope'){
    const r=size*(.1+.42*v(4,.6))
    g.strokeStyle=tint(d,0,.3)
    g.beginPath()
    g.arc(0,0,r,0,tau)
    g.moveTo(-r,0);g.lineTo(r,0);g.moveTo(0,-r);g.lineTo(0,r)
    g.stroke()
    g.strokeStyle=tint(d)
    g.lineWidth=.55+v(8,.5)*2.4
    const scale=r*(.45+v(7,.53)*2.4)
    g.beginPath()
    for(let i=0;i<s.wave.length;i++)g.lineTo(s.side[i]!*scale,-s.wave[i]!*scale)
    g.stroke()
    return
  }
  if(name==='StereoWaveForm'){
    for(let i=0;i<2;i++){
      const sign=i===1?1:-1
      g.beginPath()
      g.lineWidth=.72+v(8,.3)*3
      g.strokeStyle=tint(d,i*v(10,.25))
      const offset=h*v(9,.44)*.33*sign
      for(let j=0;j<s.wave.length;j++){
        const y=s.wave[j]!-sign*s.side[j]!
        g.lineTo((j/511-.5)*width,offset-y*size*v(7,.5)*.44)
      }
      g.stroke()
    }
    return
  }
  const bars=12+Math.round(148*v(7,.5)),dx=width/bars
  const stripes=name==='Stripe Peeks'
  if(stripes)g.transform(1,0,v(8,.5)-.5,1,0,0)
  for(let i=0;i<bars;i++){
    const x=(i/bars-.5)*width,n=band(s,i/(bars-1))
    const power=n*size*.36
    g.fillStyle=tint(d,i/bars*.26)
    if(stripes){
      const count=Math.round(power/6)
      for(let j=0;j<count;j++)g.fillRect(x,-j*6,dx*.72,4)
    }else{
      g.globalAlpha=alpha*.45
      g.fillRect(x,-power,dx*v(8,.6),power)
      g.globalAlpha=alpha
      g.fillRect(x,-power-5,dx*.83,3)
    }
  }
}
