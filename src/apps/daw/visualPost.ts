import { tint, tau, hash, type Draw } from './visualSpectrum'

export const blendModes:GlobalCompositeOperation[]=[
  'source-over','lighter','multiply','screen','overlay','darken','lighten','color-dodge','color-burn',
  'hard-light','soft-light','difference','exclusion','screen','hue','saturation','color','luminosity',
]
export function copySurface(surface:HTMLCanvasElement,source:HTMLCanvasElement,width=source.width,height=source.height){
  if(surface.width!==width||surface.height!==height){
    surface.width=width
    surface.height=height
  }
  const ctx=surface.getContext('2d')!
  ctx.clearRect(0,0,width,height)
  ctx.drawImage(source,0,0,width,height)
  return ctx
}

function ascii(d:Draw,scratch:HTMLCanvasElement){
  const {g,w,h,v}=d
  const cell=4+Math.round(v(1,.3)*24),columns=Math.ceil(w/cell),rows=Math.ceil(h/(cell*1.6))
  const ctx=copySurface(scratch,g.canvas,columns,rows)
  const data=ctx.getImageData(0,0,columns,rows).data
  const glyphs=' .:+!i/XL$M#@'
  const mono=v(0)>.5
  const invert=v(2)>.5
  if(v(3)<.5){g.fillStyle=invert?'#eee':'#040509';g.fillRect(0,0,w,h)}
  g.font='bold '+(cell*1.6)+'px monospace'
  g.textBaseline='top'
  g.fillStyle=invert?'#040509':'#ddd'
  for(let y=0,n=0;y<rows;y++)for(let x=0;x<columns;x++,n+=4){
    const r=data[n]!,green=data[n+1]!,b=data[n+2]!
    const l=(r*.3+green*.59+b*.11)/255
    const j=Math.min(glyphs.length-1,Math.floor((invert?1-l:l)*glyphs.length))
    if(!j)continue
    if(!mono)g.fillStyle='rgb('+r+','+green+','+b+')'
    g.fillText(glyphs[j]!,x*cell,y*cell*1.6)
  }
}

// Spatial effects do not depend on the frame that happened to be drawn
// last. This keeps a paused view, a seek and the exported frame identical.
export function postProcess(d:Draw,scratch:HTMLCanvasElement){
  const {g,w,h,v,signal:s,name,t}=d
  const original=g.globalAlpha
  if(name==='Ascii'){ascii(d,scratch);return}
  if(name==='Vignette'){
    const r=.5*Math.hypot(w,h)
    const inner=r*Math.min(v(4,.76),v(5,.25)),outer=r*Math.max(v(4,.76),v(5,.25))
    const shade=g.createRadialGradient(w/2,h/2,inner,w/2,h/2,outer+.1)
    shade.addColorStop(0,'transparent')
    shade.addColorStop(1,tint(d))
    g.fillStyle=shade
    g.fillRect(0,0,w,h)
    return
  }
  if(name==='Youlean Color Correction'){
    const width=Math.min(1280,g.canvas.width),height=Math.round(width*h/w)
    const ctx=copySurface(scratch,g.canvas,width,height)
    const frame=ctx.getImageData(0,0,width,height),p=frame.data
    const angle=(v(3,.5)-.5)*tau,cos=Math.cos(angle),sin=Math.sin(angle)
    const gamma=2**(1-2*v(1,.5))
    const gain=2*v(5,.5),sat=v(4,.5)*2,contrast=2**(4*v(2,.5)-2)
    const curve=new Float32Array(256)
    for(let i=0;i<256;i++){
      const light=Math.max(0,(i/255-.5)*contrast+v(0,.5))
      curve[i]=255*gain*light**gamma
    }
    for(let i=0;i<p.length;i+=4){
      const r=curve[p[i]!]!,b=curve[p[i+2]!]!,green=curve[p[i+1]!]!
      const y=.299*r+.587*green+.114*b
      const u=(b-y)*.565,vv=(r-y)*.713
      const x=sat*(u*cos-vv*sin),z=sat*(vv*cos+u*sin)
      p[i]=y+1.403*z
      p[i+1]=y-.344*x-.714*z
      p[i+2]=y+1.77*x
    }
    ctx.putImageData(frame,0,0)
    g.clearRect(0,0,w,h)
    g.drawImage(scratch,0,0,w,h)
    return
  }
  if(name==='Youlean Motion Blur'){
    copySurface(scratch,g.canvas)
    const size=v(0)*(.1+v(1)*.9)*w*.08,a=v(3)*tau
    g.globalAlpha*=.18
    for(let i=-5;i<=5;i++)if(i){
      const n=i*size/5
      g.drawImage(scratch,n*Math.cos(a),n*Math.sin(a),w,h)
    }
    return
  }
  if(name==='ScanLines'){
    g.fillStyle='#080a0c'
    const width=2+Math.round(v(2)*9),height=2+Math.round(v(3)*9)
    g.globalAlpha=original*v(0)
    if(v(0))for(let x=0;x<w;x+=width)g.fillRect(x,0,width*.4,h)
    g.globalAlpha=original*v(1)
    if(v(1))for(let y=0;y<h;y+=height)g.fillRect(0,y,w,height*.4)
    const shade=g.createRadialGradient(w/2,h/2,h*.12,w/2,h/2,Math.hypot(w,h)*.55)
    shade.addColorStop(0,'transparent')
    shade.addColorStop(1,'#010309')
    g.globalAlpha=original*v(4)
    g.fillStyle=shade
    g.fillRect(0,0,w,h)
    return
  }
  if(name==='ColorCyclePalette'){
    g.globalCompositeOperation=v(0)>.5?'hue':'color'
    g.globalAlpha*=1-v(5,.18)
    const ramp=g.createLinearGradient(0,h,w,0)
    for(let j=0;j<=5;j++)ramp.addColorStop(j/5,'hsl('+360*(v(6)+t*v(8)*.2+v(1)*j*.32)+','+(v(7)*100)+'%,54%)')
    g.fillStyle=ramp
    g.fillRect(0,0,w,h)
    return
  }
  if(name==='AudioShake'){
    const amount=(.18+s.bass*.7+s.level*.65)*v(0)*.1
    if(amount<.00001)return
    copySurface(scratch,g.canvas)
    const speed=10+v(5,.66)*34
    const phase=Math.floor(t*speed)
    g.globalAlpha*=1-v(1)
    g.translate(w*(.5+amount*(hash(phase)-.5)*2*v(3,.5)),h*(.5+amount*(hash(phase+717)-.5)*2*v(4,.5)))
    const z=1+amount*1.55
    g.scale(z,z)
    if(v(2)>.6)g.rotate(Math.sin(t*speed)*amount*.28)
    g.drawImage(scratch,-w/2,-h/2,w,h)
    return
  }
  if(name==='RGB Shift'){
    if(!v(0))return
    const scale=Math.min(1,1280/g.canvas.width)
    const width=Math.round(g.canvas.width*scale),height=Math.round(g.canvas.height*scale)
    const ctx=copySurface(scratch,g.canvas,width,height)
    const pixels=ctx.getImageData(0,0,width,height)
    const a=v(1)*tau,n=v(0)*width*.032*(.45+s.bass)
    const dx=Math.round(Math.cos(a)*n),dy=Math.round(Math.sin(a)*n)
    const colors=pixels.data
    const src=colors.slice()
    for(let y=0,i=0;y<height;y++){
      const r=Math.max(0,Math.min(height-1,y-dy))*width*4
      const b=Math.max(0,Math.min(height-1,y+dy))*width*4
      for(let x=0;x<width;x++,i+=4){
        colors[i]=src[r+Math.max(0,Math.min(width-1,x-dx))*4]!
        colors[i+2]=src[b+Math.max(0,Math.min(width-1,x+dx))*4+2]!
      }
    }
    ctx.putImageData(pixels,0,0)
    g.globalAlpha*=1-v(2)
    g.drawImage(scratch,0,0,w,h)
    return
  }
  const blur=name==='FrameBlur'||name==='Youlean Blur'
  const spread=name==='FrameBlur'?v(4,.4):name==='Youlean Blur'?v(0)*(.28+.72*v(1)):name==='Blooming'?v(6,.35):v(2,.5)
  const width=Math.max(12,Math.round(470/(1+spread*9)))
  const height=Math.max(12,Math.round(width*h/w))
  const context=copySurface(scratch,g.canvas,width,height)
  if(!blur){
    if(name==='Blooming'&&v(4)){
      context.save()
      context.globalCompositeOperation='source-atop'
      context.globalAlpha=.45*v(4)
      context.fillStyle=tint(d)
      context.fillRect(0,0,width,height)
      context.restore()
    }
    g.globalCompositeOperation='screen'
    g.globalAlpha*=name==='Blooming'?v(7,.6)*(.8+v(8)*s.high*.2):v(0,.48)*v(4,.9)
  }else if(name==='Youlean Blur')g.globalAlpha*=Math.min(1,v(0)*4)
  else if(v(1)>.5)g.globalCompositeOperation='lighter'
  else if(v(2)>.5)g.globalCompositeOperation='difference'
  else if(v(3)>.5)g.globalCompositeOperation='multiply'
  g.imageSmoothingEnabled=true
  g.imageSmoothingQuality='high'
  const n=blur?1:Math.ceil(1+3*v(5,.35))
  g.globalAlpha/=Math.sqrt(n)
  for(let i=0;i<n;i++){
    const pad=spread*i*5
    g.drawImage(scratch,-pad,-pad,w+pad*2,h+pad*2)
  }
}
