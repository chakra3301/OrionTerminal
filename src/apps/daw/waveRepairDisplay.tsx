import { useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { drag } from './controls'
import { clamp } from './model'
import type { Wave } from './waveData'
import { bands, type Noise } from './waveRepairDsp'
import { stereoFrame } from './waveFft'

const label=(hz:number)=>hz>=1000?hz/1000+'k':String(hz)
const xAt=(hz:number,rate:number)=>Math.log1p(hz/60)/Math.log1p(rate/120)
const yAt=(db:number)=>db>=0?.5-db/24:.5-db/48
const level=(y:number)=>clamp(Math.round((.5-y)*(y<.5?48:96))*.5,-24,12)
function paint(node:HTMLCanvasElement,wave:Wave) {
  const w=node.width=700,h=node.height=170
  const ctx=node.getContext('2d')!
  const pixels=ctx.createImageData(w,h)
  const fft=stereoFrame(2048)
  const bins=Float32Array.from({length:w},(_,i)=>60*Math.expm1(i/(w-1)*Math.log1p(wave.rate/120))*2048/wave.rate)
  for(let y=0;y<h;y++) {
    const power=fft.analyze(wave,Math.floor(y/h*wave.left.length))
    for(let x=0;x<w;x++) {
      const k=bins[x]!,left=Math.floor(k),right=Math.min(1024,left+1)
      let value=power[left]!+(power[right]!-power[left]!)*(k-left)
      for(let i=right;i<(bins[x+1]??k);i++)value=Math.max(value,power[i]!)
      const intensity=clamp(1+Math.log10(value+1e-12)/9,0,1)
      const i=4*(y*w+x)
      pixels.data[i]=14+225*intensity**1.7
      pixels.data[i+1]=24+120*intensity**2
      pixels.data[i+2]=35+65*Math.sin(intensity*2.8)
      pixels.data[i+3]=255
    }
  }
  ctx.putImageData(pixels,0,0)
}

export function RepairDisplay({wave,noise,eq,set,cursor}:{
  wave:Wave;noise:Noise;eq:number[];set:(eq:number[],continueDrag?:boolean)=>void;cursor:RefObject<HTMLElement|null>
}) {
  const ref=useRef<HTMLCanvasElement>(null)
  const [focus,mark]=useState<number>()
  useLayoutEffect(()=>paint(ref.current!,wave),[wave])
  const points=bands.map((hz,i)=>({x:xAt(hz,wave.rate),y:yAt(eq[i]!),hz,i})).filter(v=>v.x<=1)
  const profile=Array.from(noise.power,(power,i)=>{
    const x=xAt(i*wave.rate/2048,wave.rate)
    const y=clamp(-Math.log10(1e-14+power)/10,.05,1)
    return (x*1000).toFixed(1)+','+(y*1000).toFixed(1)
  }).join(' ')
  return <div className="dw-repair-scope">
    <div className="dw-repair-chart">
      <canvas ref={ref}/>
      <svg viewBox="0 0 1000 1000" preserveAspectRatio="none" aria-hidden>
        <polyline points={profile} fill="none" stroke="#92d486" strokeWidth="1.3" vectorEffect="non-scaling-stroke"/>
        {[.25,.5,.75].map(y=><path key={y} d={'M0 '+y*1000+' h1000'} fill="none" stroke={y===.5?'#b7cee573':'#b7cee523'}
          strokeWidth="1" vectorEffect="non-scaling-stroke"/>)}
        <polyline points={points.map(p=>p.x*1000+','+p.y*1000).join(' ')+' 1000,'+points.at(-1)!.y*1000}
          fill="none" stroke="#edf4ff" strokeWidth="1.6" vectorEffect="non-scaling-stroke"/>
      </svg>
      <i ref={cursor} hidden/>
      {points.map(({hz,x,y,i})=>{
        const name=label(hz)+' Hz'
        const adjust=(v:number,cont=false)=>set(eq.map((val,j)=>i===j?v:val),cont)
        return <div key={hz} style={{left:x*100+'%'}}>
          <small>{label(hz)}</small>
          <button title={name+' · '+eq[i]+' dB · Drag or use arrow keys · Right-click resets'}
            style={{top:y*100+'%'}} role="slider" aria-label={'EQ '+name} aria-valuemin={-24} aria-valuemax={12}
            aria-orientation="vertical" aria-valuenow={eq[i]} aria-valuetext={eq[i]+' dB'}
            onFocus={()=>mark(i)} onBlur={()=>mark(undefined)}
            onPointerDown={e=>{
              if(e.button!==0)return
              e.currentTarget.focus()
              const h=ref.current!.clientHeight
              let moving=false
              drag(e,(_dx,dy)=>{adjust(level(y+dy/h),moving);moving=true})
            }}
            onContextMenu={e=>{e.preventDefault();adjust(0)}} onDoubleClick={()=>adjust(0)}
            onKeyDown={e=>{
              if(e.key==='ArrowUp'||e.key==='ArrowDown')adjust(clamp(eq[i]!+(e.key==='ArrowUp'?1:-1)*(e.shiftKey?.5:1),-24,12))
              else if(e.key==='Home')adjust(-24)
              else if(e.key==='End')adjust(12)
              else if(e.key==='Delete'||e.key==='Backspace')adjust(0)
              else return
              e.preventDefault()
            }}/>
        </div>
      })}
      <aside><span>+12</span><span>0</span><span>−24</span></aside>
    </div>
    <div className="dw-repair-key">
      <span>Noise profile</span><span>{focus===undefined?'EQ · Drag a point':label(bands[focus]!)+' Hz · '+eq[focus]+' dB'}</span>
    </div>
  </div>
}
