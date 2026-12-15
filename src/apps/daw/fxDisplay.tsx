import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { eqMeter } from './fxEqAudio'
import { offsetMilliseconds } from './fxSpace'
import type { DawAudio } from './audio'
import { clamp, uid, type Effect } from './model'
import { drag } from './controls'
import { channelTransfer, panLevels } from './fxChannel'
import { bandsOf, delaySeconds, filterNames, hz, initialBands, settings, type EqBand } from './fx'
import { compressorDb, dbGain, filterBands, frequencyX, gainDb, response, shapeFunction, stereoCoefficients, usesGain, xFrequency } from './fxMath'
import { classicReduction, chorusShape } from './fxClassic'

export type Monitor = {audio?:DawAudio; insert?:number; slot?:number}
export const bandColors=['#cf8bfe','#ff7fae','#ff976b','#ffda64','#a4eb69','#65e7cd','#77b5fc']
const percent=(value:number)=>value*100+'%'
const khz=(value:number)=>value>=1000?value/1000+'k':value
const yDb=(db:number)=>.5-db/48
const trace=(f:(x:number)=>number,width=400)=>Array.from({length:width+1},(_,i)=>
  (i?'L':'M')+(500*i/width).toFixed(2)+' '+(clamp(f(i/width),-2,3)*200).toFixed(2)).join(' ')

type SpectrumMode='input'|'output'|'insert'|'hold'
export function MonitorCanvas({audio,insert=0,slot=0,dynamics=false,mode='insert',fx}:Monitor & {dynamics?:boolean;mode?:SpectrumMode;fx?:Effect}) {
  const ref=useRef<HTMLCanvasElement>(null)
  const readout=useRef<HTMLOutputElement>(null)
  useEffect(()=>{
    if(!audio||mode==='hold')return
    const canvas=ref.current!
    const ctx=canvas.getContext('2d')
    if(!ctx)return
    const bins=new Uint8Array(mode==='insert'?512:2048)
    let source:AudioNode|undefined,tap:AnalyserNode|undefined
    const release=()=>{
      if(tap&&source)try{source.disconnect(tap)}catch{/* The rack may have been rebuilt. */}
      source=undefined
      tap=undefined
    }
    let timer=0,frame=0
    const draw=()=>{
      const live=audio.monitoring()
      const width=canvas.clientWidth, height=canvas.clientHeight
      if(canvas.width!==width)canvas.width=width
      if(canvas.height!==height)canvas.height=height
      ctx.clearRect(0,0,width,height)
      if(dynamics) {
        const db=live?audio.reduction(insert,slot):0
        readout.current!.textContent=(db>0?'−':'')+db.toFixed(1)+' dB'
        const size=Math.min(1,db/24)*width
        ctx.fillStyle='#fbc775'
        ctx.fillRect(width-size,0,size,height)
      } else if(live) {
        if(mode==='insert')audio.spectrum(insert,bins)
        else{
          const node=fx&&eqMeter(fx)?.[mode]
          if(source!==node){
            release()
            source=node
            if(node){
              tap=node.context.createAnalyser()
              tap.fftSize=bins.length*2
              tap.maxDecibels=0
              tap.minDecibels=-96
              tap.smoothingTimeConstant=.62
              node.connect(tap)
            }
          }
          if(tap)tap.getByteFrequencyData(bins)
          else bins.fill(0)
        }
        const step=audio.sampleRate()/(2*bins.length)
        ctx.beginPath()
        ctx.moveTo(0,height)
        for(let i=0;i<=bins.length;i++) {
          const x=i===0?0:width*frequencyX(i*step)
          ctx.lineTo(x,height*(1-(bins[i]??0)/255))
          if(x>=width)break
        }
        ctx.lineTo(width,height)
        const gradient=ctx.createLinearGradient(0,0,0,height)
        gradient.addColorStop(0,mode==='input'?'#67e3d798':'#ecb46597')
        gradient.addColorStop(.5,mode==='input'?'#6eb8cc72':'#bc90866a')
        gradient.addColorStop(1,'#789ed42e')
        ctx.fillStyle=gradient
        ctx.fill()
      }
      timer=window.setTimeout(()=>{frame=requestAnimationFrame(draw)},live?20:160)
    }
    draw()
    return ()=>{release();window.clearTimeout(timer);cancelAnimationFrame(frame)}
  },[audio,dynamics,insert,slot,fx,mode])
  if(!dynamics)return <canvas ref={ref} aria-label={mode==='insert'?'Insert output spectrum':mode==='hold'?'Held spectrum':'EQ '+mode+' spectrum'}/>
  return <div className="dw-fxp-gr">Reduction <canvas ref={ref} aria-label="Gain reduction"/><output ref={readout}>0.0 dB</output></div>
}

type EqProps=Monitor & {
  fx:Effect
  active:number
  select:(i:number)=>void
  change:(i:number,values:Partial<EqBand>,group?:string)=>void
  patch:(values:Partial<Effect>,group?:string)=>void
}

export function EqDisplay({fx,active,select,change,patch,...monitor}:EqProps) {
  const eq=fx.type==='eq'
  const [spectrum,setSpectrum]=useState<SpectrumMode>('output')
  const rows=filterBands(fx)
  const rate=monitor.audio?.sampleRate()??44100
  const trim=fx.params?.trim??0
  const quality=eq?fx.eqQuality??0:undefined
  const all=response(rows,rate,quality)
  const single=response([rows[eq?active:0]!],rate,quality)
  const faderGroup=useRef<string|undefined>(undefined)
  const points=eq?bandsOf(fx):rows.slice(0,1)
  const edit=(i:number,b:Partial<EqBand>,group?:string)=>{
    if(eq)return change(i,b,group)
    patch({params:{...fx.params,cutoff:b.frequency??rows[0]!.frequency,q:clamp(b.q??rows[0]!.q,.35,12)}},group)
  }
  const reset=(i:number)=>eq?change(i,{...initialBands()[i]!,order:0}):patch({params:{...fx.params,cutoff:30*600**fx.amount,q:10**(1.5/20)}})
  return <div className="dw-fxp-eq">
    <div className="dw-fxp-plot">
      <div className="dw-fxp-area">
        <MonitorCanvas {...monitor} mode={eq?spectrum:'insert'} fx={eq?fx:undefined}/>
        {[20,30,40,50,60,70,80,90,100,150,200,250,300,400,500,600,700,800,900,1000,1500,2000,2500,3000,4000,5000,6000,7000,8000,9000,10000,15000,20000].map(v=>
          <div className="dw-fxp-tick" key={v} style={{left:percent(frequencyX(v))}}>
            {[20,50,100,200,500,1000,2000,5000,10000,20000].includes(v)&&<span>{khz(v)}</span>}
          </div>)}
        {[-18,-12,-6,0,6,12,18].map(db=>
          <div className={'dw-fxp-db'+(db?'':' zero')} key={db} style={{top:percent(yDb(db))}}>
            <span>{db>0?'+':''}{db}</span>
          </div>)}
        <svg viewBox="0 0 500 200" preserveAspectRatio="none" aria-label="Wet frequency response">
          {eq&&<path className="dw-fxp-selected" d={trace(x=>yDb(single(xFrequency(x))))+'L500 100L0 100Z'} fill={bandColors[active]} stroke={bandColors[active]}/>}
          <path d={trace(x=>yDb(all(xFrequency(x))+trim))} className="dw-fxp-line"/>
        </svg>
        {points.map((band,i)=>{
          const amplitude=usesGain(band.type)
          const name=eq?'EQ band '+(i+1):'Filter cutoff'
          const color=eq?bandColors[i]:'#bdf783'
          const adjust=(dx:number,dy:number,group?:string)=>edit(i,{
            frequency:xFrequency(frequencyX(band.frequency)+dx),
            ...(amplitude?{gain:clamp(band.gain-dy*48,-18,18)}:{q:clamp(band.q*18**(-2*dy),.1,18)}),
          },group)
          return <button type="button" key={i} aria-label={name} aria-pressed={eq?active===i:true}
            title={name+' · '+filterNames[band.type]+' · '+hz(band.frequency)+' · '+(amplitude?band.gain.toFixed(1)+' dB':'Q '+band.q.toFixed(2))+
              ' · Scroll for bandwidth'+(eq?' · Right-click to bypass':'')}
            className={'dw-fxp-point'+(band.enabled?'':' bypass')}
            style={{left:percent(frequencyX(band.frequency)),top:percent(yDb(amplitude?band.gain:0)),backgroundColor:color}}
            onClick={()=>select(i)} onDoubleClick={()=>reset(i)}
            onContextMenu={e=>{e.preventDefault();if(eq)change(i,{enabled:!band.enabled})}}
            onPointerDown={e=>{
              if(e.button!==0)return
              select(i)
              const rect=e.currentTarget.parentElement!.getBoundingClientRect()
              const group=uid()
              drag(e,(dx,dy)=>adjust(dx/rect.width,dy/rect.height,group))
            }}
            onWheel={e=>{select(i);edit(i,{q:clamp(band.q*1.09**(-Math.sign(e.deltaY)),.1,18)})}}
            onKeyDown={e=>{
              if(e.key==='Home')reset(i)
              else if(e.key==='ArrowUp'||e.key==='ArrowDown')adjust(0,e.key==='ArrowUp'?-1/96:1/96)
              else if(e.key==='ArrowLeft'||e.key==='ArrowRight')adjust((e.key==='ArrowLeft'?-1:1)*Math.log(2)/(12*Math.log(1000)),0)
              else return
              select(i)
              e.stopPropagation()
              e.preventDefault()
            }}>{eq?i+1:'F'}</button>
        })}
      </div>
    </div>
    {eq&&<div className="dw-eq-right">
      <div className="dw-fxp-faders">
      {points.map((b,i)=><div key={i} style={{'--band':bandColors[i]} as CSSProperties}>
        <button type="button" aria-label={'Select band '+(i+1)} aria-pressed={i===active} onClick={()=>select(i)}>{i+1}</button>
        <input type="range" min={-18} max={18} step={.1} value={b.gain} disabled={!usesGain(b.type)}
          aria-label={'Band '+(i+1)+' gain'} title={b.gain.toFixed(1)+' dB'} onDoubleClick={()=>change(i,{gain:0})}
          onPointerDown={()=>{select(i);faderGroup.current=uid()}} onPointerUp={()=>{faderGroup.current=undefined}}
          onChange={e=>{select(i);change(i,{gain:Number(e.target.value)},faderGroup.current)}}/>
        <button type="button" aria-label={'Band '+(i+1)+' enabled'} aria-pressed={b.enabled} onClick={()=>change(i,{enabled:!b.enabled})}/>
      </div>)}
      </div>
      <div className="dw-eq-spectrum">
        {(['input','output','insert','hold'] as const).map(mode=><button type="button" key={mode}
          title={mode==='insert'?'Insert output':mode==='hold'?'Hold spectrum':mode==='input'?'Before EQ':'After EQ'}
          aria-pressed={spectrum===mode} onClick={()=>setSpectrum(mode)}>{{input:'Pre',output:'Post',insert:'Bus',hold:'Hold'}[mode]}</button>)}
      </div>
    </div>}
  </div>
}

function diagram(fx:Effect,bpm:number,rate:number) {
  const p=settings(fx)
  switch(fx.type) {
    case 'compressor': case 'limiter': {
      const limit=fx.type==='limiter'
      if(!limit&&p('native')){
        const line=trace(x=>{
          const input=x*60-60
          const db=classicReduction(input-p('cThreshold')/10,p('cRatio')/10,p('cStyle'))
          return -(input+db+p('cGain')/10)/60
        })
        return {line,guide:'M0 200L500 0',label:'Input / output',value:'−60 to 0 dB · 64 frames'}
      }
      if(limit&&p('native')){
        const line=trace(x=>-gainDb(channelTransfer(p,dbGain(x*60-60)))/60)
        return {line,guide:'M0 200L500 0',label:p('sidechain')?'External detector · Send '+p('sidechain'):'Input / output',
          value:'−60 to 0 dB · '+(+p('limitAttack').toFixed(2))+' ms lookahead'}
      }
      const threshold=p(limit?'ceiling':'threshold')
      const shape=limit?shapeFunction(fx):undefined
      const line=trace(x=>{
        const db=compressorDb(x*60-60+(limit?p('gain'):0),threshold,limit?20:p('ratio'),p('knee'))
        return -(shape?gainDb(shape(dbGain(db))):db+p('trim'))/60
      })
      return {line,guide:'M0 200L500 0',label:'Input / output',value:'−60 to 0 dB'}
    }
    case 'drive': case 'clipper': {
      const fn=shapeFunction(fx)
      const line=trace(x=>.5-.46*fn(x*2-1)*dbGain(p('trim')))
      return {line,guide:'M0 192L500 8',label:'Transfer curve',value:'−1 to +1'}
    }
    case 'chorus': case 'phaser': {
      if(fx.type==='chorus'&&p('native')){
        const side=(c:number)=>[1,2,3].map(i=>trace(x=>{
          const t=x*15*(p('hRate'+i)/5000)**2+p('hStereo')/2048*c
          return .83-(i-1)*.32-.13*chorusShape(t,p('hWave'+i))*p('hDepth')/5000
        })).join(' ')
        return {line:side(0),other:side(1),label:'LFO 1 · 2 · 3',value:'3 s'}
      }
      const cycles=clamp(p('rate')*3,1,12)
      const wave=(x:number)=>Math.sin(x*2*Math.PI*cycles)
      if(fx.type==='phaser'){
        const depth=Math.min(p('depth'),Math.log2(rate*.45/p('center')))
        return {line:trace(x=>1-frequencyX(p('center')*2**(depth*wave(x)))),label:'Sweep · '+hz(p('center')),value:(cycles/p('rate')).toFixed(2)+' s'}
      }
      const channel=(k:number)=>trace(x=>1-(p('time')+wave(x)*Math.min(p('time')-.2,p('depth'))*k)/40)
      return {line:channel(1),other:channel(1-2*p('spread')),label:'L/R delay · 0–40 ms',value:(cycles/p('rate')).toFixed(2)+' s'}
    }
    case 'delay': {
      if(p('native')){
        const time=p('dTime')*60/(192*bpm),offset=offsetMilliseconds(p('dOffset'))/1000
        const mode=p('dMode'),pan=p('dPan')/128,duration=8.5*time+Math.abs(offset)
        const bars=(side:number)=>Array.from({length:8},(_,i)=>{
          const swap=mode===1||mode===2&&!(i%2)
          const level=Math.min(1,1+((side===1)!==swap?pan:-pan))
          const t=time*(i+1)+Math.max(0,side?offset:-offset)
          return 'M'+t/duration*500+' 100v'+(side?88:-88)*level*(p('dFeedback')/128)**i
        }).join('')
        return {line:bars(0),other:bars(1),label:'L/R echoes · '+Math.round(time*1000)+' ms',value:duration.toFixed(2)+' s'}
      }
      const time=delaySeconds(p('sync'),p('time'),bpm)
      const left=clamp(time*(1-p('spread')),.001,4), right=clamp(time*(1+p('spread')),.001,4)
      const duration=Math.max(left,right)*8.5
      const bars=(side:number)=>Array.from({length:8},(_,i)=>{
        if(p('ping')&&i%2!==side)return ''
        const t=p('ping')?Math.ceil((i+1)/2)*left+Math.floor((i+1)/2)*right:(i+1)*(side?right:left)
        return 'M'+t/duration*500+' 100v'+(side?88:-88)*p('feedback')**i
      }).join('')
      return {line:bars(0),other:bars(1),label:'L/R echoes · '+Math.round(time*1000)+' ms',value:duration.toFixed(2)+' s'}
    }
    case 'reverb': {
      if(p('native')){
        const pre=p('rPre')/192*(p('rSync')?60/bpm:.5)
        const start=pre+.000116*(p('rSize')+15)
        const decay=p('rDecay')/10,bass=decay*p('rBass')/100,duration=Math.max(decay,bass)+start
        const envelope=(t:number)=>trace(x=>{
          const elapsed=x*duration-start
          return elapsed<0?1:1-Math.max(0,1-elapsed/t)*.92
        })
        return {line:envelope(decay),other:envelope(bass),label:'Decay / low band · '+Math.round(1000*pre)+' ms pre-delay',value:duration.toFixed(2)+' s'}
      }
      const duration=p('decay')+p('pre')/1000
      const line=trace(x=>{
        const part=(x*duration-p('pre')/1000)/p('decay')
        if(part<=0)return 1
        return 1-.92*(1-part)**3*Math.min(1,part*p('decay')/(.001+.027*p('size')))
      })
      return {line,label:'Decay envelope',value:duration.toFixed(2)+' s'}
    }
    case 'panomatic': {
      const cycles=clamp(p('rate')*2,1,10)
      const channel=(side:number)=>trace(x=>1-panLevels(p,cycles*x)[side]!*.95/(p('volume')>1?3:1.5))
      return {line:channel(0),other:channel(1),label:'Left / right · '+hz(p('rate')),value:+(cycles/p('rate')).toFixed(2)+' s'}
    }
    case 'balance': {
      const pan=p('pan')
      const traceSide=(side:number)=>trace(x=>1-.46*p('volume')*(1+side*pan)*Math.abs(Math.sin(x*8*Math.PI)))
      return {line:traceSide(-1),other:traceSide(1),label:'L/R balance',value:pan?Math.abs(Math.round(pan*100))+'% '+(pan>0?'R':'L'):'Center'}
    }
    case 'stereo': {
      const [same,other]=stereoCoefficients(p('width'),!!p('native'),!!p('swap'))
      const route=(i:number)=> {
        const sign=p('polarity')&(i+1)?-1:1
        const level=(x:number)=>.5-sign*.36*(x===1?same:other)
        return 'M100 100V'+(200*level(i?-1:1))+'M400 100V'+(200*level(i?1:-1))
      }
      return {line:route(0),other:route(1).replace('M100','M120').replace('M400','M420'),label:'L/R input matrix',value:'Pre-balance'}
    }
    default:return {line:'',label:'',value:''}
  }
}

export function FxDisplay({fx,bpm,patch,...monitor}:Monitor & {fx:Effect;bpm:number;patch:(values:Partial<Effect>,group?:string)=>void}) {
  const d=diagram(fx,bpm,monitor.audio?.sampleRate()??44100)
  const bars=fx.type==='delay'||fx.type==='stereo'
  const chart=<div className="dw-fxp-chart">
    <div className="dw-fxp-caption"><span>{d.label}</span><span>{d.value}</span></div>
    <svg viewBox="0 0 500 200" preserveAspectRatio="none">
      {d.guide&&<path className="dw-fxp-guide" d={d.guide}/>}
      {d.other&&<path className="dw-fxp-line other" strokeWidth={bars?6:2} d={d.other}/>}
      <path className="dw-fxp-line" strokeWidth={bars?6:2} d={d.line}/>
    </svg>
    {(fx.type==='compressor'||fx.type==='limiter')&&<MonitorCanvas {...monitor} dynamics/>}
  </div>
  if(fx.type!=='panomatic')return chart
  const p=settings(fx)
  const set=(pan:number,volume:number,group?:string)=>patch({params:{...fx.params,pan:clamp(pan,-1,1),volume:clamp(volume,0,1.25)}},group)
  return <div className="dw-fxp-pan">
    <div className="dw-fxp-chart">
      <div className="dw-fxp-caption">Pan / volume</div>
      <button className="dw-fxp-xy" type="button" aria-label="Pan and volume"
        title="Adjust pan and volume · Double-click to reset" onDoubleClick={()=>set(0,1)}
        onPointerDown={e=>{
          if(e.button!==0)return
          const {left,top,width,height}=e.currentTarget.getBoundingClientRect(),group=uid()
          const x=e.clientX-left,y=e.clientY-top
          const move=(dx:number,dy:number)=>set((x+dx)*2/width-1,(1-(y+dy)/height)*1.25,group)
          move(0,0)
          drag(e,move)
        }} onKeyDown={e=>{
          if(e.key==='Home')set(0,1)
          else if(e.key==='ArrowLeft'||e.key==='ArrowRight')set(p('pan')+(e.key==='ArrowLeft'?-.01:.01),p('volume'))
          else if(e.key==='ArrowUp'||e.key==='ArrowDown')set(p('pan'),p('volume')+(e.key==='ArrowUp'?.01:-.01))
          else return
          e.preventDefault()
          e.stopPropagation()
        }}>
        <span style={{left:percent(.5+p('pan')*.5),top:percent(1-p('volume')*.8)}}/>
      </button>
    </div>
    {chart}
  </div>
}
