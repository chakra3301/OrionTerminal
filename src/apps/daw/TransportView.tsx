import { useEffect, useMemo, useRef, useState } from 'react'
import { Activity, MemoryStick } from 'lucide-react'
import { usePopup } from './controls'
import { meterMap } from './editorsMeter'
import { clamp, stepsPerBar, stepsPerBeat, type Mode, type Project } from './model'
import { useStep, type Transport } from './session'
import { tempoMap } from './tempo'
import { monitor } from './monitor'
import { nativeSummary } from './unitPerformance'
import type { DawAudio } from './audio'

export function Scope({audio,visible}:{audio:DawAudio;visible:boolean}) {
  const ref=useRef<HTMLCanvasElement>(null)
  const meters=useRef<HTMLCanvasElement>(null)
  const [spectrum,setSpectrum]=useState(false)
  useEffect(()=>{
    const canvas=ref.current!,meter=meters.current!
    const ctx=canvas.getContext('2d'),vu=meter.getContext('2d')
    if(!ctx||!vu||!visible)return
    const w=canvas.width,h=canvas.height
    const data=new Float32Array(512)
    const bins=new Uint8Array(1024)
    const gradient=vu.createLinearGradient(0,0,meter.width,0)
    gradient.addColorStop(0,'#dff6f9')
    gradient.addColorStop(.68,'#eaf7fb')
    gradient.addColorStop(.88,'#ffda8a')
    gradient.addColorStop(1,'#ff795e')
    const peaks=[0,0],hold=[0,0]
    const draw=()=>{
      ctx.clearRect(0,0,w,h)
      if(spectrum) {
        if(audio.monitoring())audio.spectrum(0,bins)
        else bins.fill(0)
        ctx.fillStyle='#b6dfeb'
        for(let x=0;x<w;x+=6) {
          const index=Math.floor((Math.exp(x/w*Math.log(1024))-1))
          const level=bins[index]!/255
          ctx.fillRect(x,h-1,5,-Math.max(1,level*h))
        }
      } else {
        if(audio.monitoring())audio.waveform(data)
        else data.fill(0)
        ctx.beginPath()
        ctx.lineWidth=2.4
        ctx.strokeStyle='#c9dce2'
        for(let x=0;x<w;x++)ctx.lineTo(x,h*.5-data[Math.floor(x*data.length/w)]!*h*.45)
        ctx.stroke()
      }
      const stereo=audio.stereo(0)
      vu.clearRect(0,0,meter.width,meter.height)
      const now=performance.now()
      for(let i=0;i<2;i++) {
        const level=clamp(1+20*Math.log10(stereo?.[i]??0)/48,0,1)
        if(level>=peaks[i]!||hold[i]!<now||!stereo) {
          peaks[i]=level
          hold[i]=now+600
        }
        const y=i*20
        vu.fillStyle=gradient
        vu.fillRect(0,y,level*meter.width,17)
        if(peaks[i])vu.fillRect(peaks[i]!*meter.width-3,y,3,17)
      }
    }
    return monitor(audio,draw)
  },[audio,visible,spectrum])
  return <button className="dw-scope" title={spectrum?'Master spectrum · show waveform':'Master waveform · show spectrum'} onClick={()=>setSpectrum(!spectrum)}>
    <canvas width="264" height="56" ref={ref} />
    <canvas width="160" height="38" title="Master left / right peak" ref={meters}/>
  </button>
}

export function PerformanceMeter({audio,visible}:{audio:DawAudio;visible:boolean}) {
  const voices=useRef<HTMLOutputElement>(null),storage=useRef<HTMLOutputElement>(null)
  const chart=useRef<HTMLCanvasElement>(null)
  const {message}=usePopup()
  useEffect(()=>{
    if(!visible)return
    const canvas=chart.current!
    const ctx=canvas.getContext('2d')
    let last=0
    return monitor(audio,()=>{
      const now=performance.now()
      if(audio.monitoring()&&last&&now-last<80)return
      last=now
      const stat=audio.performance()
      voices.current!.textContent=String(stat.voices)
      storage.current!.textContent=(stat.bytes/(1024*1024)).toFixed(stat.bytes&&stat.bytes<10485760?1:0)+' MB'
      if(!ctx)return
      const w=canvas.width,h=canvas.height
      ctx.drawImage(canvas,-3,0)
      ctx.clearRect(w-3,0,3,h)
      ctx.fillStyle=stat.voices>128?'#fc9365':'#a5cec9'
      ctx.fillRect(w-3,h,3,-Math.max(1,Math.log2(1+stat.voices)*h/8))
    })
  },[audio,visible])
  return <button className="dw-engine" title="Sounding voices and decoded audio · audio engine details" onClick={()=>{
    const {voices,bytes,rate,latency}=audio.performance()
    message('Audio engine',[
      rate?(rate/1000)+' kHz · stereo':'Press Play to start the audio engine.',
      latency===undefined?'':'Estimated output latency '+(latency*1000).toFixed(1)+' ms',
      voices+' active Orion voices on the transport and keyboard',
      nativeSummary(),
      (bytes/1048576).toFixed(2)+' MiB of decoded source audio',
      'Voice count excludes native instruments. Source memory excludes effects and time-stretched copies.',
    ].filter(Boolean).join('\n'))
  }}>
    <canvas width={96} height={54} ref={chart}/>
    <Activity size={11}/><output ref={voices}>0</output>
    <MemoryStick size={11}/><output ref={storage}>0 MB</output>
  </button>
}

const pad=(x:number,n=2)=>String(Math.floor(x)).padStart(n,'0')
export function clockText(step:number,bpm:number,time:boolean,beat=4,bar=16,elapsed=step*15/bpm) {
  if(time) {
    const ticks=Math.floor(elapsed*100+1e-7)
    return pad(ticks/6000)+':'+pad(ticks/100%60)+':'+pad(ticks%100)
  }
  const place=Math.floor((step+1e-9)*24)/24
  return pad(1+place/bar)+':'+pad(1+(place%bar)/beat)+':'+pad((place%beat)*24+1e-7)
}

type ClockProps={transport:Transport;mode:Mode}
export function Position({transport:t,mode}:ClockProps) {
  const step=useStep(t.cursor)
  return <input type="range" className="dw-position" aria-label="Song position" min={0} max={t.total} step={.01} value={step} onChange={e=>t.seek(+e.target.value,mode)}/>
}

export function Clock({transport:t,project,mode,pattern}:ClockProps&{project:Project;pattern?:string}) {
  const [time,showTime]=useState(false)
  const step=useStep(t.cursor)
  const clock=useMemo(()=>{
    try{return tempoMap(project,mode)}catch{return tempoMap(project,'pattern')}
  },[project,mode])
  const meter=useMemo(()=>meterMap(project,mode==='pattern'?pattern:undefined),[project.signature,project.markers,mode,pattern])
  const text=!time&&meter.changesMeter?meter.label(step).padStart(8,'0'):clockText(step,project.bpm,time,stepsPerBeat(project),stepsPerBar(project),clock.time(step))
  return <button title={time?'Time · switch to bars':'Bar, beat, tick · switch to time'} className="dw-clock" onClick={()=>showTime(!time)}>
    {text}<small>{time?'M:S':'BAR'}</small>
  </button>
}
