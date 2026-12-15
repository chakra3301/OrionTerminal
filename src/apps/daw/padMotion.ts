import type { PadKind, PadState, PadMapping } from './controllerPad'
import { waveAt } from './fxShapeMath'

export type PadTables=(Float32Array|null)[]
export function padTable(map:PadMapping) {
  const points=map.points.map(({x,y,tension,flags})=>({x,y,tension,shape:flags&255}))
  if(points.length===2&&points[0]!.x===0&&points[0]!.y===0&&points[1]!.x===1&&points[1]!.y===1&&
    !points[1]!.tension&&points[1]!.shape===0)return null
  const table=new Float32Array(8193)
  for(let i=0;i<table.length;i++)table[i]=waveAt(points,i/8192)
  // The source evaluates exponential point coefficients in single
  // precision, then the actual curve in double. A positive residual at
  // the origin starts an immediate axis even though the display shows 0.
  const first=points[0],next=points[1]
  if(first?.x===0&&first.y===0&&next?.shape===0&&next.tension>0&&next.x>0){
    const f=Math.fround
    const depth=f(Math.expm1(f(next.tension)*Math.log1p(1e6)))
    if(depth>1e-7){
      const k=f(Math.log(f(1+depth)))
      const y=(1-Math.expm1(k)*f(1/depth))*next.y
      if(y>1e-9)table[0]=y
    }
  }
  return table
}
export function padTables(p?:PadState):PadTables {
  return p?.kind==='xyzctrl'?p.maps.map(padTable):[]
}

// This function also runs in the audio worklet. XY traverses a linear
// distance per beat. XYZ smooths each axis independently, with up to
// three stages of acceleration. All time constants use the live tempo.
export function padMotion(kind:PadKind,rate:number,tables:PadTables=[]) {
  const xyz=kind==='xyzctrl'
  const axes=xyz?['x','y','z']:['x','y']
  const stages=new Float64Array(9)
  const current=new Float64Array(3)
  const started=new Uint8Array(3)
  const velocity=new Float64Array(2)
  const result=new Float64Array(3)
  const goals=new Float64Array(3)
  const factors=new Float64Array(3)
  const counts=new Uint8Array(3)
  const tensions=new Float64Array(2)
  const mins=new Float64Array(2),widths=new Float64Array(2)
  const clamp=(n:number)=>Math.max(0,Math.min(1,n))
  function map(index:number,v:number) {
    const t=tables[index]
    if(!t)return v
    const at=v*(t.length-1)
    const a=Math.floor(at)
    const n=t[a]!
    return n+((t[a+1]??n)-n)*(at-a)
  }
  let changed=true,step=0,phase=0,increment=0
  function update(values:Record<string,Float32Array>) {
    const value=(key:string)=>values[key]![0]!
    const beat=value('tempo')/120
    const speed=value('speed')
    if(!xyz){
      // A 96th of a beat is the original control interval, including
      // in projects whose score is stored at a higher resolution.
      increment=192*beat/rate
      step=speed>=1?8:.0001*(1+(10**(2048*speed/288)-1)*.0001)
      const acc=value('acc')
      factors[0]=(1001**acc-1)/1000
    }
    const global=16**speed-1
    for(let i=0;i<axes.length;i++){
      const axis=axes[i]!
      const x=clamp(value(axis))
      const target=xyz?map(i*2,x):x
      goals[i]=target
      if(!xyz){
        mins[i]=value(axis+'Min')
        widths[i]=value(axis+'Max')-mins[i]!
        tensions[i]=value(axis+'Tension')
      }else{
        const slow=9**value(axis+'Speed')-1
        const acc=4*value(axis+'Acc')
        const n=Math.min(3,Math.ceil(acc))
        counts[i]=n
        const scale=acc>3?Math.sqrt(acc):n/Math.sqrt(acc||1)
        const cutoff=70.56*scale*beat/(global*slow)
        factors[i]=!n||!slow||!global?1:-Math.expm1(-cutoff/rate)
      }
      if(changed) {
        current[i]=target
        stages.fill(target,3*i,3*i+3)
      }
    }
    changed=false
  }
  function frame(){
    const ticks=xyz?0:Math.floor(phase+=increment)
    phase-=ticks
    for(let i=0;i<axes.length;i++){
      const target=goals[i]!
      if(!xyz){
        const a=factors[0]!
        let x=current[i]!
        for(let n=0;n<ticks;n++){
          const d=target-x
          const distance=Math.abs(d)
          const v=velocity[i]!+(Math.sign(d)*step-velocity[i]!)*a
          // Ease the last tenth of travel when acceleration is enabled.
          const ease=a>=1?1:1-(1-.4*a**3)*Math.max(0,1-distance*10)**2.3
          const dx=velocity[i]=Math.max(-distance,Math.min(distance,v*ease))
          x=clamp(x+dx)
        }
        current[i]=x
        const t=tensions[i]!
        const scale=.1*(1001**Math.abs(t)-1)
        const mapped=scale<1e-6?x:t<0?((1+scale)**x-1)/scale:1-((1+scale)**(1-x)-1)/scale
        result[i]=clamp(mins[i]!+widths[i]!*mapped)
      }else{
        let x=target
        const a=factors[i]!
        for(let k=i*3,end=k+counts[i]!;k<end;k++) {
          const v=stages[k]!
          x=stages[k]=v+a*(x-v)
        }
        if(!counts[i])stages.fill(target,i*3,i*3+3)
        current[i]=x
        const output=clamp(map(i*2+1,x))
        // In immediate mode a zero coordinate does not replace the
        // destination until this output moves for the first time.
        if(a!==1||output!==0)started[i]=1
        result[i]=started[i]?output:-1
      }
    }
    return result
  }
  return {update,frame,setMaps(next:PadTables){tables=next},current}
}
