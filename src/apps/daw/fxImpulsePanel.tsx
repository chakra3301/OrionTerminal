import { useEffect,useRef } from 'react'
import { stereoFrame } from './waveFft'
import { clamp, type Effect } from './model'
import { impulseFrames, storeImpulse } from './fxImpulse'
import { irHz, type rawResponse } from './fxImpulseDsp'
import './fxImpulse.css'

type Pair=ReturnType<typeof rawResponse>
export function impulsePeak(pair:Pair,reverse:boolean){
  let index=0,peak=0
  for(const values of pair)for(let i=0;i<values.length;i++){
    const n=Math.abs(values[i]!)
    if(n<=peak)continue
    peak=n
    index=i
  }
  return {index:reverse?pair[0].length-1-index:index,peak}
}

// The display reads the source IR. The envelope on top is deliberately
// independent of the image, so moving points never recalculates a spectrum.
function spectrum(ctx:CanvasRenderingContext2D,pair:Pair,reverse:boolean,scale:number){
  const width=ctx.canvas.width,height=ctx.canvas.height,size=2048
  const fft=stereoFrame(size),wave={left:pair[0],right:pair[1],rate:44100}
  const out=ctx.createImageData(width,height),power=new Float32Array(width*height)
  const bins=Float32Array.from({length:width},(_,k)=>irHz(k/(width-1))*size*scale/44100)
  const frames=wave.left.length
  let peak=0
  for(let row=0;row<height;row++){
    const start=Math.round((reverse?row:height-1-row)*(frames-1)/(height-1))
    const p=fft.analyze(wave,start)
    for(let x=0;x<width;x++){
      const t=bins[x]!,a=Math.floor(t)
      if(a>=p.length)break
      const b=Math.min(a+1,p.length-1)
      let v=p[a]!+(t-a)*(p[b]! - p[a]!)
      for(let j=b;j<(bins[x+1]??t)&&j<p.length;j++)v=Math.max(v,p[j]!)
      peak=Math.max(peak,v)
      power[row*width+x]=v
    }
  }
  for(let i=0;i<power.length;i++){
    const t=clamp(1+Math.log10((power[i]!+1e-18)/(peak+1e-16))/6,0,1)
    out.data[i*4]=33+179*t**3
    out.data[i*4+1]=92+67*t
    out.data[i*4+2]=154+65*t-136*t**2
    out.data[i*4+3]=Math.round(123*t)
  }
  ctx.putImageData(out,0,0)
}

function trace(ctx:CanvasRenderingContext2D,pair:Pair,peak:number,reverse:boolean){
  const width=ctx.canvas.width,height=ctx.canvas.height
  for(const [ch,values] of pair.entries()){
    const stride=values.length/width
    const middle=(ch+.5)*height*.5
    ctx.fillStyle='#bbd4e33b'
    ctx.fillRect(0,middle,width,1)
    ctx.fillStyle=ch?'#83b9e4':'#91dfc1'
    for(let x=0;x<width;x++){
      let lo=0,hi=0
      const end=Math.min(values.length,(x+1)*stride)
      for(let i=Math.floor(x*stride);i<end;i++){
        lo=Math.min(lo,values[i]!)
        hi=Math.max(hi,values[i]!)
      }
      const scale=height*.24/Math.max(1e-9,peak)
      ctx.fillRect(reverse?width-1-x:x,middle-hi*scale,1,(hi-lo)*scale)
    }
  }
}

export function ImpulseGraph({pair,peak,reverse,duration,scale,pdc,view}:{
  pair:Pair;peak:number;reverse:boolean;duration:number;scale:number;pdc:number;view:string
}){
  const ref=useRef<HTMLCanvasElement>(null),eq=view==='irEqualizer'
  const original=view==='response'
  useEffect(()=>{
    const canvas=ref.current,ctx=canvas?.getContext('2d')
    if(!canvas||!ctx)return
    ctx.clearRect(0,0,canvas.width,canvas.height)
    if(eq)spectrum(ctx,pair,reverse,scale)
    else trace(ctx,pair,peak,reverse)
  },[pair,peak,eq,reverse,scale])
  return <div className="dw-ir-graph" data-source={original} aria-hidden="true">
    <canvas ref={ref} width={eq?576:1024} height={eq?152:282}/>
    {Array.from({length:9},(_,k)=>{
      const f=Math.round(irHz(k/8))
      const value=eq?f>1000?+(f/1000).toFixed(1)+'k':f+' Hz':
        duration<=.5?+(1000*k*duration/8).toFixed(1)+' ms':+(k*duration/8).toFixed(3)+' s'
      return <span key={k} style={{left:12.5*k+'%'}}>{value}</span>
    })}
    {original&&<><b>L</b><b>R</b>
      {pdc>0&&pdc<=duration*44100&&<i style={{left:100*pdc/(duration*44100)+'%'}}>PDC</i>}
    </>}
  </div>
}

export function ImpulseAlignment({fx,pdc,peak,patch,edit}:{
  fx:Effect;pdc:number;peak:number;patch:(v:Partial<Effect>)=>void;edit:()=>void
}){
  const align=(value:number)=>patch({params:{...fx.params,irPdc:clamp(Math.round(value),0,impulseFrames)}})
  const phase=(frames:number)=>{
    const data=new Float32Array(frames*2)
    data[frames]=1
    patch({
      impulse:storeImpulse('Linear phase '+frames+'.wav',data,data),impulsePath:undefined,
      maps:fx.maps?.irEqualizer?{irEqualizer:fx.maps.irEqualizer}:undefined,mix:1,
      params:{irPeak:1,irNorm:1,irFlat:1,irPdc:frames,irDry:0,irWet:1,pre:0},
    })
    edit()
  }
  return <div className="dw-ir-align">
    <select aria-label="Generate linear phase impulse" title="Replace the impulse with a centered pulse for linear-phase EQ"
      value="" onChange={e=>{const n=Number(e.target.value);if(n)phase(n)}}>
      <option value="" disabled>Linear phase…</option>
      <option value="512">Short · 512 samples</option>
      <option value="8192">Long · 8192 samples</option>
    </select>
    <label title="Plugin delay compensation in samples at 44.1 kHz">
      PDC
      <input aria-label="Impulse latency in samples" type="number" min={0} max={impulseFrames} step={1}
        defaultValue={pdc} key={pdc}
        onBlur={e=>{
          const n=e.target.valueAsNumber
          if(Number.isFinite(n)&&Math.round(n)!==pdc)align(n)
          else e.target.value=String(pdc)
        }}
        onKeyDown={e=>{
          e.stopPropagation()
          if(e.key==='Escape')e.currentTarget.value=String(pdc)
          if(e.key==='Enter'||e.key==='Escape')e.currentTarget.blur()
        }}/>
    </label>
    <button type="button" className="dw-studio-action"
      title={pdc?'Clear delay compensation':'Align the mixer to the largest impulse peak'}
      disabled={!pdc&&(!peak||!!fx.impulsePath)}
      onClick={()=>align(pdc?0:peak)}>{pdc?'Clear':'Align peak'}</button>
  </div>
}
