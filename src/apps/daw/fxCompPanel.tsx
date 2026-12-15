import { useEffect, useRef, type ReactNode } from 'react'
import { settings } from './fx'
import { inspectSlot } from './fxStudioScope'
import { clamp, type Effect } from './model'
import './fxComp.css'

const bands=['Low','Mid','High','Master']
const colors=['#ef8c91','#dbaaec','#80c4fe']
const meterFlags=['uiLow','uiMid','uiHigh','uiMeter']
type Props={
  fx:Effect
  set:(p:Record<string,number>)=>void
  row:(keys:string,prefix?:string)=>ReactNode
  plot:ReactNode
}

function meterDb(x:number){
  return x>1e-4?20*Math.log10(x):-80
}

function draw(canvas:HTMLCanvasElement,history:Float32Array,cursor:number,speed:number){
  const width=canvas.clientWidth,height=canvas.clientHeight
  if(!width||!height)return
  const ratio=Math.min(2,window.devicePixelRatio||1)
  const w=Math.round(width*ratio),h=Math.round(height*ratio)
  if(canvas.width!==w)canvas.width=w
  if(canvas.height!==h)canvas.height=h
  const c=canvas.getContext('2d')
  if(!c)return
  c.setTransform(ratio,0,0,ratio,0,0)
  c.clearRect(0,0,width,height)
  const count=Math.round(255-205*speed/100)
  for(let band=0;band<3;band++){
    c.beginPath()
    c.moveTo(0,height)
    for(let i=0;i<count;i++){
      const peak=history[2+12*((cursor-count+i)&255)+3*band]!
      const level=clamp(1+meterDb(peak)/60,0,1)
      c.lineTo(width*i/(count-1),height*(1-level))
    }
    c.lineTo(width,height)
    c.strokeStyle=colors[band]!
    c.fillStyle=colors[band]+'44'
    c.fill()
    c.stroke()
  }
}

export function CompPanel({fx,set,row,plot}:Props){
  const p=settings(fx)
  const host=useRef<HTMLDivElement>(null),state=useRef(fx)
  state.current=fx
  useEffect(()=>{
    const el=host.current!,canvas=el.querySelector('canvas')!
    const bars=bands.map((_,i)=>{
      const root=el.querySelector<HTMLElement>('[data-meter="'+i+'"]')!
      return {root,level:root.querySelector<HTMLElement>('i')!,held:root.querySelector<HTMLElement>('b')!,
        reduction:root.querySelector<HTMLElement>('em')!,peak:0,peakTime:0,current:0,loss:0}
    })
    let animation=0,last=0,changed=0,position=-1
    const tick=(now:number)=>{
      animation=requestAnimationFrame(tick)
      if(now-last<33||document.hidden)return
      const decay=Math.exp(-Math.min(now-last,500)/200)
      last=now
      const m=inspectSlot(state.current),params=state.current.params
      const cursor=m?.[0]??-1
      if(position!==cursor){position=cursor;changed=now}
      const active=m&&now-changed<300,speed=params?.uiSpeed??50
      canvas.hidden=!active||speed<=0
      if(active&&speed>0)draw(canvas,m,cursor,speed)
      for(let i=0;i<4;i++){
        const bar=bars[i]!,after=params?.[meterFlags[i]!]===1
        let peak=0,reduction=0
        if(active)for(let j=0;j<5;j++){
          const index=1+12*((cursor-j)&255)+3*i
          peak=Math.max(peak,m[index+Number(after)]!)
          reduction=Math.max(reduction,m[index+2]!)
        }
        bar.current=Math.max(peak,bar.current*decay)
        bar.loss=Math.max(reduction,bar.loss*decay)
        if(peak>=bar.peak){bar.peak=peak;bar.peakTime=now}
        else if(now-bar.peakTime>650)bar.peak=Math.max(bar.current,bar.peak*decay)
        const db=meterDb(bar.current),loss=-meterDb(1-bar.loss)
        bar.level.style.height=clamp((db+54)*100/60,0,100)+'%'
        bar.held.style.bottom=clamp((meterDb(bar.peak)+54)*100/60,0,99)+'%'
        bar.reduction.style.height=clamp(loss*100/24,0,100)+'%'
        bar.root.title=bands[i]+' '+(after?'output':'input')+' · '+(db>-80?db.toFixed(1):'−∞')+
          ' dB · Reduction '+loss.toFixed(1)+' dB'
      }
    }
    animation=requestAnimationFrame(tick)
    return ()=>cancelAnimationFrame(animation)
  },[])
  function meter(i:number){
    const key=meterFlags[i]!
    return <div className="dw-cmp-meter" data-meter={i}>
      <div><i/><b/></div><div><em/></div>
      <button type="button" aria-label={bands[i]+' output meter'} aria-pressed={!!p(key)}
        onClick={()=>set({[key]:1-p(key)})}>{p(key)?'OUT':'IN'}</button>
    </div>
  }
  return <div ref={host} className="dw-cmp">
    <section className="dw-cmp-master">
      {meter(3)}
      <div>
        <div className="dw-cmp-bar">
          {['IIR','FIR'].map((mode,i)=><button type="button" key={mode}
            aria-pressed={p('fir')===i} title={i?'Linear phase · 52 samples':'Butterworth · 24 dB/oct'}
            onClick={()=>set({fir:i})}>{mode}</button>)}
          <button type="button" aria-pressed={!!p('limiter')}
            onClick={()=>set({limiter:1-p('limiter')})}>Limiter</button>
        </div>
        {row('output trim mix')}
      </div>
      <div className="dw-cmp-splits">
        <div className="dw-cmp-scope">{plot}<canvas hidden/></div>
        <label>Speed
          <input type="range" min={0} max={100} value={Math.max(0,p('uiSpeed'))}
            onChange={e=>set({uiSpeed:e.currentTarget.valueAsNumber})}/>
          <button type="button" title="Match the mid band to the low and high crossovers"
            onClick={()=>set({midHigh:p('highCut'),midLow:p('lowCut')})}>Match</button>
        </label>
        {row('lowCut midLow midHigh highCut')}
      </div>
    </section>
    {bands.slice(0,3).map((name,i)=>{
      const prefix=name.toLowerCase(),key=prefix+'Mode',mode=p(key)
      return <section key={key} className="dw-cmp-band" data-mode={mode} aria-label={name+' band'}>
        <div>
          <div className="dw-cmp-bar">
            {['Active','Mute','Bypass'].map((hint,j)=>
              <button type="button" key={j} aria-pressed={mode===j} aria-label={name+' '+hint}
                title={hint+' '+name.toLowerCase()+' band'} onClick={()=>set({[key]:j})}>{hint[0]}</button>)}
            <strong style={{color:colors[i]}}>{name} band</strong>
          </div>
          {row('Threshold Ratio Knee',prefix)}
          {row('Attack Release Gain',prefix)}
        </div>
        {meter(i)}
      </section>
    })}
  </div>
}
