import { memo, useLayoutEffect, useRef } from 'react'
import { valueAt } from './curve'
import type { Pick } from './catalog'

const colors=['#a0deee','#eb9879','#b4dd81','#dfc670','#d0b1ed','#8edad0','#eba99e']
const cases=['#395467','#414049','#645348','#434a4b','#545272','#485950','#3d4250']
const pi=Math.PI
const hash=(s:string)=>[...s].reduce((n,c)=>(33*n+c.charCodeAt(0))>>>0,0)

function draw(ctx:CanvasRenderingContext2D,item:Pick) {
  const gen=item.group==='Channels'?item.channel:undefined
  const type=gen?.drum?'drums':gen?.granular?'granular':gen?.traveller?'traveller':gen?.slices?'slicer':gen?.voice??item.id
  const tone=hash(type)
  const color=gen?.color??(item.group==='Patterns'?item.pattern.color:colors[tone%colors.length]!)
  const panel=cases[(tone>>>3)%cases.length]!
  const dark='#17222a',line='#ffffff25'
  const rect=(x:number,y:number,w:number,h:number,c:string|CanvasGradient)=>{
    ctx.fillStyle=c
    ctx.fillRect(x,y,w,h)
  }
  const stroke=(x:number,y:number,u:number,v:number,c:string,width=1)=>{
    ctx.beginPath()
    ctx.moveTo(x,y)
    ctx.lineTo(u,v)
    ctx.strokeStyle=c
    ctx.lineWidth=width
    ctx.stroke()
  }
  const dot=(x:number,y:number,r:number,c:string|CanvasGradient)=>{
    ctx.fillStyle=c
    ctx.beginPath()
    ctx.arc(x,y,r,0,pi*2)
    ctx.fill()
  }
  const face=(from:string,to:string,y:number,h:number)=>{
    const g=ctx.createLinearGradient(0,y,0,y+h)
    g.addColorStop(0,from)
    g.addColorStop(1,to)
    return g
  }
  const knob=(x:number,y:number,r:number,i:number)=>{
    const a=((tone+37*i)%117)/117*4.7+.78
    dot(x,y+1,r+1,'#12171b')
    dot(x,y,r,face('#bec7cd','#45525a',y-r,2*r))
    dot(x,y,r-.9,face('#596974','#273238',y-r,2*r))
    stroke(x,y,x-r*Math.sin(a),y+r*Math.cos(a),i%2?color:'#ebf0f1',Math.max(.8,r*.21))
  }
  const knobs=(x:number,y:number,n:number,step:number,r:number)=>{
    for(let i=0;i<n;i++)knob(x+i*step,y,r,Math.round(x+y+i))
  }
  const grid=(x:number,y:number,w:number,h:number)=>{
    rect(x,y,w,h,dark)
    for(let j=1;j<4;j++)rect(x,y+j*h/4,w,.5,line)
    for(let j=1;j<8;j++)rect(x+j*w/8,y,.5,h,line)
  }
  const graph=(x:number,y:number,w:number,h:number,fn:(t:number)=>number,c=color)=>{
    ctx.beginPath()
    for(let i=0;i<=w;i++)ctx.lineTo(x+i,y+h*(.5-.45*fn(i/w)))
    ctx.strokeStyle=c
    ctx.lineWidth=1.4
    ctx.stroke()
  }
  const keyboard=()=>{
    for(let i=0;i<28;i++){
      const x=5+3.2*i
      rect(x,36,2.9,9,face('#a5acad','#f6f7fa',36,9))
      if(i%7!==2&&i%7!==6)rect(x+2,36,2,5.4,'#111820')
    }
  }
  ctx.setTransform(2,0,0,2,0,0)
  rect(0,0,100,48,face(panel,dark,0,70))
  if(item.group==='Patterns') {
    grid(0,0,100,48)
    const audio=item.sample
    if(audio?.peaks?.length){
      const from=audio.sampleStart??0,to=audio.sampleEnd??1
      const peaks=audio.peaks
      for(let x=0;x<100;x++){
        const a=audio.reverse?99-x:x
        const start=(from+(to-from)*a/100)*peaks.length
        const end=start+(to-from)*peaks.length/100
        let v=0
        for(let i=Math.floor(start);i<end;i++)v=Math.max(v,peaks[i]??0)
        const h=Math.max(.35,v*22)
        rect(x,24-h,.9,h*2,color)
      }
      return
    }
    let low=127,high=0
    for(const n of item.pattern.notes){low=Math.min(low,n.pitch);high=Math.max(high,n.pitch)}
    const scale=100/item.pattern.length
    const notes=item.pattern.notes
    const stacked=high===low?new Map([...new Set(notes.map(n=>n.channel))].map((id,i)=>[id,i])):undefined
    const rows=stacked?.size??0
    const stride=Math.max(1,Math.ceil(notes.length/1200))
    for(let i=0;i<notes.length;i+=stride){
      const n=notes[i]!
      const y=rows>1?4+39*(stacked?.get(n.channel)??0)/(rows-1):high===low?22:42-38*(n.pitch-low)/(high-low)
      rect(n.start*scale,y,Math.max(1,n.length*scale-.5),rows>1?3.4:2.4,n.muted?'#79858f':rows>1?item.palette?.get(n.channel)??color:color)
    }
    if(!notes.length&&item.pattern.events?.[0])graph(0,3,100,42,t=>2*valueAt(item.pattern.events![0]!.points,t*item.pattern.length)-1)
    return
  }
  if(item.group==='Automation') {
    grid(0,0,100,48)
    const points=item.lane.points,scale=100/(points.at(-1)?.step||1)
    graph(0,2,100,44,t=>2*valueAt(points,t*100/scale)-1)
    if(points.length<100)for(const p of points)dot(scale*p.step,44-40*p.value,1.7,'white')
    return
  }
  rect(0,0,100,4,'#cad4dc35')
  for(let i=0;i<4;i++)rect(3+i*7,1,5,2,i===0?color:line)
  dot(96,2,1,color)

  if(type==='drums') {
    for(let i=0;i<16;i++) {
      const x=3+(i%4)*14,y=6+Math.floor(i/4)*10
      rect(x,y,13,9,face(['#e99a85','#ddb064','#abcf8e','#87b4cf'][i%4]!,panel,y,10))
    }
    knobs(66,12,3,12,4)
    grid(61,22,35,22)
    graph(61,22,35,22,x=>Math.sin(x*74)*(1-x))
  } else if(type==='sample'||type==='slicer'||type==='traveller'||type==='granular'||type==='font') {
    const peaks=gen?.peaks
    knobs(11,12,4,16,5)
    rect(68,8,27,8,dark)
    for(let i=0;i<5;i++)rect(71+i*4,10,2,i%3+1,color)
    grid(4,21,92,24)
    for(let i=0;i<91;i++) {
      const h=peaks?.[Math.floor(i/91*peaks.length)]??(1-(i%23)/27)*(.55+.45*Math.sin(i*2.4))
      rect(5+i,33-10*h,.78,20*h,color)
      if(type==='slicer'&&i%23===0)rect(5+i,21,.7,24,'#ffc667')
    }
  } else if(type==='osc3') {
    for(let i=0;i<3;i++) {
      const y=12+i*13
      grid(4,y-6,30,12)
      graph(4,y-5,30,10,x=>[Math.sin(x*2*pi),1-2*x,x<.5?-1:1][i]!)
      knobs(43,y,5,12,4.5)
    }
  } else if(type==='gms') {
    for(let i=0;i<3;i++){
      grid(4,6+i*10,21,9)
      graph(4,6+i*10,21,9,x=>[Math.sin(2*pi*x),1-2*x,x<.5?-1:1][i]!)
      knobs(32,10+i*10,3,10,3)
    }
    knobs(8,42,5,10,3.5)
    grid(61,7,35,35)
    stroke(72,7,72,42,color)
    stroke(61,28,96,28,color)
    dot(72,28,2.5,'#fcbe6f')
  } else if(type==='fm'||type==='patcher') {
    for(let i=0;i<36;i++){
      const x=52+(i%6)*7,y=9+Math.floor(i/6)*6.6
      if(type==='fm')knob(x,y,2.4,i)
      else if(i%5===0){stroke(x,y,79,23,color);dot(x,y,3.6,'#92b581')}
    }
    grid(3,6,44,26)
    if(type==='fm')graph(3,6,44,26,x=>Math.sin(8*x+Math.sin(12*x)*3))
    else for(let i=0;i<3;i++){
      stroke(15,18,64,10+i*13,color)
      rect(7,12+i*6,16,4,'#c89568')
    }
    knobs(9,39,3,16,5)
  } else if(type==='ogun'||type==='additive'||type==='flex') {
    grid(3,6,94,24)
    for(let i=0;i<45;i++){
      const h=(Math.cos(i*i+tone)+1.1)*10*(1-i/64)
      rect(5+2*i,29-h,1.25,h,face('#ffdca1',color,15,15))
    }
    knobs(9,38,7,13.5,5)
  } else if(type==='soundgoodizer'||type==='balance'||type==='stereo'||type==='kick') {
    dot(50,25,18,color)
    knob(50,25,15,0)
    knobs(14,25,1,0,8)
    knobs(86,25,1,0,8)
    for(let i=0;i<8;i++)rect(33+i*4.4,45,3,1.7,i%2?color:line)
  } else if(item.group==='Effects'){
    const mode=/eq|lowpass|filter|highpass|philter|fastlp/.test(type)?1:
      /dist|drive|clip|shape|limiter|compressor|blood|multicomp/.test(type)?2:
      /reverb|convolver|delay/.test(type)?3:4
    if(mode===4&&tone%2===0){
      knobs(16,17,4,23,9)
      knobs(11,37,6,15.5,4.5)
    }else{
      grid(3,6,94,25)
      if(mode===3)for(let i=0;i<90;i++){
        const h=(1-i/90)*11*(type.includes('delay')?(i%18<3?1:.02):.65+.35*Math.sin(i*i))
        rect(5+i,18.5-h,.8,2*h,color)
      }
      else if(mode===1){
        const fn=(x:number)=>type==='highpass'?Math.tanh(10*x-3):type==='eq'?.55*Math.sin(9*x)-.25*Math.cos(19*x):.7-1.6/(1+Math.exp(-20*x+12))
        graph(3,6,94,25,fn)
        for(let i=0;i<7;i++)dot(10+13*i,18.5-11.25*fn((7+i*13)/94),1.65,colors[i]!)
      }else if(mode===2){
        stroke(3,31,97,6,'#596773')
        graph(3,6,94,25,x=>Math.tanh((x-.5)*(tone%9+3)))
        rect(91,7,2,21,color)
      }else graph(3,6,94,25,x=>Math.sin(3+(tone%11+5)*x))
      knobs(8,39,8,12,4.5)
    }
  }else{
    grid(4,7,31,23)
    graph(5,7,29,23,x=>type==='saw'?2*((x*2)%1)-1:Math.sin((tone%11+7)*x))
    knobs(42,12,5,12,4)
    knobs(42,26,5,12,4)
    if(item.category==='Drums'||type==='midiout'){
      for(let i=0;i<16;i++)rect(4+i*5.8,36,5,7,i%4?line:color)
    }else keyboard()
  }
}

export const PickerThumb=memo(function PickerThumb({item}:{item:Pick}){
  const canvas=useRef<HTMLCanvasElement>(null)
  useLayoutEffect(()=>{
    const context=canvas.current?.getContext('2d')
    if(context)draw(context,item)
  },[item])
  return <canvas aria-hidden width={200} height={96} ref={canvas}/>
})
