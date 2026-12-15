import { useState } from 'react'
import { Knob, percent, Tool } from './controls'
import { clamp, type Channel } from './model'
import { envelope, lfoAt, lfoHz, sampleRates, sampleSeconds, sampleTempo, type SamplerSettings } from './samplerSettings'
import './sampler.css'

type Set = (fields:Partial<SamplerSettings>,group?:string)=>void
type Props = {ch:Channel; bpm:number; set:Set}

function Field({title,value,min,max,set,step=1}:{title:string;value:number;min:number;max:number;set:(n:number)=>void;step?:number}) {
  const [raw,type]=useState<string>()
  return <label>{title}
    <input type="number" aria-label={title} min={min} max={max} step={step} value={raw??+value.toFixed(3)}
      onChange={e=>type(e.target.value)} onFocus={e=>e.target.select()}
      onBlur={()=>{
        if(raw && Number.isFinite(+raw))set(clamp(step===1?Math.round(+raw):+raw,min,max))
        type(undefined)
      }}
      onKeyDown={e=>{
        e.stopPropagation()
        if(e.key==='Enter')e.currentTarget.blur()
        if(e.key==='Escape'){type(undefined);e.currentTarget.value=String(value)}
      }}/>
  </label>
}

function Timer({label,value,max,reset,set}:{label:string;value:number;max:number;reset:number;set:(v:number,g?:string)=>void}) {
  return <label>
    <Knob title={label} size={24} step={.001} value={Math.sqrt(value/max)} reset={Math.sqrt(reset/max)}
      display={v=>Math.round(v*v*max*1000)+' ms'} set={(v,g)=>set(v*v*max,g)}/>
    {label}
  </label>
}

export function StretchPanel({ch,bpm,set}:Props) {
  const s=ch.sampler??{}
  const duration=sampleSeconds(ch)
  const {stretch,rate}=sampleRates(ch,s.root??60,bpm)
  const time=s.time??1
  const sourceBpm=sampleTempo(s,duration)
  return <div className="dw-sp-time dw-sp-strip">
    <div className="dw-sp-col">
      <select title="Stretch mode" aria-label="Stretch mode" value={s.mode??'resample'}
        onChange={e=>set({mode:e.target.value as SamplerSettings['mode']})}>
        <option value="resample">Resample</option><option value="stretch">Stretch</option>
      </select>
      <output title="Duration at the root note">{(duration*(1-(s.preOffset??0))*stretch/rate).toFixed(3)} s</output>
    </div>
    <label>
      <Knob title="Time multiplier" value={Math.log2(time)} min={-3} max={3} step={.005} size={24}
        set={(v,g)=>set({time:2**v},g)} display={v=>percent(2**v)}/>
      Time
    </label>
    <Timer label="Declick" max={.2} reset={.005} value={s.declick??.005} set={(declick,g)=>set({declick},g)}/>
    <div className="dw-sp-col">
      <Tool title="Sync duration to the project tempo" active={!!sourceBpm}
        onClick={()=>set(sourceBpm?{sourceBpm:undefined,beats:undefined}:{sourceBpm:bpm,mode:'stretch'})}>
        Sync
      </Tool>
      <select aria-label="Fit to tempo" value="" onChange={e=>{
        const beats=Number(e.target.value)
        set({time:1,mode:'stretch',beats:undefined,sourceBpm:beats?60*beats/duration:bpm})
      }}>
        <option value="" disabled>Fit to tempo</option>
        <option value="0">Use {+bpm.toFixed(2)} BPM</option>
        {[.25,.5,1,2,4,8,16,32,64,128,256,512,1024,2048,4096].map(beats=>{
          const tempo=60*beats/duration
          if(tempo<10 || tempo>522)return null
          const name=beats<4?beats+' beat'+(beats===1?'':'s'):beats/4+' bar'+(beats===4?'':'s')
          return <option key={beats} value={beats}>{name} · {+tempo.toFixed(2)} BPM</option>
        })}
      </select>
    </div>
    <Field title="Source BPM" value={sourceBpm??bpm} min={10} max={522} step={.01}
      set={v=>set({mode:'stretch',beats:undefined,sourceBpm:v})}/>
  </div>
}

export function EnvelopePanel({ch,bpm,set}:Props) {
  const s=ch.sampler??{}
  const env=envelope(ch)
  const sustain=env.sustain
  const rate=s.lfoRate??2
  const root=(x:number)=>Math.sqrt(x)
  const a=root(env.attack),h=root(s.hold??0),d=root(s.decay??.25),r=root(ch.release)
  const x=382/(a+h+d+r+.65)
  const y=69-61*sustain
  const path='M8 69L'+(8+x*a)+' 8L'+(8+x*(a+h))+' 8L'+(8+x*(a+h+d))+' '+y+'L'+(390-x*r)+' '+y+'L390 69'
  const cycles=Math.min(16,lfoHz(s,bpm))
  const lfo=Array.from({length:321},(_,i)=>{
    const phase=i/320*cycles%1
    const sample=lfoAt(s.lfoWave,phase)
    return (i===0?'M':'L')+(8+i*382/320)+' '+(38-sample*28)
  }).join('')
  return <>
    <div className="dw-sp-strip dw-sp-env">
      <div className="dw-sp-curve">
        <span>Volume</span>
        <svg viewBox="0 0 400 77" preserveAspectRatio="none"><path d={path}/></svg>
      </div>
      <Timer label="Hold" max={30} reset={0} value={s.hold??0} set={(hold,g)=>set({hold},g)}/>
      <Timer label="Decay" max={30} reset={.25} value={s.decay??.25} set={(decay,g)=>set({decay},g)}/>
      <label><Knob title="Sustain" size={24} value={sustain} reset={1} set={(sustain,g)=>set({sustain},g)}/>Sustain</label>
    </div>
    <div className="dw-sp-strip dw-sp-env">
      <div className="dw-sp-curve lfo">
        <span>LFO · {+lfoHz(s,bpm).toFixed(2)} Hz</span>
        <svg viewBox="0 0 400 77" preserveAspectRatio="none"><path d={lfo}/></svg>
      </div>
      <div className="dw-sp-col">
        <select title="LFO waveform" aria-label="LFO waveform" value={s.lfoWave??'sine'}
          onChange={e=>set({lfoWave:e.target.value as SamplerSettings['lfoWave']})}>
          <option value="sine">Sine</option><option value="triangle">Triangle</option>
          <option value="square">Square</option><option value="sawtooth">Saw</option>
        </select>
        <Tool title="Sync LFO to tempo" active={s.lfoSync} onClick={()=>set({lfoSync:!s.lfoSync})}>Sync</Tool>
      </div>
      <label><Knob title="LFO rate" size={24} value={Math.log10(rate/.02)/3} reset={2/3} step={.001}
        display={n=>+(.02*1000**n).toFixed(2)+(s.lfoSync?' / beat':' Hz')}
        set={(v,g)=>set({lfoRate:.02*1000**v},g)}/>Rate</label>
      <label><Knob title="LFO volume" size={24} value={s.lfoVolume??0} set={(lfoVolume,g)=>set({lfoVolume},g)}/>Vol</label>
      <label><Knob title="LFO pan" size={24} value={s.lfoPan??0} min={-1} set={(lfoPan,g)=>set({lfoPan},g)}/>Pan</label>
    </div>
  </>
}
